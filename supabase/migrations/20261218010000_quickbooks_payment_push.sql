-- Payments recorded in JobsFlow (check, cash, ACH, card) go to QuickBooks
-- Online as a QBO Payment linked to the invoice's QBO copy
-- (src/lib/quickbooks/payment-push.ts). Edits and deletes made in JobsFlow
-- follow (Kabir, 2026-12-13: the office/bookkeeping agent works in JobsFlow
-- only). QBO deposits them to Undeposited Funds (QBO's default).
--
--   payments.qbo_payment_id    QBO Payment.Id of the pushed copy
--   payments.qbo_sync_token    QBO's version of it at the last push
--   payments.qbo_push_state    null    = not going to QBO (invoice isn't there)
--                              pending = waiting to be sent (new, edited, or
--                                        its invoice isn't in QBO yet)
--                              pushing = a push holds the claim
--                              synced  = QBO has this version
--                              failed  = QBO refused it (qbo_push_error); Retry
--
-- No double counting: a pushed payment also gets external_id =
-- the id the pull gives that QBO payment (qb-pay-<org key>-<payment>-<invoice>),
-- so the pull finds it already there. The QBO copy also carries
-- "JobsFlow payment <id>" in its private note: a pull that runs before the
-- push saved its link (a crash, or a sync that doesn't hold the org lock)
-- links that row instead of importing a second one.
--
-- Payments that came from QBO (source = 'quickbooks') are never pushed back.

alter table public.payments
  add column if not exists qbo_payment_id text,
  add column if not exists qbo_sync_token text,
  add column if not exists qbo_push_state text,
  add column if not exists qbo_push_error text,
  add column if not exists qbo_push_started_at timestamptz,
  add column if not exists qbo_pushed_at timestamptz;

alter table public.payments drop constraint if exists payments_qbo_push_state_check;
alter table public.payments add constraint payments_qbo_push_state_check
  check (qbo_push_state in ('pending', 'pushing', 'synced', 'failed'));

alter table public.payments drop constraint if exists payments_qbo_not_imported_check;
alter table public.payments add constraint payments_qbo_not_imported_check
  check (source = 'jobsflow' or (qbo_payment_id is null and qbo_push_state is null));

create unique index if not exists payments_org_qbo_payment_id_key
  on public.payments (organization_id, qbo_payment_id)
  where qbo_payment_id is not null;

create index if not exists payments_qbo_push_state_idx
  on public.payments (organization_id, qbo_push_state)
  where qbo_push_state in ('pending', 'pushing');

-- A new JobsFlow payment on an invoice that is in (or on its way to) QBO is
-- queued; an edit to a payment already queued or sent queues it again.
create or replace function public.payments_qbo_mark_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.source <> 'jobsflow' then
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

drop trigger if exists payments_qbo_mark_pending on public.payments;
create trigger payments_qbo_mark_pending
  before insert or update on public.payments
  for each row execute function public.payments_qbo_mark_pending();

-- When an invoice starts going to QBO (first push), payments already
-- recorded on it follow it.
create or replace function public.invoices_qbo_queue_payments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.qbo_push_state is null and new.qbo_push_state is not null then
    update public.payments
    set qbo_push_state = 'pending'
    where invoice_id = new.id
      and organization_id = new.organization_id
      and source = 'jobsflow'
      and qbo_push_state is null;
  end if;
  return null;
end;
$$;

revoke all on function public.invoices_qbo_queue_payments() from public, anon, authenticated;

drop trigger if exists invoices_qbo_queue_payments on public.invoices;
create trigger invoices_qbo_queue_payments
  after update of qbo_push_state on public.invoices
  for each row execute function public.invoices_qbo_queue_payments();

-- A JobsFlow payment deleted after it was queued or sent: its QBO copy is
-- deleted by the next push. Server-only (no policies).
create table if not exists public.quickbooks_payment_deletes (
  payment_id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  qbo_payment_id text,
  qbo_invoice_id text,
  invoice_id text not null,
  summary text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists quickbooks_payment_deletes_org_idx
  on public.quickbooks_payment_deletes (organization_id);

alter table public.quickbooks_payment_deletes enable row level security;

-- Unchanged from 20261216010000 except: a payment that was queued for or
-- sent to QBO leaves a delete for the push.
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

  if old_pay.qbo_push_state is not null or old_pay.qbo_payment_id is not null then
    insert into public.quickbooks_payment_deletes (
      payment_id, organization_id, qbo_payment_id, qbo_invoice_id, invoice_id, summary
    ) values (
      old_pay.id, old_pay.organization_id, old_pay.qbo_payment_id, inv.qbo_invoice_id,
      inv.id, public.payment_summary(old_pay)
    )
    on conflict (payment_id) do nothing;
  end if;

  inv := public.invoice_apply_payments(inv.id, 'Payment deleted · ' || public.payment_summary(old_pay));
  return jsonb_build_object('invoice', to_jsonb(inv), 'payment', to_jsonb(old_pay));
end;
$$;

revoke all on function public.delete_invoice_payment(text) from public, anon;
grant execute on function public.delete_invoice_payment(text) to authenticated;

-- Payment sync. Changes from 20261216010000:
--   * an entry may carry jobsflowPaymentId (from the QBO payment's private
--     note) and qboPaymentId. A QBO payment JobsFlow pushed is linked to its
--     JobsFlow row (if not linked yet) and never imported as a second row;
--     one whose JobsFlow payment was deleted is left to the pending delete.
--   * JobsFlow payments are JobsFlow's: the pull never edits or removes them.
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
    'linked', v_linked,
    'skipped', v_received - v_valid,
    'invoices', v_invoices
  );
end;
$$;

revoke all on function public.quickbooks_sync_payments(uuid, jsonb, boolean) from public, anon;
grant execute on function public.quickbooks_sync_payments(uuid, jsonb, boolean) to authenticated, service_role;
