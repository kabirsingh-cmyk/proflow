-- Prove a customer with work cannot be deleted, a customer with none can,
-- and deleting a whole shop still removes its customers.
-- Run after 20270201010000_keep_customer_with_records.sql. The whole script rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/keep_customer_with_records.sql

begin;

-- Local apply does not replay Supabase's default table grants. Production
-- already lets authenticated read support_sessions, and write policies look
-- at that table.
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
       gen_random_uuid() as shop_org,
       gen_random_uuid() as office;
grant select on ids to authenticated;
do $$ begin
  execute format(
    'grant usage on schema %s to authenticated',
    pg_my_temp_schema()::regnamespace
  );
  execute format(
    'grant execute on function %s.check(text, boolean) to authenticated',
    pg_my_temp_schema()::regnamespace
  );
  execute format(
    'grant execute on function %s.act_as(uuid) to authenticated',
    pg_my_temp_schema()::regnamespace
  );
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select office, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'keep-customer-office@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids;

insert into public.organizations (id, name, slug)
select org, 'Keep Customer Shop', 'keep-customer-shop' from ids
union all
select shop_org, 'Whole Shop Delete', 'keep-customer-whole-shop' from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids
union all
select shop_org, office, 'office' from ids;

insert into public.customers (id, organization_id, company_name, first_name, last_name)
select 'cus-job', org, '', 'Job', 'Customer' from ids
union all
select 'cus-quote', org, '', 'Quote', 'Customer' from ids
union all
select 'cus-invoice', org, '', 'Invoice', 'Customer' from ids
union all
select 'cus-assessment', org, '', 'Assessment', 'Customer' from ids
union all
select 'cus-parent', org, '', 'Parent', 'Customer' from ids
union all
select 'cus-child', org, '', 'Child', 'Customer' from ids
union all
select 'cus-empty', org, '', 'Empty', 'Customer' from ids
union all
select 'cus-shop', shop_org, '', 'Shop', 'Customer' from ids;

insert into public.jobs (id, organization_id, title, date, customer_id)
select 'job-keep', org, 'Keep job', current_date, 'cus-job' from ids;

insert into public.quotes (id, organization_id, number, customer_id, title)
select 'quote-keep', org, 1, 'cus-quote', 'Keep quote' from ids;

insert into public.invoices (id, organization_id, number, customer_id, issue_date, due_date)
select 'inv-keep', org, 1, 'cus-invoice', current_date, current_date + 7 from ids;

insert into public.assessments (id, organization_id, customer_id)
select 'asm-keep', org, 'cus-assessment' from ids;

update public.customer_staff
set profile = jsonb_build_object('parentCustomerId', 'cus-parent')
where customer_id = 'cus-child';

insert into public.jobs (id, organization_id, title, date, customer_id)
select 'job-shop', shop_org, 'Shop job', current_date, 'cus-shop' from ids;

select pg_temp.act_as((select office from ids));
set local role authenticated;

do $$
begin
  begin
    delete from public.customers where id = 'cus-job';
    raise exception 'FAIL office user deleted a customer who has a job';
  exception when raise_exception then
    if sqlerrm is distinct from 'customer_has_records' then raise; end if;
    raise notice 'PASS office user cannot delete a customer who has a job';
  end;
end $$;

select pg_temp.check(
  'customer with a job is still stored',
  (select count(*) = 1 from public.customers where id = 'cus-job')
  and (select count(*) = 1 from public.jobs where id = 'job-keep' and customer_id = 'cus-job')
);

do $$
begin
  begin
    delete from public.customers where id = 'cus-quote';
    raise exception 'FAIL office user deleted a customer who has a quote';
  exception when raise_exception then
    if sqlerrm is distinct from 'customer_has_records' then raise; end if;
    raise notice 'PASS office user cannot delete a customer who has a quote';
  end;
end $$;

select pg_temp.check(
  'customer with a quote is still stored',
  (select count(*) = 1 from public.customers where id = 'cus-quote')
);

do $$
begin
  begin
    delete from public.customers where id = 'cus-invoice';
    raise exception 'FAIL office user deleted a customer who has an invoice';
  exception when raise_exception then
    if sqlerrm is distinct from 'customer_has_records' then raise; end if;
    raise notice 'PASS office user cannot delete a customer who has an invoice';
  end;
end $$;

select pg_temp.check(
  'customer with an invoice is still stored',
  (select count(*) = 1 from public.customers where id = 'cus-invoice')
);

do $$
begin
  begin
    delete from public.customers where id = 'cus-assessment';
    raise exception 'FAIL office user deleted a customer who has an assessment';
  exception when raise_exception then
    if sqlerrm is distinct from 'customer_has_records' then raise; end if;
    raise notice 'PASS office user cannot delete a customer who has an assessment';
  end;
end $$;

select pg_temp.check(
  'customer with an assessment is still stored',
  (select count(*) = 1 from public.customers where id = 'cus-assessment')
);

do $$
begin
  begin
    delete from public.customers where id = 'cus-parent';
    raise exception 'FAIL office user deleted a customer who has a linked child customer';
  exception when raise_exception then
    if sqlerrm is distinct from 'customer_has_records' then raise; end if;
    raise notice 'PASS office user cannot delete a customer who has a linked child customer';
  end;
end $$;

select pg_temp.check(
  'parent customer with a linked child is still stored',
  (select count(*) = 1 from public.customers where id = 'cus-parent')
  and (select count(*) = 1 from public.customers where id = 'cus-child')
);

delete from public.customers where id = 'cus-empty';

select pg_temp.check(
  'office user can delete a customer with none of those records',
  (select count(*) = 0 from public.customers where id = 'cus-empty')
);

reset role;

delete from public.organizations where id = (select shop_org from ids);

select pg_temp.check(
  'deleting a whole shop still removes its customers',
  (select count(*) = 0 from public.organizations where id = (select shop_org from ids))
  and (select count(*) = 0 from public.customers where id = 'cus-shop')
  and (select count(*) = 0 from public.jobs where id = 'job-shop')
);

rollback;
