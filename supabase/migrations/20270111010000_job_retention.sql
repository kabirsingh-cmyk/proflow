-- Slice 3a: job retention (retainage).
-- Customer withholds a percent of each job invoice until the job is done.
-- The withheld amount is a system line on the invoice, not money owed now.
--
-- Do not apply to hosted Supabase unless asked.
-- Release drafts, release numbering, and QuickBooks retention mapping are later slices.
-- This migration adds the release columns the line guard must freeze, and does not
-- create release invoices.
--
-- No job lock: 3a Held is the sum of retention lines. Editing a held invoice
-- recalculates that invoice from its snapshot rate. Release drafts (3b) are what
-- need a job lock.

-- Columns -------------------------------------------------------------------

alter table public.jobs
  add column if not exists retention_bps integer not null default 0;

alter table public.jobs
  drop constraint if exists jobs_retention_bps_range;
alter table public.jobs
  add constraint jobs_retention_bps_range
  check (retention_bps >= 0 and retention_bps <= 10000);

alter table public.invoices
  add column if not exists retention_bps integer not null default 0;
alter table public.invoices
  add column if not exists retention_snapshotted boolean not null default false;
alter table public.invoices
  add column if not exists is_retention_release boolean not null default false;
-- Frozen for 3b. 3a never writes these. Checks match the later release rules.
alter table public.invoices
  add column if not exists retention_release_basis text;
alter table public.invoices
  add column if not exists retention_release_bps integer;
alter table public.invoices
  add column if not exists retention_release_cents integer;

alter table public.invoices
  drop constraint if exists invoices_retention_bps_range;
alter table public.invoices
  add constraint invoices_retention_bps_range
  check (retention_bps >= 0 and retention_bps <= 10000);

alter table public.invoices
  drop constraint if exists invoices_retention_release_basis_ok;
alter table public.invoices
  add constraint invoices_retention_release_basis_ok
  check (
    retention_release_basis is null
    or retention_release_basis in ('percent', 'fixed')
  );

alter table public.invoices
  drop constraint if exists invoices_retention_release_bps_range;
alter table public.invoices
  add constraint invoices_retention_release_bps_range
  check (
    retention_release_bps is null
    or (retention_release_bps >= 1 and retention_release_bps <= 10000)
  );

alter table public.invoices
  drop constraint if exists invoices_retention_release_cents_positive;
alter table public.invoices
  add constraint invoices_retention_release_cents_positive
  check (retention_release_cents is null or retention_release_cents > 0);

-- Invoices that already exist were created with retention off.
update public.invoices
set retention_snapshotted = true
where retention_snapshotted = false;

-- Line helpers --------------------------------------------------------------

create or replace function public.invoice_line_cents(p_line jsonb)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce((p_line->>'heading')::boolean, false) then 0
    else floor(
      coalesce(case when jsonb_typeof(p_line->'quantity') = 'number' then (p_line->>'quantity')::float8 end, 0)
      * coalesce(case when jsonb_typeof(p_line->'unitCents') = 'number' then (p_line->>'unitCents')::float8 end, 0)
      + 0.5
    )::bigint
  end;
$$;

create or replace function public.invoice_line_is_retention(p_line jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce((p_line->>'isRetention')::boolean, false)
    or coalesce((p_line->>'isRetentionRelease')::boolean, false);
$$;

create or replace function public.invoice_retention_elements(p_lines jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(l order by ord), '[]'::jsonb)
  from jsonb_array_elements(
    case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
  ) with ordinality as t(l, ord)
  where public.invoice_line_is_retention(l);
$$;

create or replace function public.invoice_lines_without_retention(p_lines jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(l order by ord), '[]'::jsonb)
  from jsonb_array_elements(
    case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
  ) with ordinality as t(l, ord)
  where not public.invoice_line_is_retention(l);
$$;

-- Retention base: work lines after discounts. Deposit and credit lines stay out.
create or replace function public.invoice_retention_base_cents(p_lines jsonb)
returns bigint
language sql
immutable
set search_path = public
as $$
  select coalesce(sum(public.invoice_line_cents(l)), 0)::bigint
  from jsonb_array_elements(
    case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
  ) l
  where not public.invoice_line_is_retention(l)
    and not coalesce((l->>'isDeposit')::boolean, false)
    and not coalesce((l->>'isCredit')::boolean, false);
$$;

create or replace function public.retention_percent_label(p_bps integer)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_pct numeric := coalesce(p_bps, 0)::numeric / 100;
begin
  if v_pct = trunc(v_pct) then
    return trim(to_char(v_pct, 'FM999990')) || '%';
  end if;
  return trim(trailing '0' from trim(to_char(v_pct, 'FM999990.00'))) || '%';
end;
$$;

-- Positive cents held on one invoice (retention lines are stored negative).
create or replace function public.invoice_retention_held_cents(p_lines jsonb)
returns bigint
language sql
immutable
set search_path = public
as $$
  select greatest(
    0,
    -coalesce(sum(public.invoice_line_cents(l)), 0)
  )::bigint
  from jsonb_array_elements(
    case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
  ) l
  where coalesce((l->>'isRetention')::boolean, false);
$$;

-- Job rate: office sets it only through set_job_retention. ---------------

create or replace function public.jobs_guard_retention()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and coalesce(new.retention_bps, 0) <> 0 then
      raise exception 'Retention percent is set by the office through the job retention save';
    end if;
    if tg_op = 'UPDATE' and new.retention_bps is distinct from old.retention_bps then
      raise exception 'Retention percent is set by the office through the job retention save';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_guard_retention on public.jobs;
create trigger jobs_guard_retention
  before insert or update on public.jobs
  for each row execute function public.jobs_guard_retention();

create or replace function public.set_job_retention(p_job_id text, p_retention_bps integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.jobs;
begin
  if p_job_id is null or p_job_id = '' then
    raise exception 'job id is required' using errcode = '22023';
  end if;
  if p_retention_bps is null or p_retention_bps < 0 or p_retention_bps > 10000 then
    raise exception 'Retention must be between 0 and 10000 basis points' using errcode = '22023';
  end if;

  select * into v_job from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_job.organization_id not in (select public.current_user_org_ids()) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if not public.current_user_is_office_or_above(v_job.organization_id) then
    raise exception 'Only owners, admins, or office can set job retention' using errcode = '42501';
  end if;
  if v_job.kind is distinct from 'job' then
    raise exception 'Retention applies to jobs only' using errcode = '22023';
  end if;

  update public.jobs
  set retention_bps = p_retention_bps,
      updated_at = now()
  where id = v_job.id
    and organization_id = v_job.organization_id
  returning * into v_job;

  return jsonb_build_object('job_id', v_job.id, 'retention_bps', v_job.retention_bps);
end;
$$;

revoke all on function public.set_job_retention(text, integer) from public, anon;
grant execute on function public.set_job_retention(text, integer) to authenticated;

-- Invoice line guard --------------------------------------------------------
-- authenticated/anon cannot add, remove, or change retention/release lines,
-- the snapshot rate, the snapshot flag, the release flag, or release basis.

create or replace function public.invoices_guard_retention()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.retention_bps, 0) <> 0
      or coalesce(new.retention_snapshotted, false)
      or coalesce(new.is_retention_release, false)
      or new.retention_release_basis is not null
      or new.retention_release_bps is not null
      or new.retention_release_cents is not null
      or public.invoice_retention_elements(new.line_items) <> '[]'::jsonb
    then
      raise exception 'Retention lines are set by the server';
    end if;
    return new;
  end if;

  if new.retention_bps is distinct from old.retention_bps
    or new.retention_snapshotted is distinct from old.retention_snapshotted
    or new.is_retention_release is distinct from old.is_retention_release
    or new.retention_release_basis is distinct from old.retention_release_basis
    or new.retention_release_bps is distinct from old.retention_release_bps
    or new.retention_release_cents is distinct from old.retention_release_cents
    or public.invoice_retention_elements(new.line_items)
         is distinct from public.invoice_retention_elements(old.line_items)
  then
    raise exception 'Retention lines are set by the server';
  end if;

  -- Work-line edits must go through save_invoice_with_retention so the
  -- hold is recalculated in the same transaction.
  if new.line_items is distinct from old.line_items
    and coalesce(current_setting('app.invoice_retention_save', true), '') <> 'on'
  then
    raise exception 'Save invoice lines through the invoice save';
  end if;
  return new;
end;
$$;

drop trigger if exists invoices_guard_retention on public.invoices;
create trigger invoices_guard_retention
  before insert or update on public.invoices
  for each row execute function public.invoices_guard_retention();

-- Recalc: the only writer of the retention line and the snapshot rate. ------

create or replace function public.recalc_invoice_retention(p_invoice_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_bps integer;
  v_base bigint;
  v_held bigint;
  v_lines jsonb;
  v_existing jsonb;
  v_line_id text;
  v_next jsonb;
  v_role text := coalesce(auth.role(), '');
begin
  if p_invoice_id is null or p_invoice_id = '' then
    raise exception 'invoice id is required' using errcode = '22023';
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if not public.current_user_is_office_or_above(v_inv.organization_id) then
      raise exception 'Only owners, admins, or office can recalculate retention' using errcode = '42501';
    end if;
  end if;

  -- Imported QuickBooks invoices and release invoices never get a hold line.
  if v_inv.id like 'qb-inv-%' or v_inv.is_retention_release then
    v_lines := public.invoice_lines_without_retention(v_inv.line_items);
    if v_lines is distinct from v_inv.line_items
      or v_inv.retention_bps <> 0
      or not v_inv.retention_snapshotted
    then
      update public.invoices
      set line_items = v_lines,
          retention_bps = 0,
          retention_snapshotted = true,
          updated_at = now()
      where id = v_inv.id;
    end if;
    select * into v_inv from public.invoices where id = p_invoice_id;
    return public.invoice_json_with_staff(v_inv);
  end if;

  if not v_inv.retention_snapshotted then
    v_bps := 0;
    if v_inv.job_id is not null then
      select * into v_job
      from public.jobs
      where id = v_inv.job_id
        and organization_id = v_inv.organization_id;
      if found then
        v_bps := coalesce(v_job.retention_bps, 0);
      end if;
    end if;
  else
    v_bps := coalesce(v_inv.retention_bps, 0);
  end if;

  v_lines := public.invoice_lines_without_retention(v_inv.line_items);

  if v_inv.job_id is not null and v_bps > 0 then
    v_base := public.invoice_retention_base_cents(v_lines);
    if v_base > 0 then
      v_held := floor(v_base::float8 * v_bps::float8 / 10000 + 0.5)::bigint;
    else
      v_held := 0;
    end if;
    v_existing := public.invoice_retention_elements(v_inv.line_items);
    v_line_id := nullif(v_existing->0->>'id', '');
    if v_line_id is null then
      v_line_id := 'line-ret-' || v_inv.id;
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'id', v_line_id,
      'description', 'Retention held (' || public.retention_percent_label(v_bps) || ')',
      'quantity', 1,
      'unitCents', -v_held,
      'isRetention', true
    ));
  end if;

  v_next := v_lines;
  if v_next is distinct from v_inv.line_items
    or v_inv.retention_bps is distinct from v_bps
    or not v_inv.retention_snapshotted
  then
    -- Payments freeze lines. Leave a paid-in-part invoice as it is.
    if coalesce(v_inv.amount_paid_cents, 0) > 0
      and v_next is distinct from v_inv.line_items
    then
      raise exception 'This invoice has payments. Issue a credit memo instead.';
    end if;
    update public.invoices
    set line_items = v_next,
        retention_bps = v_bps,
        retention_snapshotted = true,
        updated_at = now()
    where id = v_inv.id;
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id;
  return public.invoice_json_with_staff(v_inv);
end;
$$;

revoke all on function public.recalc_invoice_retention(text) from public, anon;
grant execute on function public.recalc_invoice_retention(text) to authenticated, service_role;

-- Line edit and retention recalc are one write. If recalc raises, the
-- line change rolls back with it. The caller still cannot change the
-- retention line, the snapshot rate, or the release columns.
create or replace function public.save_invoice_with_retention(
  p_id text,
  p_expected_version bigint,
  p_patch jsonb,
  p_require_draft boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_old public.invoices;
  v_row public.invoices;
  v_role text := coalesce(auth.role(), '');
begin
  if p_id is null or p_id = '' then
    raise exception 'invoice id is required' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invoice patch is required' using errcode = '22023';
  end if;

  select * into v_old
  from public.invoices
  where id = p_id
  for update;
  if not found then
    return null;
  end if;

  if v_role <> 'service_role'
    and v_old.organization_id not in (select public.current_user_org_ids())
  then
    return null;
  end if;

  if p_patch ? 'line_items'
    and public.invoice_retention_elements(p_patch->'line_items')
      is distinct from public.invoice_retention_elements(v_old.line_items)
  then
    raise exception 'Retention lines are set by the server';
  end if;

  if coalesce(v_old.amount_paid_cents, 0) > 0
    and (
      (p_patch ? 'line_items' and p_patch->'line_items' is distinct from v_old.line_items)
      or (
        p_patch ? 'tax_rate_bps'
        and (p_patch->>'tax_rate_bps')::integer is distinct from v_old.tax_rate_bps
      )
    )
  then
    raise exception 'This invoice has payments. Issue a credit memo instead.';
  end if;

  perform set_config('app.invoice_retention_save', 'on', true);

  update public.invoices
  set
    number = case when p_patch ? 'number' then (p_patch->>'number')::integer else number end,
    customer_id = case when p_patch ? 'customer_id' then coalesce(p_patch->>'customer_id', '') else customer_id end,
    site_id = case when p_patch ? 'site_id' then nullif(p_patch->>'site_id', '') else site_id end,
    job_id = case when p_patch ? 'job_id' then nullif(p_patch->>'job_id', '') else job_id end,
    change_order_id = case
      when p_patch ? 'change_order_id' then nullif(p_patch->>'change_order_id', '')
      else change_order_id
    end,
    status = case when p_patch ? 'status' then coalesce(nullif(p_patch->>'status', ''), status) else status end,
    issue_date = case when p_patch ? 'issue_date' then (p_patch->>'issue_date')::date else issue_date end,
    due_date = case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else due_date end,
    line_items = case when p_patch ? 'line_items' then p_patch->'line_items' else line_items end,
    tax_rate_bps = case
      when p_patch ? 'tax_rate_bps' then coalesce((p_patch->>'tax_rate_bps')::integer, 0)
      else tax_rate_bps
    end,
    tax_cents = case
      when not (p_patch ? 'tax_cents') then tax_cents
      when jsonb_typeof(p_patch->'tax_cents') = 'null' then null
      else (p_patch->>'tax_cents')::integer
    end,
    memo = case when p_patch ? 'memo' then coalesce(p_patch->>'memo', '') else memo end,
    sent_via = case when p_patch ? 'sent_via' then nullif(p_patch->>'sent_via', '') else sent_via end,
    sent_at = case
      when not (p_patch ? 'sent_at') then sent_at
      when jsonb_typeof(p_patch->'sent_at') = 'null' then null
      else (p_patch->>'sent_at')::timestamptz
    end,
    paid_at = case
      when not (p_patch ? 'paid_at') then paid_at
      when jsonb_typeof(p_patch->'paid_at') = 'null' then null
      else (p_patch->>'paid_at')::timestamptz
    end,
    payment_method = case
      when p_patch ? 'payment_method' then nullif(p_patch->>'payment_method', '')
      else payment_method
    end,
    payment_intent_id = case
      when p_patch ? 'payment_intent_id' then nullif(p_patch->>'payment_intent_id', '')
      else payment_intent_id
    end,
    updated_at = case
      when p_patch ? 'updated_at' then coalesce((p_patch->>'updated_at')::timestamptz, now())
      else now()
    end,
    reminders_paused_at = case
      when not (p_patch ? 'reminders_paused_at') then reminders_paused_at
      when jsonb_typeof(p_patch->'reminders_paused_at') = 'null' then null
      else (p_patch->>'reminders_paused_at')::timestamptz
    end
  where id = p_id
    and version = p_expected_version
    and (not coalesce(p_require_draft, false) or status = 'draft')
  returning * into v_row;

  if not found then
    perform set_config('app.invoice_retention_save', 'off', true);
    return null;
  end if;

  -- Same transaction as the line write. A recalc error undoes the update.
  perform public.recalc_invoice_retention(p_id);
  perform set_config('app.invoice_retention_save', 'off', true);

  select * into v_row from public.invoices where id = p_id;
  return public.invoice_json_with_staff(v_row);
end;
$$;

revoke all on function public.save_invoice_with_retention(text, bigint, jsonb, boolean) from public, anon;
grant execute on function public.save_invoice_with_retention(text, bigint, jsonb, boolean) to authenticated, service_role;
grant execute on function public.invoice_json_with_staff(public.invoices) to service_role;

-- Summary: Held only. Release billed and collected stay 0 until releases exist.
-- Still to bill equals Held while nothing has been released.

create or replace function public.job_retention_summary(p_job_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_job public.jobs;
  v_held bigint := 0;
begin
  if p_job_id is null or p_job_id = '' then
    raise exception 'job id is required' using errcode = '22023';
  end if;

  select * into v_job from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_job.organization_id not in (select public.current_user_org_ids()) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  select coalesce(sum(public.invoice_retention_held_cents(i.line_items)), 0)::bigint
    into v_held
  from public.invoices i
  where i.organization_id = v_job.organization_id
    and i.job_id = v_job.id
    and i.is_retention_release = false
    and i.status not in ('draft', 'void');

  return jsonb_build_object(
    'job_id', v_job.id,
    'retention_bps', v_job.retention_bps,
    'held_cents', v_held,
    'release_billed_cents', 0,
    'still_to_bill_cents', v_held,
    'retention_collected_cents', 0
  );
end;
$$;

revoke all on function public.job_retention_summary(text) from public, anon;
grant execute on function public.job_retention_summary(text) to authenticated;

-- Org still-to-bill for the dashboard and Ask JobsFlow. 3a: equals Held.

drop function if exists public.org_retention_still_to_bill();

create or replace function public.org_retention_still_to_bill(p_org uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_held bigint := 0;
begin
  if p_org is null then
    raise exception 'organization id is required' using errcode = '22023';
  end if;
  if p_org not in (select public.current_user_org_ids()) then
    raise exception 'Not a member of this organization' using errcode = '42501';
  end if;

  select coalesce(sum(public.invoice_retention_held_cents(i.line_items)), 0)::bigint
    into v_held
  from public.invoices i
  where i.organization_id = p_org
    and i.job_id is not null
    and i.is_retention_release = false
    and i.status not in ('draft', 'void');

  return jsonb_build_object(
    'held_cents', v_held,
    'still_to_bill_cents', v_held,
    'release_billed_cents', 0,
    'retention_collected_cents', 0
  );
end;
$$;

revoke all on function public.org_retention_still_to_bill(uuid) from public, anon;
grant execute on function public.org_retention_still_to_bill(uuid) to authenticated;

-- Invoice create snapshots retention after the row exists. ------------------

create or replace function public.create_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org uuid := (p_invoice->>'organization_id')::uuid;
  v_job text := nullif(p_invoice->>'job_id', '');
  v_change_order text := nullif(p_invoice->>'change_order_id', '');
  v_existing public.invoices;
  v_row public.invoices;
  v_floor integer;
  v_highest integer;
  v_lines jsonb;
begin
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if not public.current_user_is_office_or_above(v_org) then
    raise exception 'Only office staff can create invoices' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  if v_change_order is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and change_order_id = v_change_order
      and status <> 'void'
    limit 1;
    if found then
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  elsif v_job is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and job_id = v_job
      and status <> 'void'
      and change_order_id is null
    order by created_at
    limit 1;
    if found then
      update public.jobs
      set invoice_id = v_existing.id
      where id = v_job and organization_id = v_org
        and invoice_id is distinct from v_existing.id;
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  end if;

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.invoices where organization_id = v_org;

  v_lines := public.invoice_lines_without_retention(coalesce(p_invoice->'line_items', '[]'::jsonb));

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, change_order_id, status,
    issue_date, due_date, line_items, tax_rate_bps, memo,
    sent_via, sent_at, paid_at, payment_method, payment_intent_id,
    created_at, updated_at
  ) values (
    p_invoice->>'id',
    v_org,
    greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1),
    coalesce(p_invoice->>'customer_id', ''),
    nullif(p_invoice->>'site_id', ''),
    v_job,
    v_change_order,
    coalesce(p_invoice->>'status', 'draft'),
    (p_invoice->>'issue_date')::date,
    (p_invoice->>'due_date')::date,
    v_lines,
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'memo', ''),
    nullif(p_invoice->>'sent_via', ''),
    (p_invoice->>'sent_at')::timestamptz,
    (p_invoice->>'paid_at')::timestamptz,
    nullif(p_invoice->>'payment_method', ''),
    nullif(p_invoice->>'payment_intent_id', ''),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
  )
  returning * into v_row;

  insert into public.invoice_staff (
    invoice_id, organization_id, notes, activity, reminders_paused_reason
  ) values (
    v_row.id,
    v_org,
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->'activity', '[]'::jsonb),
    nullif(p_invoice->>'reminders_paused_reason', '')
  )
  on conflict (invoice_id) do update
  set
    notes = excluded.notes,
    activity = excluded.activity,
    reminders_paused_reason = excluded.reminders_paused_reason,
    updated_at = now();

  if v_job is not null and v_change_order is null then
    update public.jobs
    set invoice_id = v_row.id
    where id = v_job and organization_id = v_org;
  end if;

  perform public.recalc_invoice_retention(v_row.id);
  select * into v_row from public.invoices where id = v_row.id;

  return jsonb_build_object(
    'invoice', public.invoice_json_with_staff(v_row),
    'created', true
  );
end;
$$;

revoke all on function public.create_invoice(jsonb) from public, anon;
grant execute on function public.create_invoice(jsonb) to authenticated;

create or replace function public.create_change_order_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := (p_invoice->>'organization_id')::uuid;
  v_job text := nullif(p_invoice->>'job_id', '');
  v_change_order text := nullif(p_invoice->>'change_order_id', '');
  v_existing public.invoices;
  v_row public.invoices;
  v_floor integer;
  v_highest integer;
  v_quote public.quotes;
  v_staff public.invoice_staff;
  v_lines jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the service role can create a change-order invoice'
      using errcode = '42501';
  end if;
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if v_change_order is null or v_job is null then
    raise exception 'change_order_id and job_id are required' using errcode = '22023';
  end if;

  select * into v_quote
  from public.quotes
  where id = v_change_order
    and organization_id = v_org;
  if not found
    or v_quote.kind <> 'change_order'
    or v_quote.status <> 'accepted'
    or v_quote.job_id is distinct from v_job
  then
    raise exception 'Change order is not an accepted change order on this job'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  select * into v_existing
  from public.invoices
  where organization_id = v_org
    and change_order_id = v_change_order
    and status <> 'void'
  limit 1;
  if found then
    select * into v_staff from public.invoice_staff where invoice_id = v_existing.id;
    return jsonb_build_object(
      'invoice',
      to_jsonb(v_existing) || jsonb_build_object(
        'notes', coalesce(v_staff.notes, ''),
        'activity', coalesce(v_staff.activity, '[]'::jsonb),
        'qbo_push_error', v_staff.qbo_push_error,
        'reminders_paused_reason', v_staff.reminders_paused_reason
      ),
      'created', false
    );
  end if;

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.invoices where organization_id = v_org;

  v_lines := public.invoice_lines_without_retention(coalesce(p_invoice->'line_items', '[]'::jsonb));

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, change_order_id, status,
    issue_date, due_date, line_items, tax_rate_bps, memo,
    created_at, updated_at
  ) values (
    p_invoice->>'id',
    v_org,
    greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1),
    coalesce(p_invoice->>'customer_id', ''),
    nullif(p_invoice->>'site_id', ''),
    v_job,
    v_change_order,
    'draft',
    (p_invoice->>'issue_date')::date,
    (p_invoice->>'due_date')::date,
    v_lines,
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'memo', ''),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
  )
  returning * into v_row;

  insert into public.invoice_staff (invoice_id, organization_id, notes, activity)
  values (
    v_row.id,
    v_org,
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->'activity', '[]'::jsonb)
  )
  on conflict (invoice_id) do update
  set
    notes = excluded.notes,
    activity = excluded.activity,
    updated_at = now()
  returning * into v_staff;

  perform public.recalc_invoice_retention(v_row.id);
  select * into v_row from public.invoices where id = v_row.id;
  select * into v_staff from public.invoice_staff where invoice_id = v_row.id;

  return jsonb_build_object(
    'invoice',
    to_jsonb(v_row) || jsonb_build_object(
      'notes', v_staff.notes,
      'activity', v_staff.activity,
      'qbo_push_error', v_staff.qbo_push_error,
      'reminders_paused_reason', v_staff.reminders_paused_reason
    ),
    'created', true
  );
end;
$$;

revoke all on function public.create_change_order_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.create_change_order_invoice(jsonb) to service_role;
