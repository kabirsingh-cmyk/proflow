-- Payment form retries keep one payment, and portal customers load only
-- invoices and quotes that have been sent.
-- Run after 20270204010000_payment_retries_and_portal_sent_only.sql.
-- The whole script rolls back. Do not run against hosted Supabase.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/payment_retries_and_portal_sent_only.sql
--
-- Expect NOTICE lines that start with PASS.

begin;

grant select on public.support_sessions to authenticated;
-- Local apply does not grant tables created after the first schema grant.
grant select on public.payments to authenticated;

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
       gen_random_uuid() as office,
       gen_random_uuid() as tech,
       gen_random_uuid() as portal,
       gen_random_uuid() as other_portal;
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

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select office, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'pay-retry-office@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids
union all
select tech, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'pay-retry-tech@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids
union all
select portal, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'pay-retry-portal@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids
union all
select other_portal, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'pay-retry-other-portal@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids;

insert into public.organizations (id, name, slug, settings)
select org, 'Payment Retry Shop', 'pay-retry-' || substr(org::text, 1, 8), '{}'::jsonb from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids
union all
select org, tech, 'tech' from ids;

insert into public.customers (id, organization_id, company_name, first_name, last_name, email, auth_user_id)
select 'cus-pay-retry', org, 'Retry Co', 'Pat', 'Portal', 'pat@example.com', portal from ids
union all
select 'cus-pay-retry-other', org, 'Other Co', 'Lee', 'Other', 'lee@example.com', other_portal from ids;

insert into public.jobs (id, organization_id, customer_id, date, status)
select 'job-pay-retry', org, 'cus-pay-retry', current_date, 'scheduled' from ids;

insert into public.invoices (
  id, organization_id, number, customer_id, status, issue_date, due_date,
  line_items, tax_rate_bps
)
select 'inv-pay-retry-part', org, 901, 'cus-pay-retry', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":10000}]'::jsonb, 0
from ids
union all
select 'inv-pay-retry-full', org, 902, 'cus-pay-retry', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":5000}]'::jsonb, 0
from ids
union all
select 'inv-pay-retry-two', org, 903, 'cus-pay-retry', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":10000}]'::jsonb, 0
from ids
union all
select 'inv-pay-retry-plain', org, 904, 'cus-pay-retry', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":4000}]'::jsonb, 0
from ids
union all
select 'inv-pay-retry-deny', org, 905, 'cus-pay-retry', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":4000}]'::jsonb, 0
from ids
union all
select 'inv-portal-sent', org, 911, 'cus-pay-retry', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":1000}]'::jsonb, 0
from ids
union all
select 'inv-portal-overdue', org, 912, 'cus-pay-retry', 'overdue', current_date, current_date - 1,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":1000}]'::jsonb, 0
from ids
union all
select 'inv-portal-paid', org, 913, 'cus-pay-retry', 'paid', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":1000}]'::jsonb, 0
from ids
union all
select 'inv-portal-draft', org, 914, 'cus-pay-retry', 'draft', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":1000}]'::jsonb, 0
from ids
union all
select 'inv-portal-void', org, 915, 'cus-pay-retry', 'void', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":1000}]'::jsonb, 0
from ids
union all
select 'inv-portal-other-sent', org, 916, 'cus-pay-retry-other', 'sent', current_date, current_date + 14,
  '[{"id":"l1","description":"Service","quantity":1,"unitCents":1000}]'::jsonb, 0
from ids;

insert into public.quotes (
  id, organization_id, number, customer_id, status, kind, job_id, change_order_number
)
select 'quote-portal-sent', org, 1001, 'cus-pay-retry', 'sent', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-accepted', org, 1002, 'cus-pay-retry', 'accepted', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-declined', org, 1003, 'cus-pay-retry', 'declined', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-expired', org, 1004, 'cus-pay-retry', 'expired', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-draft', org, 1005, 'cus-pay-retry', 'draft', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-void', org, 1006, 'cus-pay-retry', 'void', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-other-sent', org, 1007, 'cus-pay-retry-other', 'sent', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-accept-me', org, 1008, 'cus-pay-retry', 'sent', 'quote', null::text, null::integer from ids
union all
select 'quote-portal-decline-me', org, 1009, 'cus-pay-retry', 'sent', 'quote', null::text, null::integer from ids
union all
select 'co-portal-sent', org, 1010, 'cus-pay-retry', 'sent', 'change_order', 'job-pay-retry', 1 from ids
union all
select 'co-portal-draft', org, 1011, 'cus-pay-retry', 'draft', 'change_order', 'job-pay-retry', 2 from ids
union all
select 'co-portal-void', org, 1012, 'cus-pay-retry', 'void', 'change_order', 'job-pay-retry', 3 from ids;

-- 1. The same id saved twice gives one payment, and the second call returns
--    the first payment and the right amount paid.
select pg_temp.act_as((select office from ids));
set local role authenticated;

do $$
declare
  v_first jsonb;
  v_again jsonb;
  v_count integer;
begin
  v_first := public.record_invoice_payment(
    'inv-pay-retry-part', 'check', 3000, current_date, '1042', 'pay_retry_same'
  );
  v_again := public.record_invoice_payment(
    'inv-pay-retry-part', 'check', 3000, current_date, '1042', 'pay_retry_same'
  );
  select count(*) into v_count
  from public.payments
  where invoice_id = 'inv-pay-retry-part';
  perform pg_temp.check(
    'same id saved twice gives one payment',
    v_count = 1
      and (v_again->'payment'->>'id') = 'pay_retry_same'
      and (v_again->'payment'->>'id') = (v_first->'payment'->>'id')
      and (v_again->'invoice'->>'amount_paid_cents')::bigint = 3000
      and (v_first->'invoice'->>'amount_paid_cents')::bigint = 3000
  );
end $$;

-- 2. The same id saved again after the invoice is paid in full also returns
--    the first payment, not an error.
do $$
declare
  v_first jsonb;
  v_again jsonb;
  v_count integer;
begin
  v_first := public.record_invoice_payment(
    'inv-pay-retry-full', 'check', 5000, current_date, '2001', 'pay_retry_full'
  );
  v_again := public.record_invoice_payment(
    'inv-pay-retry-full', 'check', 5000, current_date, '2001', 'pay_retry_full'
  );
  select count(*) into v_count
  from public.payments
  where invoice_id = 'inv-pay-retry-full';
  perform pg_temp.check(
    'same id after paid in full returns the first payment',
    v_count = 1
      and (v_first->'invoice'->>'status') = 'paid'
      and (v_again->'payment'->>'id') = 'pay_retry_full'
      and (v_again->'invoice'->>'amount_paid_cents')::bigint = 5000
  );
end $$;

-- 3. Two different ids with the same amount and check number give two payments.
do $$
declare
  v_count integer;
begin
  perform public.record_invoice_payment(
    'inv-pay-retry-two', 'check', 2500, current_date, '1042', 'pay_retry_a'
  );
  perform public.record_invoice_payment(
    'inv-pay-retry-two', 'check', 2500, current_date, '1042', 'pay_retry_b'
  );
  select count(*) into v_count
  from public.payments
  where invoice_id = 'inv-pay-retry-two';
  perform pg_temp.check(
    'two different ids with the same amount and check number give two payments',
    v_count = 2
  );
end $$;

-- 4. A call without an id still works.
do $$
declare
  v_result jsonb;
  v_count integer;
begin
  v_result := public.record_invoice_payment(
    'inv-pay-retry-plain', 'cash', 4000, current_date, ''
  );
  select count(*) into v_count
  from public.payments
  where invoice_id = 'inv-pay-retry-plain';
  perform pg_temp.check(
    'a call without an id still works',
    v_count = 1
      and (v_result->'payment'->>'id') is not null
      and (v_result->'invoice'->>'amount_paid_cents')::bigint = 4000
  );
end $$;

reset role;

-- 5. A tech and a portal customer still cannot record a payment.
do $$
declare
  v_caught text;
begin
  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  begin
    perform public.record_invoice_payment(
      'inv-pay-retry-deny', 'check', 1000, current_date, '9'
    );
    raise exception 'FAIL tech recorded a payment';
  exception
    when others then
      v_caught := SQLERRM;
      if v_caught like 'FAIL %' then raise; end if;
  end;
  reset role;

  perform pg_temp.act_as((select portal from ids));
  set local role authenticated;
  begin
    perform public.record_invoice_payment(
      'inv-pay-retry-deny', 'check', 1000, current_date, '9'
    );
    raise exception 'FAIL portal recorded a payment';
  exception
    when others then
      v_caught := SQLERRM;
      if v_caught like 'FAIL %' then raise; end if;
  end;
  reset role;

  perform pg_temp.check(
    'a tech and a portal customer still cannot record a payment',
    (select count(*) from public.payments where invoice_id = 'inv-pay-retry-deny') = 0
  );
end $$;

-- 6. A portal customer loads their own sent, overdue and paid invoices, but
--    not their draft or void ones, or another customer's.
select pg_temp.act_as((select portal from ids));
set local role authenticated;

select pg_temp.check(
  'portal loads own sent, overdue and paid invoices',
  (select count(*) from public.invoices where id in (
    'inv-portal-sent', 'inv-portal-overdue', 'inv-portal-paid'
  )) = 3
);
select pg_temp.check(
  'portal does not load own draft or void invoices, or another customer''s',
  (select count(*) from public.invoices where id in (
    'inv-portal-draft', 'inv-portal-void', 'inv-portal-other-sent'
  )) = 0
);

reset role;

-- 7. A portal customer loads their own sent, accepted, declined and expired
--    quotes, but not their draft or void ones, or another customer's. They
--    can still accept or decline a sent quote.
select pg_temp.act_as((select portal from ids));
set local role authenticated;

select pg_temp.check(
  'portal loads own sent, accepted, declined and expired quotes, including a sent change order',
  (select count(*) from public.quotes where id in (
    'quote-portal-sent', 'quote-portal-accepted', 'quote-portal-declined',
    'quote-portal-expired', 'co-portal-sent'
  )) = 5
);
select pg_temp.check(
  'portal does not load own draft or void quotes, or another customer''s',
  (select count(*) from public.quotes where id in (
    'quote-portal-draft', 'quote-portal-void', 'co-portal-draft',
    'co-portal-void', 'quote-portal-other-sent'
  )) = 0
);

do $$
declare
  v_accept public.quotes;
  v_decline public.quotes;
begin
  v_accept := public.portal_respond_to_quote('quote-portal-accept-me', true);
  v_decline := public.portal_respond_to_quote('quote-portal-decline-me', false);
  perform pg_temp.check(
    'portal can still accept or decline a sent quote',
    v_accept.status = 'accepted' and v_decline.status = 'declined'
  );
end $$;

reset role;

-- 8. The office still loads every invoice and quote status. A tech still loads none.
select pg_temp.act_as((select office from ids));
set local role authenticated;

select pg_temp.check(
  'office still loads every invoice and quote status',
  (select count(*) from public.invoices where id like 'inv-portal-%') = 6
    and (select count(*) from public.quotes where id like 'quote-portal-%' or id like 'co-portal-%') = 12
);

reset role;

select pg_temp.act_as((select tech from ids));
set local role authenticated;

select pg_temp.check(
  'a tech still loads no invoices or quotes',
  (select count(*) from public.invoices) = 0
    and (select count(*) from public.quotes) = 0
);

reset role;

rollback;
