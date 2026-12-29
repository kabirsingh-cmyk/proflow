-- create_invoice keeps one live invoice per visit on a job.
-- Run after 20270205010000_visit_invoices.sql. The whole script rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/visit_invoices.sql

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
  'visit-inv-office@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids;

insert into public.organizations (id, name, slug, settings)
select org, 'Visit Invoice Shop', 'visit-inv-shop', '{"nextInvoiceNumber": 1}'::jsonb from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids;

insert into public.jobs (id, organization_id, kind, title, customer_id, date, status)
select 'vi-job', org, 'job', 'No cooling', 'vi-cus', current_date, 'done' from ids;

create function pg_temp.make(p_id text, p_visit integer) returns jsonb language sql as $$
  select public.create_invoice(jsonb_build_object(
    'id', p_id,
    'organization_id', (select org from ids),
    'customer_id', 'vi-cus',
    'job_id', 'vi-job',
    'status', 'draft',
    'issue_date', current_date::text,
    'due_date', current_date::text,
    'line_items', '[{"id":"l1","description":"Work","quantity":1,"unitCents":5000}]'::jsonb,
    'tax_rate_bps', 0
  ) || case when p_visit is null then '{}'::jsonb else jsonb_build_object('visit_index', p_visit) end)
$$;
do $$ begin
  execute format(
    'grant execute on function %s.make(text, integer) to authenticated',
    pg_my_temp_schema()::regnamespace
  );
end $$;

select pg_temp.act_as((select office from ids));
set local role authenticated;

select pg_temp.check('first invoice is created', (pg_temp.make('vi-1', null)->>'created')::boolean);
select pg_temp.check('a second invoice for the same visit is not',
  (pg_temp.make('vi-1b', null)->'invoice'->>'id') = 'vi-1');

update public.jobs set current_visit_index = 2, invoice_id = null where id = 'vi-job';

select pg_temp.check('a draft from the earlier visit is handed back',
  (pg_temp.make('vi-2a', 2)->'invoice'->>'id') = 'vi-1');

reset role;
update public.invoices set status = 'sent', sent_at = now() where id = 'vi-1';
update public.jobs set invoice_id = null where id = 'vi-job';
set local role authenticated;

select pg_temp.check('a later visit gets its own invoice',
  (pg_temp.make('vi-2', 2)->>'created')::boolean);
select pg_temp.check('the job links to the later invoice',
  (select invoice_id from public.jobs where id = 'vi-job') = 'vi-2');
select pg_temp.check('the later visit keeps one invoice',
  (pg_temp.make('vi-2b', 2)->'invoice'->>'id') = 'vi-2');
select pg_temp.check('a call without a visit keeps the linked invoice',
  (pg_temp.make('vi-2c', null)->'invoice'->>'id') = 'vi-2');

reset role;
update public.invoices set status = 'sent', sent_at = now() where id = 'vi-2';
update public.jobs set invoice_id = null where id = 'vi-job';
set local role authenticated;

select pg_temp.check('the later visit keeps one invoice without the job link',
  (pg_temp.make('vi-2d', 2)->'invoice'->>'id') = 'vi-2');

reset role;
update public.jobs set current_visit_index = 3, invoice_id = 'vi-1' where id = 'vi-job';
set local role authenticated;

select pg_temp.check('a visit added to an earlier invoice keeps that invoice',
  (pg_temp.make('vi-3', 3)->'invoice'->>'id') = 'vi-1');

reset role;
do $$
begin
  begin
    insert into public.invoices (
      id, organization_id, number, customer_id, job_id, visit_index, status, issue_date, due_date
    )
    select 'vi-dup', org, 900, 'vi-cus', 'vi-job', 2, 'draft', current_date, current_date from ids;
    raise exception 'FAIL two invoices for one visit';
  exception when unique_violation then
    raise notice 'PASS the database refuses two invoices for one visit';
  end;
end $$;

-- A tech moving on to the next visit leaves the billed charges behind.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'visit-inv-tech@example.com', 'x', now(), '{}', '{}', now(), now());
insert into public.organization_members (organization_id, user_id, role)
select org, '00000000-0000-4000-8000-00000000a001', 'tech' from ids;
insert into public.team_members (id, organization_id, full_name, auth_user_id)
select 'vi-mem', org, 'Terry Tech', '00000000-0000-4000-8000-00000000a001' from ids;
update public.jobs
set assignee_id = 'vi-mem',
    charges = '[{"id":"c1","label":"Trip fee","kind":"charge","amountCents":2500}]'
where id = 'vi-job';

select pg_temp.act_as('00000000-0000-4000-8000-00000000a001');
set local role authenticated;
select public.save_tech_visit((select org from ids), '{"id":"vi-job","current_visit_index":4,"charges":[]}');
reset role;
select pg_temp.check('a tech''s next visit starts unbilled',
  (select invoice_id is null and charges = '[]'::jsonb from public.jobs where id = 'vi-job'));

-- Charges the invoice did not bill carry over to the next visit.
insert into public.jobs (id, organization_id, kind, title, customer_id, date, status, charges, price_book_lines)
select 'vi-carry', org, 'job', 'Carry', 'vi-cus', current_date, 'done',
  '[{"id":"c1","label":"Trip fee","kind":"charge","amountCents":2500}]',
  '[{"id":"b1","name":"Filter","quantity":1,"unitCents":1500}]' from ids;

create function pg_temp.bill(p_id text, p_job text, p_items jsonb, p_visit integer default null)
returns jsonb language sql as $$
  select public.create_invoice(jsonb_build_object(
    'id', p_id,
    'organization_id', (select org from ids),
    'customer_id', 'vi-cus',
    'job_id', p_job,
    'status', 'draft',
    'issue_date', current_date::text,
    'due_date', current_date::text,
    'line_items', '[{"id":"l1","description":"Work","quantity":1,"unitCents":5000}]'::jsonb,
    'billed_job_items', p_items,
    'visit_index', p_visit,
    'tax_rate_bps', 0
  ))
$$;
do $$ begin
  execute format(
    'grant execute on function %s.bill(text, text, jsonb, integer) to authenticated',
    pg_my_temp_schema()::regnamespace
  );
end $$;

select pg_temp.act_as((select office from ids));
set local role authenticated;
select pg_temp.bill('vc-1', 'vi-carry', '["charge:c1","book:b1"]');
reset role;

update public.jobs
set charges = charges || '[{"id":"c2","label":"Late fee","kind":"charge","amountCents":1200}]',
    price_book_lines = price_book_lines || '[{"id":"b2","name":"Capacitor","quantity":1,"unitCents":1500}]'
where id = 'vi-carry';
update public.jobs
set current_visit_index = 2, invoice_id = null, status = 'scheduled',
    visits = '[{"index":1,"invoiceId":"vc-1","bookLineIds":["b1","b2"]},{"index":2,"invoiceId":null}]'
where id = 'vi-carry';

select pg_temp.check('only billed charges stay behind',
  (select charges->0->>'id' = 'c2' and jsonb_array_length(charges) = 1 from public.jobs where id = 'vi-carry'));
select pg_temp.check('only billed items are marked billed',
  (select visits->0->'bookLineIds' = '["b1"]'::jsonb from public.jobs where id = 'vi-carry'));

update public.invoices
set line_items = line_items || '[{"id":"visit-2-x","description":"Late fee","quantity":1,"unitCents":1200,"jobItemId":"charge:c2"}]'
where id = 'vc-1';
update public.invoices
set line_items = '[{"id":"l1","description":"Work","quantity":1,"unitCents":5000}]'
where id = 'vc-1';
select pg_temp.check('work added to a draft stays recorded',
  (select to_jsonb(i)->'billed_job_items' ? 'charge:c2' from public.invoices i where id = 'vc-1'));

-- A first invoice while the return visit waits belongs to the earlier visit.
insert into public.jobs (id, organization_id, kind, title, customer_id, date, status, current_visit_index, visits)
select 'vi-wait', org, 'job', 'Wait', 'vi-cus', current_date, 'scheduled', 2,
  '[{"index":1,"status":"done","invoiceId":null},{"index":2,"status":"scheduled","invoiceId":null}]' from ids;
set local role authenticated;
select pg_temp.check('the earlier visit is invoiced while the return waits',
  (pg_temp.bill('vw-1', 'vi-wait', '[]')->>'created')::boolean);
select pg_temp.check('a retry keeps that invoice',
  (pg_temp.bill('vw-1b', 'vi-wait', '[]')->'invoice'->>'id') = 'vw-1');
reset role;
select pg_temp.check('only the earlier visit is linked',
  (select invoice_id is null and visits->0->>'invoiceId' = 'vw-1' and visits->1->>'invoiceId' is null
   from public.jobs where id = 'vi-wait'));

update public.jobs set status = 'done' where id = 'vi-wait';
update public.invoices set status = 'sent', sent_at = now() where id = 'vw-1';
set local role authenticated;
select pg_temp.check('the finished return visit gets its own invoice',
  (pg_temp.bill('vw-2', 'vi-wait', '[]', 2)->>'created')::boolean);
select pg_temp.check('the finished return visit keeps one invoice',
  (pg_temp.bill('vw-2b', 'vi-wait', '[]', 2)->'invoice'->>'id') = 'vw-2');
reset role;

rollback;
