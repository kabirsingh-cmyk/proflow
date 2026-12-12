-- Record payments received (check, ACH, cash, card) against an invoice.
--
-- Each payment is a row in public.payments. The invoice's amount_paid_cents
-- and status are worked out from those rows by the database, inside the same
-- transaction that adds, edits or deletes a payment:
--   * paid in full            -> status 'paid'
--   * part paid / unpaid      -> status stays draft/sent/overdue
--                                ('Partially paid' is shown by the app when
--                                 0 < amount_paid_cents < total)
-- Payments are written only through the three functions below (no direct
-- insert/update/delete policies), so the invoice can't drift from its rows.
-- Each write updates the invoice row, which bumps invoices.version: any open
-- browser copy of the invoice is then stale and its next save is refused.
-- Other screens learn about payment changes from that invoice update
-- (invoices is already on realtime) and reload the invoice's payments, so
-- payments itself is not published.
--
-- Rules (Kabir, 2026-12-12): no overpayment; payments can be edited and
-- deleted (logged on the invoice activity); invoices with payments can't be
-- voided or have their lines/tax changed; received date may be in the future.

alter table public.invoices
  add column if not exists amount_paid_cents bigint not null default 0;

create table if not exists public.payments (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id text not null references public.invoices (id),
  method text not null check (method in ('check', 'ach', 'cash', 'card')),
  amount_cents bigint not null check (amount_cents > 0),
  received_on date not null,
  reference text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payments_invoice_idx on public.payments (invoice_id);
create index if not exists payments_org_idx on public.payments (organization_id);

alter table public.payments enable row level security;

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

-- Invoice total, computed exactly like the app (invoiceTotalCents): each line
-- Math.round(quantity * unitCents), then tax Math.round(subtotal * bps / 10000).
-- float8 + floor(x + 0.5) mirrors JavaScript's number math and Math.round.
create or replace function public.invoice_total_cents(p_lines jsonb, p_tax_bps integer)
returns bigint
language sql
immutable
set search_path = public
as $$
  with sub as (
    select coalesce(sum(floor(
      coalesce(case when jsonb_typeof(l->'quantity') = 'number' then (l->>'quantity')::float8 end, 0)
      * coalesce(case when jsonb_typeof(l->'unitCents') = 'number' then (l->>'unitCents')::float8 end, 0)
      + 0.5
    )), 0)::float8 as s
    from jsonb_array_elements(
      case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
    ) l
  )
  select (s + floor(s * coalesce(p_tax_bps, 0)::float8 / 10000 + 0.5))::bigint from sub;
$$;

-- Guard: amount_paid_cents is only set from payments; an invoice with
-- payments keeps its lines/tax and can't be voided.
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
  if old.amount_paid_cents > 0 then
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

drop trigger if exists invoices_guard_payments on public.invoices;
create trigger invoices_guard_payments
  before update on public.invoices
  for each row execute function public.invoices_guard_payments();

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
      else p.method
    end
    || case when p.reference <> '' then ' ' || p.reference else '' end
    || ' · $' || to_char(p.amount_cents / 100.0, 'FM999,999,999,990.00')
    || ' · received ' || to_char(p.received_on, 'YYYY-MM-DD');
$$;

-- Recompute the invoice from its payments and log one activity line.
-- Caller must hold the invoice row lock.
create or replace function public.invoice_apply_payments(p_invoice_id text, p_label text)
returns public.invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
  v_paid bigint;
  v_total bigint;
  v_status text;
  v_paid_at timestamptz;
begin
  select * into inv from public.invoices where id = p_invoice_id;
  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = p_invoice_id;
  v_total := public.invoice_total_cents(inv.line_items, inv.tax_rate_bps);

  if v_paid > 0 and v_paid >= v_total then
    v_status := 'paid';
    v_paid_at := case when inv.status = 'paid' then coalesce(inv.paid_at, now()) else now() end;
  else
    v_status := case
      when inv.status = 'paid' then case when inv.sent_at is null then 'draft' else 'sent' end
      else inv.status
    end;
    v_paid_at := null;
  end if;

  perform set_config('app.invoice_payment_write', 'on', true);
  update public.invoices
  set
    amount_paid_cents = v_paid,
    status = v_status,
    paid_at = v_paid_at,
    activity = coalesce(activity, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'label', p_label
    )),
    updated_at = now()
  where id = p_invoice_id
  returning * into inv;
  perform set_config('app.invoice_payment_write', '', true);
  return inv;
end;
$$;

revoke all on function public.invoice_apply_payments(text, text) from public, anon, authenticated;

-- Lock an invoice the caller may take payments on; returns it.
create or replace function public.invoice_for_payment(p_invoice_id text)
returns public.invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice_id for update;
  if not found
    or inv.organization_id not in (select public.current_user_org_ids())
  then
    raise exception 'Invoice not found';
  end if;
  if not public.current_user_is_office_or_above(inv.organization_id) then
    raise exception 'Only office staff can record payments';
  end if;
  if inv.status = 'void' then
    raise exception 'Voided invoices can''t take payments';
  end if;
  if inv.id like 'qb-inv-%' then
    raise exception 'Record payments for QuickBooks-imported invoices in QuickBooks';
  end if;
  return inv;
end;
$$;

revoke all on function public.invoice_for_payment(text) from public, anon, authenticated;

create or replace function public.record_invoice_payment(
  p_invoice_id text,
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
  inv public.invoices;
  pay public.payments;
  v_paid bigint;
  v_total bigint;
begin
  inv := public.invoice_for_payment(p_invoice_id);
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
  end if;
  if inv.status = 'paid' then
    raise exception 'This invoice is already paid';
  end if;

  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = inv.id;
  v_total := public.invoice_total_cents(inv.line_items, inv.tax_rate_bps);
  if v_paid + p_amount_cents > v_total then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_total - v_paid, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  insert into public.payments (
    id, organization_id, invoice_id, method, amount_cents, received_on, reference
  ) values (
    'pay_' || replace(gen_random_uuid()::text, '-', ''),
    inv.organization_id, inv.id, p_method, p_amount_cents, p_received_on,
    trim(coalesce(p_reference, ''))
  )
  returning * into pay;

  inv := public.invoice_apply_payments(inv.id, 'Payment recorded · ' || public.payment_summary(pay));
  return jsonb_build_object('invoice', to_jsonb(inv), 'payment', to_jsonb(pay));
end;
$$;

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
  delete from public.payments where id = p_payment_id returning * into old_pay;
  if not found then
    raise exception 'Payment not found';
  end if;

  inv := public.invoice_apply_payments(inv.id, 'Payment deleted · ' || public.payment_summary(old_pay));
  return jsonb_build_object('invoice', to_jsonb(inv), 'payment', to_jsonb(old_pay));
end;
$$;

revoke all on function public.record_invoice_payment(text, text, bigint, date, text) from public, anon;
revoke all on function public.update_invoice_payment(text, text, bigint, date, text) from public, anon;
revoke all on function public.delete_invoice_payment(text) from public, anon;
grant execute on function public.record_invoice_payment(text, text, bigint, date, text) to authenticated;
grant execute on function public.update_invoice_payment(text, text, bigint, date, text) to authenticated;
grant execute on function public.delete_invoice_payment(text) to authenticated;
