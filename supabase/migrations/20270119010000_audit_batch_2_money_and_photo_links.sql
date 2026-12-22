-- Audit batch 2. Put this file in the pull request only.
-- Do not apply it to hosted Supabase unless asked.
--
-- 1. Payment caps subtract issued credits when QuickBooks is not connected.
-- 2. Stripe refunds and disputes update the recorded card payment.
-- 5. Customer photo links expire 30 days after the ask.

-- Credits -------------------------------------------------------------------

create or replace function public.invoice_jobsflow_credit_cents(p_invoice_id text)
returns bigint
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org
  from public.invoices
  where id = p_invoice_id;
  if v_org is null then
    return 0;
  end if;
  -- QuickBooks applies the credit and the payment pull records it.
  if exists (
    select 1 from public.quickbooks_connections c
    where c.organization_id = v_org
  ) then
    return 0;
  end if;
  return coalesce((
    select sum(public.credit_memo_total_cents(m.line_items, m.tax_rate_bps))
    from public.credit_memos m
    where m.invoice_id = p_invoice_id
      and m.status = 'issued'
  ), 0);
end;
$$;

revoke all on function public.invoice_jobsflow_credit_cents(text)
  from public, anon, authenticated;

create or replace function public.invoice_collectible_cents(p_invoice public.invoices)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select greatest(
    public.invoice_total_cents(p_invoice.line_items, p_invoice.tax_rate_bps)
      - public.invoice_jobsflow_credit_cents(p_invoice.id),
    0
  );
$$;

revoke all on function public.invoice_collectible_cents(public.invoices)
  from public, anon, authenticated;

create or replace function public.invoice_apply_payments(p_invoice_id text, p_label text)
returns public.invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
  v_paid bigint;
  v_due bigint;
  v_status text;
  v_paid_at timestamptz;
begin
  select * into inv from public.invoices where id = p_invoice_id;
  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = p_invoice_id;
  v_due := public.invoice_collectible_cents(inv);

  if inv.status = 'void' then
    -- A void invoice stays void even if a payment row is recomputed.
    v_status := 'void';
    v_paid_at := null;
  elsif v_paid > 0 and v_paid >= v_due then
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
    updated_at = now()
  where id = p_invoice_id
  returning * into inv;
  perform set_config('app.invoice_payment_write', '', true);

  insert into public.invoice_staff (invoice_id, organization_id, activity)
  values (
    inv.id,
    inv.organization_id,
    jsonb_build_array(jsonb_build_object(
      'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'label', p_label
    ))
  )
  on conflict (invoice_id) do update
  set
    activity = coalesce(public.invoice_staff.activity, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'label', p_label
    )),
    updated_at = now();

  return inv;
end;
$$;

revoke all on function public.invoice_apply_payments(text, text) from public, anon, authenticated;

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
  v_due bigint;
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
  v_due := public.invoice_collectible_cents(inv);
  if v_paid + p_amount_cents > v_due then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_due - v_paid, 0) / 100.0, 'FM999,999,999,990.00');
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
  return jsonb_build_object('invoice', public.invoice_json_with_staff(inv), 'payment', to_jsonb(pay));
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
  v_due bigint;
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
  v_due := public.invoice_collectible_cents(inv);
  if v_others + p_amount_cents > v_due then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_due - v_others, 0) / 100.0, 'FM999,999,999,990.00');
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
  return jsonb_build_object('invoice', public.invoice_json_with_staff(inv), 'payment', to_jsonb(pay));
end;
$$;

-- Stripe refunds and disputes ----------------------------------------------

alter table public.payments
  add column if not exists stripe_original_cents bigint;

alter table public.payments
  drop constraint if exists payments_stripe_original_cents_check;
alter table public.payments
  add constraint payments_stripe_original_cents_check
  check (stripe_original_cents is null or stripe_original_cents > 0);

create table if not exists public.stripe_invoice_charges (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  session_id text not null,
  invoice_id text not null references public.invoices (id),
  original_cents bigint not null check (original_cents > 0),
  last_collected_cents bigint not null check (last_collected_cents >= 0),
  received_on date not null,
  primary key (organization_id, session_id)
);

alter table public.stripe_invoice_charges
  add column if not exists last_collected_cents bigint;

alter table public.stripe_invoice_charges enable row level security;
revoke all on public.stripe_invoice_charges from public, anon, authenticated;
grant select, insert, update, delete on public.stripe_invoice_charges to service_role;

insert into public.stripe_invoice_charges (
  organization_id, session_id, invoice_id, original_cents, last_collected_cents, received_on
)
select
  p.organization_id,
  substr(p.reference, 8),
  p.invoice_id,
  coalesce(p.stripe_original_cents, p.amount_cents),
  p.amount_cents,
  p.received_on
from public.payments p
where p.reference like 'stripe:%'
  and length(p.reference) > 7
on conflict (organization_id, session_id) do nothing;

-- Amount currently recorded. A refunded payment that is already gone counts as 0.
update public.stripe_invoice_charges c
set last_collected_cents = coalesce(
  (
    select p.amount_cents
    from public.payments p
    where p.organization_id = c.organization_id
      and p.reference = 'stripe:' || c.session_id
    limit 1
  ),
  0
)
where c.last_collected_cents is null;

alter table public.stripe_invoice_charges
  alter column last_collected_cents set not null;

alter table public.stripe_invoice_charges
  drop constraint if exists stripe_invoice_charges_last_collected_cents_check;
alter table public.stripe_invoice_charges
  add constraint stripe_invoice_charges_last_collected_cents_check
  check (last_collected_cents >= 0);

update public.payments
set stripe_original_cents = amount_cents
where reference like 'stripe:%'
  and stripe_original_cents is null;

create or replace function public.record_stripe_invoice_payment(
  p_org uuid,
  p_invoice_id text,
  p_amount_cents bigint,
  p_received_on date,
  p_stripe_session_id text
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
  v_due bigint;
  v_ref text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the Stripe webhook can record card payments';
  end if;
  if p_org is null or p_invoice_id is null or p_stripe_session_id is null
    or trim(p_stripe_session_id) = '' then
    raise exception 'Missing Stripe payment fields';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
  end if;

  v_ref := 'stripe:' || trim(p_stripe_session_id);

  select * into pay
  from public.payments
  where organization_id = p_org and reference = v_ref
  limit 1;
  if found then
    select * into inv from public.invoices where id = pay.invoice_id;
    return jsonb_build_object(
      'invoice', to_jsonb(inv),
      'payment', to_jsonb(pay),
      'duplicate', true
    );
  end if;

  select * into inv
  from public.invoices
  where id = p_invoice_id and organization_id = p_org
  for update;
  if not found then
    raise exception 'Invoice not found';
  end if;
  if inv.status = 'void' then
    raise exception 'Voided invoices can''t take payments';
  end if;
  if inv.id like 'qb-inv-%' then
    raise exception 'Record payments for QuickBooks-imported invoices in QuickBooks';
  end if;
  if inv.status = 'paid' then
    raise exception 'This invoice is already paid';
  end if;

  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = inv.id;
  v_due := public.invoice_collectible_cents(inv);
  if v_paid + p_amount_cents > v_due then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_due - v_paid, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  insert into public.payments (
    id, organization_id, invoice_id, method, amount_cents, received_on, reference,
    stripe_original_cents
  ) values (
    'pay_' || replace(gen_random_uuid()::text, '-', ''),
    inv.organization_id, inv.id, 'card', p_amount_cents, p_received_on, v_ref,
    p_amount_cents
  )
  returning * into pay;

  insert into public.stripe_invoice_charges (
    organization_id, session_id, invoice_id, original_cents, last_collected_cents, received_on
  ) values (
    inv.organization_id, trim(p_stripe_session_id), inv.id, p_amount_cents, p_amount_cents, p_received_on
  )
  on conflict (organization_id, session_id) do nothing;

  inv := public.invoice_apply_payments(
    inv.id,
    'Card payment · Stripe · $' || to_char(p_amount_cents / 100.0, 'FM999,999,999,990.00')
  );
  return jsonb_build_object(
    'invoice', to_jsonb(inv),
    'payment', to_jsonb(pay),
    'duplicate', false
  );
exception
  when unique_violation then
    select * into pay
    from public.payments
    where organization_id = p_org and reference = v_ref
    limit 1;
    select * into inv from public.invoices where id = pay.invoice_id;
    return jsonb_build_object(
      'invoice', to_jsonb(inv),
      'payment', to_jsonb(pay),
      'duplicate', true
    );
end;
$$;

revoke all on function public.record_stripe_invoice_payment(uuid, text, bigint, date, text)
  from public, anon, authenticated;
grant execute on function public.record_stripe_invoice_payment(uuid, text, bigint, date, text)
  to service_role;

-- Sets the Jobsflow card payment to the cents Stripe still holds.
-- collected 0 removes the payment. A later reinstatement can put it back.
create or replace function public.sync_stripe_invoice_payment(
  p_org uuid,
  p_stripe_session_id text,
  p_collected_cents bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_charge public.stripe_invoice_charges;
  inv public.invoices;
  pay public.payments;
  v_keep bigint;
  v_prev bigint;
  v_ref text;
  v_label text;
  v_pay_found boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the Stripe webhook can update card payments';
  end if;
  if p_org is null or p_stripe_session_id is null or trim(p_stripe_session_id) = '' then
    raise exception 'Missing Stripe payment fields';
  end if;
  if p_collected_cents is null or p_collected_cents < 0 then
    raise exception 'Collected amount cannot be negative';
  end if;

  v_ref := 'stripe:' || trim(p_stripe_session_id);

  select * into v_charge
  from public.stripe_invoice_charges
  where organization_id = p_org and session_id = trim(p_stripe_session_id);
  if not found then
    select * into pay
    from public.payments
    where organization_id = p_org and reference = v_ref
    limit 1;
    if not found then
      return jsonb_build_object('updated', false, 'reason', 'unknown_charge');
    end if;
    insert into public.stripe_invoice_charges (
      organization_id, session_id, invoice_id, original_cents, last_collected_cents, received_on
    ) values (
      p_org, trim(p_stripe_session_id), pay.invoice_id,
      coalesce(pay.stripe_original_cents, pay.amount_cents), pay.amount_cents, pay.received_on
    )
    on conflict (organization_id, session_id) do nothing;
    select * into v_charge
    from public.stripe_invoice_charges
    where organization_id = p_org and session_id = trim(p_stripe_session_id);
  end if;

  select * into inv
  from public.invoices
  where id = v_charge.invoice_id and organization_id = p_org
  for update;
  if not found then
    return jsonb_build_object('updated', false, 'reason', 'invoice_missing');
  end if;

  v_keep := least(v_charge.original_cents, p_collected_cents);
  v_prev := coalesce(v_charge.last_collected_cents, v_charge.original_cents);

  update public.stripe_invoice_charges
  set last_collected_cents = v_keep
  where organization_id = p_org and session_id = trim(p_stripe_session_id);

  select * into pay
  from public.payments
  where organization_id = p_org and reference = v_ref
  for update;
  v_pay_found := found;

  -- Void invoices never take a restored card payment, and never become paid.
  if inv.status = 'void' then
    if v_pay_found and v_keep <= 0 then
      if pay.qbo_push_state is not null or pay.qbo_payment_id is not null then
        insert into public.quickbooks_payment_deletes (
          payment_id, organization_id, qbo_payment_id, qbo_invoice_id, invoice_id, summary
        ) values (
          pay.id, pay.organization_id, pay.qbo_payment_id, inv.qbo_invoice_id,
          inv.id, public.payment_summary(pay)
        )
        on conflict (payment_id) do nothing;
      end if;
      delete from public.payments where id = pay.id;
    end if;
    if v_keep is distinct from v_prev then
      if v_keep > v_prev then
        v_label := 'Stripe returned $' ||
          to_char((v_keep - v_prev) / 100.0, 'FM999,999,999,990.00') ||
          ' to the shop on a void invoice';
      else
        v_label := 'Stripe took back $' ||
          to_char((v_prev - v_keep) / 100.0, 'FM999,999,999,990.00') ||
          ' on a void invoice';
      end if;
      insert into public.invoice_staff (invoice_id, organization_id, activity)
      values (
        inv.id,
        inv.organization_id,
        jsonb_build_array(jsonb_build_object(
          'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
          'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'label', v_label
        ))
      )
      on conflict (invoice_id) do update
      set
        activity = coalesce(public.invoice_staff.activity, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
          'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'label', v_label
        )),
        updated_at = now();
    end if;
    return jsonb_build_object(
      'updated', true,
      'kept_cents', 0,
      'reason', 'void',
      'invoice', to_jsonb(inv)
    );
  end if;

  if v_keep <= 0 then
    if v_pay_found then
      -- Same QuickBooks delete queue as delete_invoice_payment. Without it,
      -- the next QuickBooks pull puts the payment back.
      if pay.qbo_push_state is not null or pay.qbo_payment_id is not null then
        insert into public.quickbooks_payment_deletes (
          payment_id, organization_id, qbo_payment_id, qbo_invoice_id, invoice_id, summary
        ) values (
          pay.id, pay.organization_id, pay.qbo_payment_id, inv.qbo_invoice_id,
          inv.id, public.payment_summary(pay)
        )
        on conflict (payment_id) do nothing;
      end if;
      delete from public.payments where id = pay.id;
      inv := public.invoice_apply_payments(
        inv.id,
        'Card payment reversed · Stripe · $' ||
          to_char(pay.amount_cents / 100.0, 'FM999,999,999,990.00')
      );
      return jsonb_build_object('updated', true, 'kept_cents', 0, 'invoice', to_jsonb(inv));
    end if;
    return jsonb_build_object('updated', false, 'kept_cents', 0);
  end if;

  if v_pay_found then
    if pay.amount_cents = v_keep then
      return jsonb_build_object('updated', false, 'kept_cents', v_keep, 'duplicate', true);
    end if;
    update public.payments
    set
      amount_cents = v_keep,
      stripe_original_cents = coalesce(stripe_original_cents, v_charge.original_cents),
      updated_at = now()
    where id = pay.id
    returning * into pay;
    v_label := 'Card payment updated · Stripe · $' ||
      to_char(v_keep / 100.0, 'FM999,999,999,990.00');
  else
    -- New row, so QuickBooks gets a new payment after the old copy is deleted.
    insert into public.payments (
      id, organization_id, invoice_id, method, amount_cents, received_on, reference,
      stripe_original_cents
    ) values (
      'pay_' || replace(gen_random_uuid()::text, '-', ''),
      p_org, inv.id, 'card', v_keep, v_charge.received_on, v_ref,
      v_charge.original_cents
    )
    returning * into pay;
    v_label := 'Card payment restored · Stripe · $' ||
      to_char(v_keep / 100.0, 'FM999,999,999,990.00');
  end if;

  inv := public.invoice_apply_payments(inv.id, v_label);
  return jsonb_build_object(
    'updated', true,
    'kept_cents', v_keep,
    'invoice', to_jsonb(inv),
    'payment', to_jsonb(pay)
  );
end;
$$;

revoke all on function public.sync_stripe_invoice_payment(uuid, text, bigint)
  from public, anon, authenticated;
grant execute on function public.sync_stripe_invoice_payment(uuid, text, bigint)
  to service_role;

-- Photo links ---------------------------------------------------------------
-- 30 days from photo_link_created_at. Re-asking sets that timestamp again.
-- A missing created_at stays open so an older row is not locked out.

create or replace function public.assessment_photo_link_is_open(
  p_status text,
  p_created_at timestamptz
)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_status = 'waiting_on_customer'
    and (
      p_created_at is null
      or p_created_at > now() - interval '30 days'
    );
$$;

revoke all on function public.assessment_photo_link_is_open(text, timestamptz)
  from public, anon, authenticated;

create or replace function public.get_assessment_photo_link(
  p_id text,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.assessments%rowtype;
  v_org_name text;
  v_settings jsonb;
  v_business text;
  v_site public.sites%rowtype;
  v_address text;
begin
  if p_id is null or btrim(p_id) = '' or p_token is null or btrim(p_token) = '' then
    return null;
  end if;

  select * into v_row
  from public.assessments
  where id = p_id
    and photo_link_token = p_token
    and public.assessment_photo_link_is_open(status, photo_link_created_at);

  if not found then
    return null;
  end if;

  select o.name, o.settings
    into v_org_name, v_settings
  from public.organizations o
  where o.id = v_row.organization_id;

  v_business := nullif(btrim(coalesce(v_settings->>'businessName', '')), '');
  if v_business is null then
    v_business := nullif(btrim(coalesce(v_org_name, '')), '');
  end if;

  if v_row.site_id is not null and v_row.site_id <> '' then
    select * into v_site
    from public.sites
    where id = v_row.site_id
      and organization_id = v_row.organization_id;
  end if;

  v_address := nullif(btrim(concat_ws(
    ', ',
    nullif(btrim(coalesce(v_site.line1, '')), ''),
    nullif(btrim(coalesce(v_site.line2, '')), ''),
    nullif(btrim(coalesce(v_site.city, '')), ''),
    nullif(btrim(coalesce(v_site.state, '')), ''),
    nullif(btrim(coalesce(v_site.zip, '')), '')
  )), '');

  return jsonb_build_object(
    'businessName', coalesce(v_business, 'Your contractor'),
    'photoQuestion', coalesce(nullif(btrim(v_row.photo_question), ''), 'Please send a few photos of the property.'),
    'siteAddress', v_address,
    'askedAt', v_row.photo_link_created_at,
    'photos', coalesce(v_row.customer_photos, '[]'::jsonb),
    'reply', coalesce(v_row.customer_reply, '')
  );
end;
$$;

revoke all on function public.get_assessment_photo_link(text, text) from public;
grant execute on function public.get_assessment_photo_link(text, text) to anon, authenticated;

create or replace function public.append_assessment_photo_link(
  p_id text,
  p_token text,
  p_items jsonb,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.assessments%rowtype;
  v_items jsonb;
  v_existing jsonb;
  v_note text;
  v_entry text;
  v_reply text;
  v_item jsonb;
  v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the service role can append a photo-link reply'
      using errcode = '42501';
  end if;

  if p_id is null or btrim(p_id) = '' or p_token is null or btrim(p_token) = '' then
    return jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;

  v_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(v_items) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  v_note := btrim(coalesce(p_note, ''));
  if char_length(v_note) > 2000 then
    return jsonb_build_object('ok', false, 'reason', 'note_too_long');
  end if;

  if jsonb_array_length(v_items) = 0 and v_note = '' then
    return jsonb_build_object('ok', false, 'reason', 'empty');
  end if;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    if jsonb_typeof(v_item) <> 'object'
      or nullif(btrim(coalesce(v_item->>'id', '')), '') is null
      or nullif(btrim(coalesce(v_item->>'path', '')), '') is null
    then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
  end loop;

  select * into v_row
  from public.assessments
  where id = p_id
  for update;

  if not found
    or v_row.photo_link_token is distinct from p_token
    or not public.assessment_photo_link_is_open(v_row.status, v_row.photo_link_created_at)
  then
    return jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;

  if jsonb_typeof(coalesce(v_row.customer_photos, '[]'::jsonb)) = 'array' then
    v_existing := coalesce(v_row.customer_photos, '[]'::jsonb);
  else
    v_existing := '[]'::jsonb;
  end if;

  v_count := jsonb_array_length(v_existing) + jsonb_array_length(v_items);
  if v_count > 40 then
    return jsonb_build_object('ok', false, 'reason', 'cap');
  end if;

  v_reply := coalesce(v_row.customer_reply, '');
  if v_note <> '' then
    v_entry := to_char(timezone('utc', now()), 'YYYY-MM-DD') || E'\n' || v_note;
    if btrim(v_reply) = '' then
      v_reply := v_entry;
    else
      v_reply := v_reply || E'\n\n' || v_entry;
    end if;
  end if;

  update public.assessments
  set
    customer_photos = v_existing || v_items,
    customer_reply = v_reply,
    updated_at = now()
  where id = v_row.id
  returning customer_photos, customer_reply
  into v_existing, v_reply;

  return jsonb_build_object(
    'ok', true,
    'photos', v_existing,
    'reply', v_reply
  );
end;
$$;

revoke all on function public.append_assessment_photo_link(text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.append_assessment_photo_link(text, text, jsonb, text)
  to service_role;
