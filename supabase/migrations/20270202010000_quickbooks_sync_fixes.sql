-- Invoice numbers are unique per shop for invoices made in JobsFlow. The
-- numbers on imported invoices (qb-inv-*) belong to QuickBooks.
alter table public.invoices drop constraint invoices_organization_id_number_key;
create unique index invoices_org_jobsflow_number_key
  on public.invoices (organization_id, number)
  where id not like 'qb-inv-%';

-- Unchanged except: an amount taken from QuickBooks is not queued to go back.
create or replace function public.payments_qbo_mark_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.source <> 'jobsflow'
    or current_setting('app.quickbooks_payment_pull', true) = 'on'
  then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.qbo_push_state is null and exists (
      select 1 from public.invoices i
      where i.id = new.invoice_id and i.qbo_push_state is not null
    ) then
      new.qbo_push_state := 'pending';
    end if;
    return new;
  end if;
  if old.qbo_push_state is null or new.qbo_push_state is distinct from old.qbo_push_state then
    return new;
  end if;
  if (new.method, new.amount_cents, new.received_on, new.reference)
    is distinct from (old.method, old.amount_cents, old.received_on, old.reference)
  then
    new.qbo_push_state := 'pending';
    new.qbo_push_error := null;
  end if;
  return new;
end;
$$;

-- Unchanged except the two blocks for payments recorded in JobsFlow.
drop function public.quickbooks_sync_payments(uuid, jsonb, boolean);
create function public.quickbooks_sync_payments(
  p_org uuid,
  p_payments jsonb,
  p_complete boolean,
  p_pulled_at timestamptz default null,
  p_invoice_ids text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_received int;
  v_valid int;
  v_added int := 0;
  v_changed int := 0;
  v_removed int := 0;
  v_linked int := 0;
  v_touched text[] := '{}';
  v_ids text[];
  inv public.invoices;
  v_paid bigint;
  v_invoices jsonb := '[]'::jsonb;
begin
  -- The scheduled sync runs as the service role (no user); everyone else
  -- must be office staff of p_org.
  if p_org is null
    or (
      coalesce(auth.role(), '') <> 'service_role'
      and (
        p_org not in (select public.current_user_org_ids())
        or not public.current_user_is_office_or_above(p_org)
      )
    )
  then
    raise exception 'Only office staff can sync QuickBooks payments';
  end if;

  v_received := jsonb_array_length(coalesce(p_payments, '[]'::jsonb));

  create temp table if not exists qb_sync_payments (
    external_id text primary key,
    invoice_id text not null,
    method text not null,
    amount_cents bigint not null,
    received_on date not null,
    reference text not null,
    jobsflow_payment_id text,
    qbo_payment_id text
  ) on commit drop;
  truncate qb_sync_payments;

  insert into qb_sync_payments
  select distinct on (e->>'externalId')
    e->>'externalId',
    e->>'invoiceId',
    e->>'method',
    (e->>'amountCents')::bigint,
    (e->>'receivedOn')::date,
    left(coalesce(e->>'reference', ''), 200),
    nullif(e->>'jobsflowPaymentId', ''),
    nullif(e->>'qboPaymentId', '')
  from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) e
  join public.invoices i
    on i.id = e->>'invoiceId' and i.organization_id = p_org
  where (e->>'externalId') like 'qb-pay-%'
    and (i.id like 'qb-inv-%' or i.qbo_invoice_id is not null)
    and (e->>'method') in ('check', 'ach', 'cash', 'card', 'other')
    and (e->>'amountCents') ~ '^[0-9]+$'
    and (e->>'amountCents')::bigint > 0
    and (e->>'receivedOn') ~ '^\d{4}-\d{2}-\d{2}$';
  get diagnostics v_valid = row_count;

  -- QBO copies of JobsFlow payments whose push didn't get to save the link.
  update public.payments p
  set external_id = s.external_id,
      qbo_payment_id = coalesce(p.qbo_payment_id, s.qbo_payment_id)
  from qb_sync_payments s
  where p.organization_id = p_org
    and p.id = s.jobsflow_payment_id
    and p.source = 'jobsflow'
    and p.invoice_id = s.invoice_id
    and p.external_id is null
    and not exists (
      select 1 from public.payments q
      where q.organization_id = p_org and q.external_id = s.external_id
    );
  get diagnostics v_linked = row_count;

  with added as (
    insert into public.payments (
      id, organization_id, invoice_id, method, amount_cents, received_on,
      reference, source, external_id, created_by
    )
    select
      'pay_' || replace(gen_random_uuid()::text, '-', ''),
      p_org, s.invoice_id, s.method, s.amount_cents, s.received_on,
      s.reference, 'quickbooks', s.external_id, null
    from qb_sync_payments s
    where not exists (
      select 1 from public.payments p
      where p.organization_id = p_org and p.external_id = s.external_id
    )
      and not (
        s.jobsflow_payment_id is not null
        and (
          exists (
            select 1 from public.payments p
            where p.organization_id = p_org and p.id = s.jobsflow_payment_id
          )
          or exists (
            select 1 from public.quickbooks_payment_deletes d
            where d.organization_id = p_org and d.payment_id = s.jobsflow_payment_id
          )
        )
      )
    returning invoice_id
  )
  select count(*), coalesce(array_agg(invoice_id), '{}') into v_added, v_ids from added;
  v_touched := v_touched || v_ids;

  with changed as (
    update public.payments p
    set
      method = s.method,
      amount_cents = s.amount_cents,
      received_on = s.received_on,
      reference = s.reference,
      updated_at = now()
    from qb_sync_payments s
    where p.organization_id = p_org
      and p.source = 'quickbooks'
      and p.external_id = s.external_id
      and (p.method, p.amount_cents, p.received_on, p.reference)
        is distinct from (s.method, s.amount_cents, s.received_on, s.reference)
    returning p.invoice_id
  )
  select count(*), coalesce(array_agg(invoice_id), '{}') into v_changed, v_ids from changed;
  v_touched := v_touched || v_ids;

  -- A payment recorded here and already in QuickBooks follows QuickBooks. Not
  -- one that is waiting to be sent, was sent after this pull began, or was
  -- taken by card checkout (Stripe owns those).
  perform set_config('app.quickbooks_payment_pull', 'on', true);
  with changed as (
    update public.payments p
    set amount_cents = s.amount_cents, updated_at = now()
    from qb_sync_payments s
    where p.organization_id = p_org
      and p.source = 'jobsflow'
      and p.external_id = s.external_id
      and p.qbo_push_state = 'synced'
      and p.qbo_pushed_at < p_pulled_at
      and p.invoice_id = any (p_invoice_ids)
      and p.reference not like 'stripe:%'
      and p.amount_cents <> s.amount_cents
    returning p.invoice_id
  )
  select v_changed + count(*), coalesce(array_agg(invoice_id), '{}') into v_changed, v_ids from changed;
  v_touched := v_touched || v_ids;
  perform set_config('app.quickbooks_payment_pull', '', true);

  if p_complete then
    with removed as (
      delete from public.payments p
      where p.organization_id = p_org
        and p.source = 'quickbooks'
        and not exists (
          select 1 from qb_sync_payments s where s.external_id = p.external_id
        )
      returning p.invoice_id
    )
    select count(*), coalesce(array_agg(invoice_id), '{}') into v_removed, v_ids from removed;
    v_touched := v_touched || v_ids;

    with removed as (
      delete from public.payments p
      where p.organization_id = p_org
        and p.source = 'jobsflow'
        and p.external_id is not null
        and p.qbo_push_state = 'synced'
        and p.qbo_pushed_at < p_pulled_at
        and p.invoice_id = any (p_invoice_ids)
        and p.reference not like 'stripe:%'
        and not exists (
          select 1 from qb_sync_payments s where s.external_id = p.external_id
        )
      returning p.invoice_id
    )
    select v_removed + count(*), coalesce(array_agg(invoice_id), '{}') into v_removed, v_ids from removed;
    v_touched := v_touched || v_ids;
  end if;

  -- Recompute amount paid on each touched invoice. A QuickBooks-imported
  -- invoice keeps the status QuickBooks gave it; an invoice JobsFlow pushed
  -- to QuickBooks is JobsFlow's, so it goes paid / back to sent like a
  -- payment recorded here (invoice_apply_payments).
  for inv in
    select * from public.invoices
    where id = any (v_touched) and organization_id = p_org
    order by id
    for update
  loop
    if inv.id not like 'qb-inv-%' then
      inv := public.invoice_apply_payments(inv.id, 'Payments updated from QuickBooks');
      v_invoices := v_invoices || jsonb_build_array(to_jsonb(inv));
      continue;
    end if;
    select coalesce(sum(amount_cents), 0) into v_paid
    from public.payments where invoice_id = inv.id;
    v_paid := least(v_paid, public.invoice_total_cents(inv.line_items, inv.tax_rate_bps, inv.tax_cents));
    if v_paid is distinct from inv.amount_paid_cents then
      perform set_config('app.invoice_payment_write', 'on', true);
      update public.invoices
      set amount_paid_cents = v_paid, updated_at = now()
      where id = inv.id
      returning * into inv;
      perform set_config('app.invoice_payment_write', '', true);
    end if;
    v_invoices := v_invoices || jsonb_build_array(to_jsonb(inv));
  end loop;

  return jsonb_build_object(
    'added', v_added,
    'changed', v_changed,
    'removed', v_removed,
    'linked', v_linked,
    'skipped', v_received - v_valid,
    'invoices', v_invoices
  );
end;
$$;

revoke all on function public.quickbooks_sync_payments(uuid, jsonb, boolean, timestamptz, text[]) from public, anon;
grant execute on function public.quickbooks_sync_payments(uuid, jsonb, boolean, timestamptz, text[]) to authenticated, service_role;
