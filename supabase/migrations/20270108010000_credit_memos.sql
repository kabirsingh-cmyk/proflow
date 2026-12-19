-- Credit memos for invoices that are already sent, paid, or overdue.
-- Apply BEFORE merge: approving a credit change order writes credit_memos.
-- Do not apply to hosted Supabase unless asked.
--
-- Customer-safe columns live on credit_memos. Staff-only notes, activity,
-- and QuickBooks push fields live on credit_memo_staff (same lesson as the
-- portal staff-column split). Portal customers can read issued memos for
-- their own customer and cannot read credit_memo_staff.
--
-- QuickBooks stays the money book. Issuing a memo queues a CreditMemo push.
-- Applying that memo to an invoice happens in QuickBooks; the existing
-- payment pull already records the $0 "Credit memo" payment. Orgs without
-- QuickBooks reduce the invoice balance in the app from issued memos.

-- Totals --------------------------------------------------------------------

create or replace function public.credit_memo_line_cents(p_line jsonb)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  v_qty numeric;
  v_unit numeric;
begin
  if coalesce((p_line->>'heading')::boolean, false) then
    return 0;
  end if;
  begin
    v_qty := coalesce((p_line->>'quantity')::numeric, 0);
    v_unit := coalesce((p_line->>'unitCents')::numeric, 0);
  exception when others then
    raise exception 'Credit memo lines need a quantity and a unit price'
      using errcode = '22023';
  end;
  if v_qty <= 0 or v_unit <= 0 then
    raise exception 'Credit memo lines must use positive amounts'
      using errcode = '22023';
  end if;
  return round(v_qty * v_unit)::integer;
end;
$$;

create or replace function public.credit_memo_total_cents(p_lines jsonb, p_tax_rate_bps integer)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  v_line jsonb;
  v_subtotal integer := 0;
  v_tax integer;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Credit memo lines must be a list' using errcode = '22023';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    v_subtotal := v_subtotal + public.credit_memo_line_cents(v_line);
  end loop;
  v_tax := round((v_subtotal::numeric * coalesce(p_tax_rate_bps, 0)) / 10000)::integer;
  return v_subtotal + v_tax;
end;
$$;

revoke all on function public.credit_memo_line_cents(jsonb) from public, anon;
revoke all on function public.credit_memo_total_cents(jsonb, integer) from public, anon;
grant execute on function public.credit_memo_line_cents(jsonb) to authenticated, service_role;
grant execute on function public.credit_memo_total_cents(jsonb, integer) to authenticated, service_role;

-- Tables --------------------------------------------------------------------

create table public.credit_memos (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number integer not null,
  customer_id text not null,
  invoice_id text references public.invoices (id) on delete set null,
  job_id text,
  change_order_id text,
  status text not null default 'draft'
    check (status in ('draft', 'issued', 'void')),
  line_items jsonb not null default '[]'::jsonb,
  tax_rate_bps integer not null default 0,
  memo text not null default '',
  issued_at timestamptz,
  voided_at timestamptz,
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, number)
);

create index credit_memos_org_customer_idx
  on public.credit_memos (organization_id, customer_id);
create index credit_memos_invoice_idx
  on public.credit_memos (invoice_id)
  where invoice_id is not null;

-- One live credit memo per change order. A voided memo does not block a new one.
create unique index credit_memos_change_order_live_uidx
  on public.credit_memos (change_order_id)
  where change_order_id is not null and status <> 'void';

create table public.credit_memo_staff (
  credit_memo_id text primary key
    references public.credit_memos (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  notes text not null default '',
  activity jsonb not null default '[]'::jsonb,
  qbo_id text,
  qbo_sync_token text,
  qbo_push_state text
    check (
      qbo_push_state is null
      or qbo_push_state in ('pushing', 'pending', 'synced', 'mismatch', 'failed')
    ),
  qbo_push_error text,
  qbo_push_started_at timestamptz,
  updated_at timestamptz not null default now()
);

create index credit_memo_staff_org_idx
  on public.credit_memo_staff (organization_id);

-- QuickBooks connection is office-only. Portal and balance math need a yes/no.
create or replace function public.org_quickbooks_connected(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.quickbooks_connections c
    where c.organization_id = p_org
  )
  and (
    p_org in (select public.current_user_org_ids())
    or p_org in (select public.current_user_portal_org_ids())
    or coalesce(auth.role(), '') = 'service_role'
  );
$$;

revoke all on function public.org_quickbooks_connected(uuid) from public, anon;
grant execute on function public.org_quickbooks_connected(uuid) to authenticated, service_role;

-- Issued credits on an invoice. The app subtracts these only when the org
-- has no QuickBooks connection; with QuickBooks the payment pull does it.
-- SECURITY DEFINER, so the caller must belong to the invoice's org, be that
-- invoice's portal customer, or be the service role. Anyone else gets 0.
create or replace function public.invoice_issued_credit_cents(p_invoice_id text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when coalesce(auth.role(), '') = 'service_role'
      or exists (
        select 1
        from public.invoices i
        where i.id = p_invoice_id
          and (
            i.organization_id in (select public.current_user_org_ids())
            or i.customer_id in (select public.current_user_portal_customer_ids())
          )
      )
    then (
      select coalesce(sum(public.credit_memo_total_cents(m.line_items, m.tax_rate_bps)), 0)::integer
      from public.credit_memos m
      where m.invoice_id = p_invoice_id
        and m.status = 'issued'
    )
    else 0
  end;
$$;

revoke all on function public.invoice_issued_credit_cents(text) from public, anon;
grant execute on function public.invoice_issued_credit_cents(text) to authenticated, service_role;

-- Guards --------------------------------------------------------------------

create or replace function public.credit_memos_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_invoice public.invoices;
  v_total integer;
  v_invoice_total integer;
  v_other integer;
  v_paid integer;
  v_remaining integer;
begin
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.updated_at := now();
    if old.status <> 'draft' and (
      new.line_items is distinct from old.line_items
      or new.tax_rate_bps is distinct from old.tax_rate_bps
      or new.customer_id is distinct from old.customer_id
      or new.invoice_id is distinct from old.invoice_id
      or new.number is distinct from old.number
    ) then
      raise exception 'Issued credit memo lines are locked'
        using errcode = '22023';
    end if;
    if old.status = 'issued' and new.status not in ('issued', 'void') then
      raise exception 'An issued credit memo can only be voided'
        using errcode = '22023';
    end if;
    if old.status = 'void' and new.status <> 'void' then
      raise exception 'A voided credit memo stays void'
        using errcode = '22023';
    end if;
    if old.status = 'draft' and new.status = 'void' then
      new.voided_at := coalesce(new.voided_at, now());
    end if;
  end if;

  v_total := public.credit_memo_total_cents(new.line_items, new.tax_rate_bps);
  if v_total <= 0 then
    raise exception 'A credit memo total must be greater than zero'
      using errcode = '22023';
  end if;

  if new.invoice_id is null then
    raise exception 'A credit memo needs an invoice' using errcode = '22023';
  end if;

  -- Lock the invoice before summing issued credits so two issues cannot
  -- both pass the cap.
  select * into v_invoice
  from public.invoices
  where id = new.invoice_id
    and organization_id = new.organization_id
  for update;
  if not found then
    raise exception 'Invoice not found' using errcode = '22023';
  end if;
  if v_invoice.customer_id is distinct from new.customer_id then
    raise exception 'Credit memo customer must match the invoice'
      using errcode = '22023';
  end if;
  if v_invoice.status not in ('sent', 'paid', 'overdue') then
    raise exception 'Credit memos are only for sent, paid, or overdue invoices'
      using errcode = '22023';
  end if;

  -- Cap: this credit cannot exceed remaining balance plus what is already paid,
  -- minus credits already issued on the invoice. Paid invoices still allow a
  -- credit up to the invoice total.
  if new.status in ('draft', 'issued') then
    v_invoice_total := public.invoice_total_cents(
      v_invoice.line_items,
      v_invoice.tax_rate_bps,
      v_invoice.tax_cents
    )::integer;
    v_paid := coalesce(v_invoice.amount_paid_cents, 0);
    if v_invoice.status = 'paid' then
      v_remaining := 0;
      v_paid := greatest(v_paid, v_invoice_total);
    else
      v_remaining := greatest(0, v_invoice_total - v_paid);
    end if;
    select coalesce(sum(public.credit_memo_total_cents(m.line_items, m.tax_rate_bps)), 0)
      into v_other
    from public.credit_memos m
    where m.invoice_id = new.invoice_id
      and m.status = 'issued'
      and m.id is distinct from new.id;
    if v_total > (v_remaining + v_paid - v_other) then
      raise exception 'This credit is more than the invoice can still take'
        using errcode = '22023';
    end if;
  end if;

  if new.status = 'issued' then
    new.issued_at := coalesce(new.issued_at, now());
  end if;
  if new.status = 'void' then
    new.voided_at := coalesce(new.voided_at, now());
  end if;

  return new;
end;
$$;

create trigger credit_memos_guard
  before insert or update on public.credit_memos
  for each row execute function public.credit_memos_guard();

-- Issued and void credit memos stay. Only a draft may be deleted.
create or replace function public.credit_memos_delete_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status <> 'draft' then
    raise exception 'Only a draft credit memo can be deleted'
      using errcode = '22023';
  end if;
  return old;
end;
$$;

create trigger credit_memos_delete_guard
  before delete on public.credit_memos
  for each row execute function public.credit_memos_delete_guard();

create or replace function public.credit_memos_create_staff()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.credit_memo_staff (credit_memo_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (credit_memo_id) do nothing;
  return new;
end;
$$;

create trigger credit_memos_create_staff
  after insert on public.credit_memos
  for each row execute function public.credit_memos_create_staff();

-- Numbering -----------------------------------------------------------------

create or replace function public.credit_memo_json(p_row public.credit_memos)
returns jsonb
language sql
stable
set search_path = public
as $$
  select to_jsonb(p_row) || jsonb_build_object(
    'notes', coalesce(s.notes, ''),
    'activity', coalesce(s.activity, '[]'::jsonb),
    'qbo_id', s.qbo_id,
    'qbo_sync_token', s.qbo_sync_token,
    'qbo_push_state', s.qbo_push_state,
    'qbo_push_error', s.qbo_push_error
  )
  from public.credit_memo_staff s
  where s.credit_memo_id = p_row.id;
$$;

create or replace function public.create_credit_memo(p_memo jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := (p_memo->>'organization_id')::uuid;
  v_invoice_id text := nullif(p_memo->>'invoice_id', '');
  v_change_order text := nullif(p_memo->>'change_order_id', '');
  v_existing public.credit_memos;
  v_invoice public.invoices;
  v_row public.credit_memos;
  v_floor integer;
  v_highest integer;
  v_role text := coalesce(auth.role(), '');
begin
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if v_role <> 'service_role' and not public.current_user_is_office_or_above(v_org) then
    raise exception 'Only office staff can create credit memos' using errcode = '42501';
  end if;
  if v_invoice_id is null then
    raise exception 'A credit memo needs an invoice' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_credit_memo:' || v_org::text, 0));

  if v_change_order is not null then
    select * into v_existing
    from public.credit_memos
    where organization_id = v_org
      and change_order_id = v_change_order
      and status <> 'void'
    limit 1;
    if found then
      return jsonb_build_object(
        'credit_memo', public.credit_memo_json(v_existing),
        'created', false
      );
    end if;
  end if;

  select * into v_invoice
  from public.invoices
  where id = v_invoice_id
    and organization_id = v_org;
  if not found then
    raise exception 'Invoice not found' using errcode = '22023';
  end if;

  select nullif(settings->>'nextCreditMemoNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.credit_memos where organization_id = v_org;

  insert into public.credit_memos (
    id, organization_id, number, customer_id, invoice_id, job_id, change_order_id,
    status, line_items, tax_rate_bps, memo, created_at, updated_at
  ) values (
    coalesce(nullif(p_memo->>'id', ''), 'cm_' || replace(gen_random_uuid()::text, '-', '')),
    v_org,
    greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1),
    coalesce(nullif(p_memo->>'customer_id', ''), v_invoice.customer_id),
    v_invoice_id,
    coalesce(nullif(p_memo->>'job_id', ''), v_invoice.job_id),
    v_change_order,
    'draft',
    coalesce(p_memo->'line_items', '[]'::jsonb),
    coalesce((p_memo->>'tax_rate_bps')::integer, v_invoice.tax_rate_bps, 0),
    coalesce(p_memo->>'memo', ''),
    now(),
    now()
  )
  returning * into v_row;

  update public.credit_memo_staff
  set
    notes = coalesce(p_memo->>'notes', ''),
    activity = coalesce(p_memo->'activity', '[]'::jsonb),
    updated_at = now()
  where credit_memo_id = v_row.id;

  return jsonb_build_object(
    'credit_memo', public.credit_memo_json(v_row),
    'created', true
  );
end;
$$;

revoke all on function public.credit_memo_json(public.credit_memos) from public, anon;
revoke all on function public.create_credit_memo(jsonb) from public, anon;
grant execute on function public.create_credit_memo(jsonb) to authenticated, service_role;

-- Org id for a member of that org, including a tech. Techs cannot SELECT
-- credit_memos, so the issue/void/send routes use this to answer 403
-- instead of 404. Another org gets null, which the route treats as 404.
create or replace function public.credit_memo_member_org(p_id text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.organization_id
  from public.credit_memos m
  where m.id = p_id
    and (
      m.organization_id in (select public.current_user_org_ids())
      or coalesce(auth.role(), '') = 'service_role'
    );
$$;

revoke all on function public.credit_memo_member_org(text) from public, anon;
grant execute on function public.credit_memo_member_org(text) to authenticated, service_role;

-- RLS -----------------------------------------------------------------------

alter table public.credit_memos enable row level security;
alter table public.credit_memo_staff enable row level security;

create policy credit_memos_office_select on public.credit_memos
  for select to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memos_office_insert on public.credit_memos
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memos_office_update on public.credit_memos
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memos_office_delete on public.credit_memos
  for delete to authenticated
  using (
    status = 'draft'
    and organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memos_portal_select on public.credit_memos
  for select to authenticated
  using (
    status = 'issued'
    and customer_id in (select public.current_user_portal_customer_ids())
  );

create policy credit_memo_staff_office_select on public.credit_memo_staff
  for select to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memo_staff_office_insert on public.credit_memo_staff
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memo_staff_office_update on public.credit_memo_staff
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy credit_memo_staff_office_delete on public.credit_memo_staff
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy mfa_required_when_enrolled on public.credit_memos
  as restrictive
  to authenticated
  using ((select public.mfa_aal_ok()))
  with check ((select public.mfa_aal_ok()));

create policy mfa_required_when_enrolled on public.credit_memo_staff
  as restrictive
  to authenticated
  using ((select public.mfa_aal_ok()))
  with check ((select public.mfa_aal_ok()));

-- Billing write locks, same rule as the other org tables.
create policy billing_write_insert on public.credit_memos
  as restrictive for insert to authenticated
  with check (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memos.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );
create policy billing_write_update on public.credit_memos
  as restrictive for update to authenticated
  using (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memos.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  )
  with check (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memos.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );
create policy billing_write_delete on public.credit_memos
  as restrictive for delete to authenticated
  using (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memos.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

create policy billing_write_insert on public.credit_memo_staff
  as restrictive for insert to authenticated
  with check (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memo_staff.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );
create policy billing_write_update on public.credit_memo_staff
  as restrictive for update to authenticated
  using (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memo_staff.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  )
  with check (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memo_staff.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );
create policy billing_write_delete on public.credit_memo_staff
  as restrictive for delete to authenticated
  using (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = credit_memo_staff.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

revoke all on public.credit_memos from public, anon;
revoke all on public.credit_memo_staff from public, anon;
grant select, insert, update, delete on public.credit_memos to authenticated;
grant select, insert, update, delete on public.credit_memo_staff to authenticated;
grant all on public.credit_memos to service_role;
grant all on public.credit_memo_staff to service_role;
