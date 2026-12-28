-- QuickBooks sync: shared imported numbers, JobsFlow payments that follow
-- QuickBooks, and the old three-argument call.
-- Run after 20270202010000_quickbooks_sync_fixes.sql. The whole script rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/quickbooks_sync_fixes.sql

begin;

grant select on public.support_sessions to authenticated;

create function pg_temp.check(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end $$;

create temp table ids as
select gen_random_uuid() as org,
       gen_random_uuid() as office;
grant select on ids to authenticated, service_role;
do $$ begin
  execute format(
    'grant usage on schema %s to authenticated, service_role',
    pg_my_temp_schema()::regnamespace
  );
  execute format(
    'grant execute on function %s.check(text, boolean) to authenticated, service_role',
    pg_my_temp_schema()::regnamespace
  );
  execute format(
    'grant execute on function %s.act_as(uuid) to authenticated, service_role',
    pg_my_temp_schema()::regnamespace
  );
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select office, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'qb-sync-office@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids;

insert into public.organizations (id, name, slug, settings)
select org, 'QuickBooks Sync Shop', 'qb-sync-shop', '{"nextInvoiceNumber": 1}'::jsonb from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids;

-- 1. Two imported invoices can share a number with each other and with a
-- JobsFlow invoice. Two JobsFlow invoices still cannot.
insert into public.invoices (
  id, organization_id, number, customer_id, status, issue_date, due_date,
  line_items, tax_rate_bps
)
select 'inv-jobs-42', org, 42, 'cus-1', 'sent', current_date, current_date + 7,
  '[{"description":"Work","quantity":1,"unitCents":10000}]'::jsonb, 0
from ids;

insert into public.invoices (
  id, organization_id, number, customer_id, status, issue_date, due_date,
  line_items, tax_rate_bps
)
select 'qb-inv-aaa', org, 42, 'cus-1', 'sent', current_date, current_date + 7,
  '[{"description":"Imported A","quantity":1,"unitCents":10000}]'::jsonb, 0
from ids;

insert into public.invoices (
  id, organization_id, number, customer_id, status, issue_date, due_date,
  line_items, tax_rate_bps
)
select 'qb-inv-bbb', org, 42, 'cus-1', 'sent', current_date, current_date + 7,
  '[{"description":"Imported B","quantity":1,"unitCents":10000}]'::jsonb, 0
from ids;

select pg_temp.check(
  'imported invoices can share a number with each other and with a JobsFlow invoice',
  (select count(*) = 3 from public.invoices
    where organization_id = (select org from ids) and number = 42)
);

do $$
begin
  begin
    insert into public.invoices (
      id, organization_id, number, customer_id, status, issue_date, due_date,
      line_items, tax_rate_bps
    )
    select 'inv-jobs-42-b', org, 42, 'cus-1', 'draft', current_date, current_date + 7,
      '[{"description":"Work","quantity":1,"unitCents":10000}]'::jsonb, 0
    from ids;
    raise exception 'FAIL two JobsFlow invoices shared a number';
  exception when unique_violation then
    raise notice 'PASS two JobsFlow invoices still cannot share a number';
  end;
end $$;

-- 2. create_invoice still gives the next free number after that.
select pg_temp.act_as((select office from ids));
set local role authenticated;

select pg_temp.check(
  'create_invoice gives the next free number after the shared numbers',
  (
    select (public.create_invoice(jsonb_build_object(
      'id', 'inv-created',
      'organization_id', (select org from ids),
      'customer_id', 'cus-1',
      'issue_date', current_date::text,
      'due_date', (current_date + 7)::text,
      'line_items', '[{"description":"Next","quantity":1,"unitCents":5000}]'::jsonb,
      'tax_rate_bps', 0
    ))->'invoice'->>'number')::integer = 43
  )
);

reset role;

-- Shared JobsFlow invoice used by the payment cases.
update public.invoices
set qbo_invoice_id = '900',
    qbo_push_state = 'synced',
    status = 'sent',
    sent_at = now()
where id = 'inv-jobs-42';

insert into public.invoices (
  id, organization_id, number, customer_id, status, issue_date, due_date,
  line_items, tax_rate_bps, qbo_invoice_id, qbo_push_state, sent_at
)
select 'inv-other', org, 50, 'cus-1', 'sent', current_date, current_date + 7,
  '[{"description":"Other","quantity":1,"unitCents":10000}]'::jsonb, 0,
  '901', 'synced', now()
from ids;

-- Seed synced JobsFlow payments. The insert trigger may queue them; the
-- later update of qbo_push_state leaves the rest of the row alone.
insert into public.payments (
  id, organization_id, invoice_id, method, amount_cents, received_on, reference, source
)
select 'pay_changed', org, 'inv-jobs-42', 'check', 4000, current_date, '1001', 'jobsflow'
from ids
union all
select 'pay_missing', org, 'inv-jobs-42', 'cash', 2500, current_date, 'keep', 'jobsflow'
from ids
union all
select 'pay_pending', org, 'inv-jobs-42', 'ach', 2000, current_date, 'pending', 'jobsflow'
from ids
union all
select 'pay_after', org, 'inv-jobs-42', 'card', 1500, current_date, 'after', 'jobsflow'
from ids
union all
select 'pay_other_inv', org, 'inv-other', 'check', 3000, current_date, 'other', 'jobsflow'
from ids
union all
select 'pay_stripe', org, 'inv-jobs-42', 'card', 2500, current_date, 'stripe:pi_test', 'jobsflow'
from ids
union all
select 'pay_old_call', org, 'inv-jobs-42', 'check', 800, current_date, 'old', 'jobsflow'
from ids;

update public.payments set
  qbo_push_state = 'synced',
  qbo_pushed_at = now() - interval '1 hour',
  external_id = 'qb-pay-1-900'
where id = 'pay_changed';

update public.payments set
  qbo_push_state = 'synced',
  qbo_pushed_at = now() - interval '1 hour',
  external_id = 'qb-pay-2-900',
  amount_cents = 2500
where id = 'pay_missing';

update public.payments set
  qbo_push_state = 'pending',
  qbo_pushed_at = now() - interval '1 hour',
  external_id = 'qb-pay-3-900'
where id = 'pay_pending';

update public.payments set
  qbo_push_state = 'synced',
  qbo_pushed_at = now() + interval '1 hour',
  external_id = 'qb-pay-4-900'
where id = 'pay_after';

update public.payments set
  qbo_push_state = 'synced',
  qbo_pushed_at = now() - interval '1 hour',
  external_id = 'qb-pay-5-901'
where id = 'pay_other_inv';

update public.payments set
  qbo_push_state = 'synced',
  qbo_pushed_at = now() - interval '1 hour',
  external_id = 'qb-pay-6-900'
where id = 'pay_stripe';

update public.payments set
  qbo_push_state = 'synced',
  qbo_pushed_at = now() - interval '1 hour',
  external_id = 'qb-pay-7-900'
where id = 'pay_old_call';

-- Bring amount_paid in line with the seeded rows.
select public.invoice_apply_payments('inv-jobs-42', 'Seed payments');
select public.invoice_apply_payments('inv-other', 'Seed payments');

select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;

-- 3. A synced JobsFlow payment changed in QuickBooks follows QuickBooks.
select public.quickbooks_sync_payments(
  (select org from ids),
  jsonb_build_array(
    jsonb_build_object(
      'externalId', 'qb-pay-1-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 5500,
      'receivedOn', current_date::text,
      'reference', '1001'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-2-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'cash',
      'amountCents', 2500,
      'receivedOn', current_date::text,
      'reference', 'keep'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-3-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'ach',
      'amountCents', 2000,
      'receivedOn', current_date::text,
      'reference', 'pending'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-4-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 1500,
      'receivedOn', current_date::text,
      'reference', 'after'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-6-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 2500,
      'receivedOn', current_date::text,
      'reference', 'stripe:pi_test'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-7-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 800,
      'receivedOn', current_date::text,
      'reference', 'old'
    )
  ),
  false,
  now(),
  array['inv-jobs-42']
);

reset role;

select pg_temp.check(
  'a changed synced JobsFlow payment follows QuickBooks and stays synced',
  (select amount_cents = 5500 and qbo_push_state = 'synced' from public.payments where id = 'pay_changed')
  and (select amount_paid_cents = 5500 + 2500 + 2000 + 1500 + 2500 + 800 from public.invoices where id = 'inv-jobs-42')
  and (select status = 'paid' from public.invoices where id = 'inv-jobs-42')
);

-- 5. Pending, pushed-after-pull, other invoice, and Stripe stay as they are.
--    (checked after the change above, before the missing-from-list cases)
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;

select public.quickbooks_sync_payments(
  (select org from ids),
  jsonb_build_array(
    jsonb_build_object(
      'externalId', 'qb-pay-1-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 5500,
      'receivedOn', current_date::text,
      'reference', '1001'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-2-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'cash',
      'amountCents', 2500,
      'receivedOn', current_date::text,
      'reference', 'keep'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-3-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'ach',
      'amountCents', 9999,
      'receivedOn', current_date::text,
      'reference', 'pending'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-4-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 9999,
      'receivedOn', current_date::text,
      'reference', 'after'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-5-901',
      'invoiceId', 'inv-other',
      'method', 'check',
      'amountCents', 9999,
      'receivedOn', current_date::text,
      'reference', 'other'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-6-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 9999,
      'receivedOn', current_date::text,
      'reference', 'stripe:pi_test'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-7-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 800,
      'receivedOn', current_date::text,
      'reference', 'old'
    )
  ),
  false,
  now() - interval '2 hours',
  array['inv-jobs-42']
);

reset role;

select pg_temp.check(
  'pending, pushed after the pull, other invoice, and Stripe payments stay as they are',
  (select amount_cents = 2000 and qbo_push_state = 'pending' from public.payments where id = 'pay_pending')
  and (select amount_cents = 1500 from public.payments where id = 'pay_after')
  and (select amount_cents = 3000 from public.payments where id = 'pay_other_inv')
  and (select amount_cents = 2500 from public.payments where id = 'pay_stripe')
);

-- 4. Missing from a complete list removes the synced JobsFlow payment.
--    Missing from an incomplete list leaves it.
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;

select public.quickbooks_sync_payments(
  (select org from ids),
  jsonb_build_array(
    jsonb_build_object(
      'externalId', 'qb-pay-1-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 5500,
      'receivedOn', current_date::text,
      'reference', '1001'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-3-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'ach',
      'amountCents', 2000,
      'receivedOn', current_date::text,
      'reference', 'pending'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-4-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 1500,
      'receivedOn', current_date::text,
      'reference', 'after'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-6-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 2500,
      'receivedOn', current_date::text,
      'reference', 'stripe:pi_test'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-7-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 800,
      'receivedOn', current_date::text,
      'reference', 'old'
    )
  ),
  false,
  now(),
  array['inv-jobs-42']
);

reset role;

select pg_temp.check(
  'a synced JobsFlow payment missing from an incomplete list stays',
  (select count(*) = 1 from public.payments where id = 'pay_missing')
);

select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;

select public.quickbooks_sync_payments(
  (select org from ids),
  jsonb_build_array(
    jsonb_build_object(
      'externalId', 'qb-pay-1-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 1000,
      'receivedOn', current_date::text,
      'reference', '1001'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-3-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'ach',
      'amountCents', 2000,
      'receivedOn', current_date::text,
      'reference', 'pending'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-4-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 1500,
      'receivedOn', current_date::text,
      'reference', 'after'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-6-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'card',
      'amountCents', 2500,
      'receivedOn', current_date::text,
      'reference', 'stripe:pi_test'
    ),
    jsonb_build_object(
      'externalId', 'qb-pay-7-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 800,
      'receivedOn', current_date::text,
      'reference', 'old'
    )
  ),
  true,
  now(),
  array['inv-jobs-42']
);

reset role;

select pg_temp.check(
  'a synced JobsFlow payment missing from a complete list is removed and the invoice is unpaid again',
  (select count(*) = 0 from public.payments where id = 'pay_missing')
  and (select amount_cents = 1000 from public.payments where id = 'pay_changed')
  and (select amount_paid_cents = 1000 + 2000 + 1500 + 2500 + 800 from public.invoices where id = 'inv-jobs-42')
  and (select status = 'sent' from public.invoices where id = 'inv-jobs-42')
);

-- 6. The old three-argument call still works and changes no JobsFlow payment.
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;

select public.quickbooks_sync_payments(
  (select org from ids),
  jsonb_build_array(
    jsonb_build_object(
      'externalId', 'qb-pay-1-900',
      'invoiceId', 'inv-jobs-42',
      'method', 'check',
      'amountCents', 50,
      'receivedOn', current_date::text,
      'reference', '1001'
    )
  ),
  true
);

reset role;

select pg_temp.check(
  'the three-argument call still works and changes no JobsFlow payment',
  (select amount_cents = 1000 from public.payments where id = 'pay_changed')
  and (select count(*) = 1 from public.payments where id = 'pay_pending')
  and (select count(*) = 1 from public.payments where id = 'pay_after')
  and (select count(*) = 1 from public.payments where id = 'pay_stripe')
  and (select count(*) = 1 from public.payments where id = 'pay_old_call')
);

rollback;
