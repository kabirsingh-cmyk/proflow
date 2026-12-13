-- JobsFlow invoices go to QuickBooks Online (QBO), and QBO payments come back.
--
-- When an invoice is sent from JobsFlow it is pushed to QBO (server side,
-- src/lib/quickbooks/push.ts). These columns link the two copies:
--
--   customers.qbo_customer_id  QBO Customer.Id for a customer made in JobsFlow
--                              (qb-cus-* customers already carry it in their id)
--   invoices.qbo_invoice_id    QBO Invoice.Id of the pushed copy
--   invoices.qbo_sync_token    QBO's version of that copy; an update must send
--                              the current one or QBO refuses it
--   invoices.qbo_push_state    null = never pushed
--                              pushing  = a push holds the claim (qbo_push_started_at)
--                              pending  = changed in JobsFlow since the last push
--                              synced   = QBO matches, same total
--                              mismatch = pushed, but QBO's total differs
--                                         (qbo_total_cents) — usually tax
--                              failed   = last push failed (qbo_push_error)
--
-- The 15-minute pull skips the QBO copies of pushed invoices and customers
-- (no qb-inv-* duplicates) and books their payments on the JobsFlow invoice.

alter table public.customers
  add column if not exists qbo_customer_id text;

alter table public.invoices
  add column if not exists qbo_invoice_id text,
  add column if not exists qbo_sync_token text,
  add column if not exists qbo_push_state text,
  add column if not exists qbo_push_error text,
  add column if not exists qbo_push_started_at timestamptz,
  add column if not exists qbo_pushed_at timestamptz,
  add column if not exists qbo_total_cents bigint;

alter table public.invoices drop constraint if exists invoices_qbo_push_state_check;
alter table public.invoices add constraint invoices_qbo_push_state_check
  check (qbo_push_state in ('pushing', 'pending', 'synced', 'mismatch', 'failed'));

-- Invoices that came from QBO are never pushed back.
alter table public.invoices drop constraint if exists invoices_qbo_not_imported_check;
alter table public.invoices add constraint invoices_qbo_not_imported_check
  check (id not like 'qb-inv-%' or (qbo_invoice_id is null and qbo_push_state is null));

-- One JobsFlow copy per QBO record (a retry can never link a second one).
create unique index if not exists invoices_org_qbo_invoice_id_key
  on public.invoices (organization_id, qbo_invoice_id)
  where qbo_invoice_id is not null;
create unique index if not exists customers_org_qbo_customer_id_key
  on public.customers (organization_id, qbo_customer_id)
  where qbo_customer_id is not null;

-- An edit to anything the push sends marks the invoice for another push
-- (also while a push is running: that push then leaves it pending).
create or replace function public.invoices_qbo_mark_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.qbo_push_state is null or new.qbo_push_state is distinct from old.qbo_push_state then
    return new;
  end if;
  if new.customer_id is distinct from old.customer_id
    or new.number is distinct from old.number
    or new.issue_date is distinct from old.issue_date
    or new.due_date is distinct from old.due_date
    or new.line_items is distinct from old.line_items
    or new.tax_rate_bps is distinct from old.tax_rate_bps
    or new.notes is distinct from old.notes
    or new.memo is distinct from old.memo
    or (new.status = 'void') is distinct from (old.status = 'void')
  then
    new.qbo_push_state := 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists invoices_qbo_mark_pending on public.invoices;
create trigger invoices_qbo_mark_pending
  before update on public.invoices
  for each row execute function public.invoices_qbo_mark_pending();

-- Payments that came from QBO are changed in QBO, not here (the next sync
-- would put them back). Otherwise unchanged from 20261214010000.
create or replace function public.update_invoice_payment(
  p_payment_id text,
  p_method text,
  p_amount_cents bigint,
  p_received_on date,
  p_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  old_pay public.payments;
  pay public.payments;
  inv public.invoices;
  v_others bigint;
  v_total bigint;
begin
  select * into old_pay from public.payments where id = p_payment_id;
  if not found then
    raise exception 'Payment not found';
  end if;
  inv := public.invoice_for_payment(old_pay.invoice_id);
  if old_pay.source = 'quickbooks' then
    raise exception 'This payment came from QuickBooks — change or delete it in QuickBooks';
  end if;
  select * into old_pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment not found';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
  end if;

  select coalesce(sum(amount_cents), 0) into v_others
  from public.payments where invoice_id = inv.id and id <> p_payment_id;
  v_total := public.invoice_total_cents(inv.line_items, inv.tax_rate_bps);
  if v_others + p_amount_cents > v_total then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_total - v_others, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  update public.payments
  set
    method = p_method,
    amount_cents = p_amount_cents,
    received_on = p_received_on,
    reference = trim(coalesce(p_reference, '')),
    updated_at = now()
  where id = p_payment_id
  returning * into pay;

  inv := public.invoice_apply_payments(
    inv.id,
    'Payment edited · was ' || public.payment_summary(old_pay) || ' → now ' || public.payment_summary(pay)
  );
  return jsonb_build_object('invoice', to_jsonb(inv), 'payment', to_jsonb(pay));
end;
$$;

create or replace function public.delete_invoice_payment(p_payment_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  old_pay public.payments;
  inv public.invoices;
begin
  select * into old_pay from public.payments where id = p_payment_id;
  if not found then
    raise exception 'Payment not found';
  end if;
  inv := public.invoice_for_payment(old_pay.invoice_id);
  if old_pay.source = 'quickbooks' then
    raise exception 'This payment came from QuickBooks — change or delete it in QuickBooks';
  end if;
  delete from public.payments where id = p_payment_id returning * into old_pay;
  if not found then
    raise exception 'Payment not found';
  end if;

  inv := public.invoice_apply_payments(inv.id, 'Payment deleted · ' || public.payment_summary(old_pay));
  return jsonb_build_object('invoice', to_jsonb(inv), 'payment', to_jsonb(old_pay));
end;
$$;


-- Payment sync: also accepts QBO payments on invoices JobsFlow pushed (their
-- invoiceId is the JobsFlow id; server-import.ts maps it). Otherwise
-- unchanged from 20261215030000.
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
    and (i.id like 'qb-inv-%' or i.qbo_invoice_id is not null)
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
grant execute on function public.quickbooks_sync_payments(uuid, jsonb, boolean) to authenticated, service_role;
