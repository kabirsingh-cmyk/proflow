-- Payments received in QuickBooks show up in JobsFlow.
--
-- "Sync now" reads QuickBooks Payment records. Each one pays one or more
-- invoices; we keep one payments row per (QuickBooks payment, invoice), keyed
-- by external_id, with source = 'quickbooks'. They are read-only here:
-- invoice_for_payment already refuses office edits on QuickBooks-imported
-- (qb-inv-*) invoices, and quickbooks_sync_payments below is the only writer.
--
-- For a QuickBooks-imported invoice, QuickBooks decides the status (from its
-- balance, as the import already does). This sync only sets
-- amount_paid_cents from the payment rows, so "Partially paid" and the
-- balance are right; it never changes status.

alter table public.payments drop constraint if exists payments_method_check;
alter table public.payments add constraint payments_method_check
  check (method in ('check', 'ach', 'cash', 'card', 'other'));

alter table public.payments
  add column if not exists source text not null default 'jobsflow',
  add column if not exists external_id text;

alter table public.payments drop constraint if exists payments_source_check;
alter table public.payments add constraint payments_source_check
  check (source in ('jobsflow', 'quickbooks'));

alter table public.payments drop constraint if exists payments_external_id_key;
alter table public.payments add constraint payments_external_id_key
  unique (organization_id, external_id);

create or replace function public.payment_summary(p public.payments)
returns text
language sql
immutable
set search_path = public
as $$
  select
    case p.method
      when 'check' then 'Check'
      when 'ach' then 'ACH'
      when 'cash' then 'Cash'
      when 'card' then 'Card'
      when 'other' then 'Other'
      else p.method
    end
    || case when p.reference <> '' then ' ' || p.reference else '' end
    || ' · $' || to_char(p.amount_cents / 100.0, 'FM999,999,999,990.00')
    || ' · received ' || to_char(p.received_on, 'YYYY-MM-DD');
$$;

-- QuickBooks owns its imported invoices: a re-sync may change their lines,
-- tax or void them even after payments came in. The guard still applies to
-- invoices made in JobsFlow.
create or replace function public.invoices_guard_payments()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('app.invoice_payment_write', true), '') = 'on' then
    return new;
  end if;
  if new.amount_paid_cents is distinct from old.amount_paid_cents then
    raise exception 'amount_paid_cents is set from payments only';
  end if;
  if old.amount_paid_cents > 0 and old.id not like 'qb-inv-%' then
    if new.line_items is distinct from old.line_items
      or new.tax_rate_bps is distinct from old.tax_rate_bps then
      raise exception 'This invoice has payments recorded — delete them before changing its lines or tax';
    end if;
    if new.status = 'void' then
      raise exception 'This invoice has payments recorded — delete them before voiding it';
    end if;
  end if;
  return new;
end;
$$;

-- Bring the org's QuickBooks payments in line with one sync's pull.
-- p_payments: [{externalId, invoiceId, method, amountCents, receivedOn, reference}]
-- p_complete: the pull read every QuickBooks payment (not cut off by the row
-- cap), so QuickBooks payments we hold that weren't in it were deleted in
-- QuickBooks and are removed here too.
-- Payments for invoices not (yet) in JobsFlow are skipped and counted.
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
  v_touched text[] := '{}';
  v_ids text[];
  inv public.invoices;
  v_paid bigint;
  v_invoices jsonb := '[]'::jsonb;
begin
  if p_org is null
    or p_org not in (select public.current_user_org_ids())
    or not public.current_user_is_office_or_above(p_org)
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
    reference text not null
  ) on commit drop;
  truncate qb_sync_payments;

  insert into qb_sync_payments
  select distinct on (e->>'externalId')
    e->>'externalId',
    e->>'invoiceId',
    e->>'method',
    (e->>'amountCents')::bigint,
    (e->>'receivedOn')::date,
    left(coalesce(e->>'reference', ''), 200)
  from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) e
  join public.invoices i
    on i.id = e->>'invoiceId' and i.organization_id = p_org
  where (e->>'externalId') like 'qb-pay-%'
    and (e->>'invoiceId') like 'qb-inv-%'
    and (e->>'method') in ('check', 'ach', 'cash', 'card', 'other')
    and (e->>'amountCents') ~ '^[0-9]+$'
    and (e->>'amountCents')::bigint > 0
    and (e->>'receivedOn') ~ '^\d{4}-\d{2}-\d{2}$';
  get diagnostics v_valid = row_count;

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

  -- Recompute amount paid on each touched invoice (status is QuickBooks').
  for inv in
    select * from public.invoices
    where id = any (v_touched) and organization_id = p_org
    order by id
    for update
  loop
    select coalesce(sum(amount_cents), 0) into v_paid
    from public.payments where invoice_id = inv.id;
    v_paid := least(v_paid, public.invoice_total_cents(inv.line_items, inv.tax_rate_bps));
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
    'skipped', v_received - v_valid,
    'invoices', v_invoices
  );
end;
$$;

revoke all on function public.quickbooks_sync_payments(uuid, jsonb, boolean) from public, anon;
grant execute on function public.quickbooks_sync_payments(uuid, jsonb, boolean) to authenticated;
