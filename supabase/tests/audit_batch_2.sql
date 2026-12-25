-- Local check for 20270119010000_audit_batch_2_money_and_photo_links.sql.
-- Do not run against hosted Supabase. The script rolls back.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/audit_batch_2.sql
--
-- Expect: NOTICE PASS audit batch 2 void Stripe activity

-- Photo-link expiry helper.
select public.assessment_photo_link_is_open(
  'waiting_on_customer',
  now() - interval '29 days'
) as open_within_30_days;

select public.assessment_photo_link_is_open(
  'waiting_on_customer',
  now() - interval '30 days'
) as closed_at_30_days;

select public.assessment_photo_link_is_open(
  'waiting_on_customer',
  null
) as closed_when_created_at_missing;

begin;

select set_config('request.jwt.claim.role', 'service_role', true);
select set_config(
  'request.jwt.claims',
  json_build_object('role', 'service_role')::text,
  true
);

do $$
declare
  v_org uuid := gen_random_uuid();
  v_customer text := 'cus-audit-batch-2';
  v_invoice text := 'inv-audit-batch-2';
  v_session text := 'cs_audit_batch_2';
  v_amount bigint := 5000;
  v_result jsonb;
  v_status text;
  v_paid bigint;
  v_collected bigint;
  v_payments integer;
  v_labels text[];
  v_returned integer;
  v_took integer;
begin
  insert into public.organizations (id, name, slug, settings)
  values (
    v_org,
    'Audit batch 2',
    'audit-batch-2-' || substr(v_org::text, 1, 8),
    '{}'::jsonb
  );

  insert into public.customers (id, organization_id, company_name)
  values (v_customer, v_org, 'Audit Co');

  insert into public.invoices (
    id, organization_id, number, customer_id, status, issue_date, due_date,
    line_items, tax_rate_bps
  ) values (
    v_invoice, v_org, 901, v_customer, 'sent', current_date, current_date + 14,
    '[{"id":"l1","description":"Service","quantity":1,"unitCents":5000}]'::jsonb,
    0
  );

  -- pay
  v_result := public.record_stripe_invoice_payment(
    v_org, v_invoice, v_amount, current_date, v_session
  );
  select status, amount_paid_cents into v_status, v_paid
  from public.invoices where id = v_invoice;
  if v_status <> 'paid' or v_paid <> v_amount then
    raise exception 'pay left invoice % / %', v_status, v_paid;
  end if;
  select last_collected_cents into v_collected
  from public.stripe_invoice_charges
  where organization_id = v_org and session_id = v_session;
  if v_collected <> v_amount then
    raise exception 'pay stored last collected %, expected %', v_collected, v_amount;
  end if;

  -- dispute: Stripe holds the funds, so the payment is removed and the invoice can be voided
  v_result := public.sync_stripe_invoice_payment(v_org, v_session, 0);
  select count(*) into v_payments
  from public.payments
  where organization_id = v_org and reference = 'stripe:' || v_session;
  if v_payments <> 0 then
    raise exception 'dispute left % payment rows', v_payments;
  end if;
  select last_collected_cents into v_collected
  from public.stripe_invoice_charges
  where organization_id = v_org and session_id = v_session;
  if v_collected <> 0 then
    raise exception 'dispute stored last collected %, expected 0', v_collected;
  end if;

  -- void
  update public.invoices set status = 'void' where id = v_invoice;
  select status into v_status from public.invoices where id = v_invoice;
  if v_status <> 'void' then
    raise exception 'void left status %', v_status;
  end if;

  select coalesce(array_agg(item->>'label' order by item->>'at'), '{}')
  into v_labels
  from public.invoice_staff s,
    jsonb_array_elements(coalesce(s.activity, '[]'::jsonb)) item
  where s.invoice_id = v_invoice;

  -- repeat event: collected amount did not change
  v_result := public.sync_stripe_invoice_payment(v_org, v_session, 0);
  select status into v_status from public.invoices where id = v_invoice;
  if v_status <> 'void' then
    raise exception 'repeat dispute changed void invoice to %', v_status;
  end if;
  select count(*) into v_payments
  from public.payments
  where organization_id = v_org and invoice_id = v_invoice;
  if v_payments <> 0 then
    raise exception 'repeat dispute inserted a payment';
  end if;
  select coalesce(array_agg(item->>'label' order by item->>'at'), '{}')
  into v_labels
  from public.invoice_staff s,
    jsonb_array_elements(coalesce(s.activity, '[]'::jsonb)) item
  where s.invoice_id = v_invoice
    and (
      item->>'label' like 'Stripe returned $%'
      or item->>'label' like 'Stripe took back $%'
    );
  if coalesce(array_length(v_labels, 1), 0) <> 0 then
    raise exception 'repeat dispute added a void activity line: %', v_labels;
  end if;

  -- win: funds return to the shop, invoice stays void, no payment is restored
  v_result := public.sync_stripe_invoice_payment(v_org, v_session, v_amount);
  select status into v_status from public.invoices where id = v_invoice;
  if v_status <> 'void' then
    raise exception 'win changed void invoice to %', v_status;
  end if;
  select count(*) into v_payments
  from public.payments
  where organization_id = v_org and invoice_id = v_invoice;
  if v_payments <> 0 then
    raise exception 'win restored a payment on a void invoice';
  end if;
  select last_collected_cents into v_collected
  from public.stripe_invoice_charges
  where organization_id = v_org and session_id = v_session;
  if v_collected <> v_amount then
    raise exception 'win stored last collected %, expected %', v_collected, v_amount;
  end if;
  select count(*) into v_returned
  from public.invoice_staff s,
    jsonb_array_elements(coalesce(s.activity, '[]'::jsonb)) item
  where s.invoice_id = v_invoice
    and item->>'label' = 'Stripe returned $50.00 to the shop on a void invoice';
  if v_returned <> 1 then
    raise exception 'win activity count %, expected 1', v_returned;
  end if;

  -- repeat event: same collected amount adds nothing
  v_result := public.sync_stripe_invoice_payment(v_org, v_session, v_amount);
  select count(*) into v_returned
  from public.invoice_staff s,
    jsonb_array_elements(coalesce(s.activity, '[]'::jsonb)) item
  where s.invoice_id = v_invoice
    and item->>'label' = 'Stripe returned $50.00 to the shop on a void invoice';
  if v_returned <> 1 then
    raise exception 'repeat win activity count %, expected 1', v_returned;
  end if;
  select status into v_status from public.invoices where id = v_invoice;
  if v_status <> 'void' then
    raise exception 'repeat win changed void invoice to %', v_status;
  end if;

  -- A later dispute while the invoice is still void records the amount taken back.
  v_result := public.sync_stripe_invoice_payment(v_org, v_session, 0);
  select count(*) into v_took
  from public.invoice_staff s,
    jsonb_array_elements(coalesce(s.activity, '[]'::jsonb)) item
  where s.invoice_id = v_invoice
    and item->>'label' = 'Stripe took back $50.00 on a void invoice';
  if v_took <> 1 then
    raise exception 'void dispute activity count %, expected 1', v_took;
  end if;
  v_result := public.sync_stripe_invoice_payment(v_org, v_session, 0);
  select count(*) into v_took
  from public.invoice_staff s,
    jsonb_array_elements(coalesce(s.activity, '[]'::jsonb)) item
  where s.invoice_id = v_invoice
    and item->>'label' = 'Stripe took back $50.00 on a void invoice';
  if v_took <> 1 then
    raise exception 'repeat void dispute activity count %, expected 1', v_took;
  end if;

  raise notice 'PASS audit batch 2 void Stripe activity';
end;
$$;

rollback;
