-- QuickBooks-imported invoices carry QuickBooks' own tax.
--
-- QuickBooks can tax some lines of an invoice and not others (#1030: 8% on
-- $131.25 of a $216.25 subtotal = $10.50). JobsFlow has one rate per
-- invoice in whole basis points, and no such rate gives $10.50, so imported
-- invoices came out a cent off. tax_cents holds QuickBooks' TotalTax; when
-- set, the total is subtotal + tax_cents instead of subtotal × rate.
-- Only qb-inv-* rows may set it: invoices made in JobsFlow keep their rate.

alter table public.invoices
  add column if not exists tax_cents bigint;

alter table public.invoices
  drop constraint if exists invoices_tax_cents_imported_only;
alter table public.invoices
  add constraint invoices_tax_cents_imported_only
  check (tax_cents is null or (id like 'qb-inv-%' and tax_cents >= 0));

create or replace function public.invoice_total_cents(
  p_lines jsonb,
  p_tax_bps integer,
  p_tax_cents bigint
)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case
    when p_tax_cents is null then public.invoice_total_cents(p_lines, p_tax_bps)
    else public.invoice_total_cents(p_lines, 0) + p_tax_cents
  end;
$$;

-- Same as 20261218010000, except amount paid on an imported invoice is
-- capped at its total with QuickBooks' tax.
create or replace function public.quickbooks_sync_payments(
  p_org uuid,
  p_payments jsonb,
  p_complete boolean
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

revoke all on function public.quickbooks_sync_payments(uuid, jsonb, boolean) from public, anon;
grant execute on function public.quickbooks_sync_payments(uuid, jsonb, boolean) to authenticated, service_role;
