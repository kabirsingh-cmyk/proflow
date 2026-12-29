-- Prove a job with invoices, hours, receipts or parts cannot be deleted,
-- a job with none can, and deleting a whole shop still removes its jobs.
-- Run after 20270206010000_keep_job_with_records.sql. The whole script rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/keep_job_with_records.sql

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
  'keep-job-office@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids;

insert into public.organizations (id, name, slug)
select org, 'Keep Job Shop', 'keep-job-shop' from ids
union all
select shop_org, 'Whole Shop Delete', 'keep-job-whole-shop' from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids
union all
select shop_org, office, 'office' from ids;

insert into public.customers (id, organization_id, company_name, first_name, last_name)
select 'cus-keep-job', org, '', 'Job', 'Customer' from ids
union all
select 'cus-keep-shop', shop_org, '', 'Shop', 'Customer' from ids;

insert into public.jobs (id, organization_id, title, date, customer_id)
select j.id, ids.org, j.id, current_date, 'cus-keep-job'
from ids, (values
  ('job-invoice'), ('job-hours'), ('job-clock'), ('job-receipt'),
  ('job-parts'), ('job-request'), ('job-empty')
) as j(id);

insert into public.invoices (id, organization_id, number, customer_id, job_id, issue_date, due_date)
select 'inv-keep-job', org, 1, 'cus-keep-job', 'job-invoice', current_date, current_date + 7 from ids;

insert into public.timesheet_entries (id, organization_id, job_id, work_date, duration_ms, hours)
select 'ts-keep-job', org, 'job-hours', current_date, 3600000, 1 from ids;

update public.jobs set on_site_accumulated_ms = 3600000 where id = 'job-clock';

insert into public.expenses (id, organization_id, job_id)
select 'exp-keep-job', org, 'job-receipt' from ids;

insert into public.inventory_items (id, organization_id, sku)
select 'item-keep-job', org, 'KEEP-1' from ids;

insert into public.inventory_movements (id, organization_id, movement_type, item_id, qty, job_id)
select 'mov-keep-job', org, 'consume', 'item-keep-job', 1, 'job-parts' from ids;

insert into public.parts_requests (id, organization_id, job_id)
select 'preq-keep-job', org, 'job-request' from ids;

insert into public.jobs (id, organization_id, title, date, customer_id)
select 'job-keep-shop', shop_org, 'Shop job', current_date, 'cus-keep-shop' from ids;

insert into public.expenses (id, organization_id, job_id)
select 'exp-keep-shop', shop_org, 'job-keep-shop' from ids;

select pg_temp.act_as((select office from ids));
set local role authenticated;

do $$
declare
  v_job text;
begin
  foreach v_job in array array[
    'job-invoice', 'job-hours', 'job-clock', 'job-receipt', 'job-parts', 'job-request'
  ] loop
    begin
      delete from public.jobs where id = v_job;
      raise exception 'FAIL office user deleted %', v_job;
    exception when raise_exception then
      if sqlerrm is distinct from 'job_has_records' then raise; end if;
      raise notice 'PASS office user cannot delete %', v_job;
    end;
  end loop;
end $$;

select pg_temp.check(
  'jobs with records are still stored',
  (select count(*) = 6 from public.jobs where id in (
    'job-invoice', 'job-hours', 'job-clock', 'job-receipt', 'job-parts', 'job-request'
  ))
);

delete from public.jobs where id = 'job-empty';

select pg_temp.check(
  'office user can delete a job with none of those records',
  (select count(*) = 0 from public.jobs where id = 'job-empty')
);

reset role;

delete from public.organizations where id = (select shop_org from ids);

select pg_temp.check(
  'deleting a whole shop still removes its jobs',
  (select count(*) = 0 from public.organizations where id = (select shop_org from ids))
  and (select count(*) = 0 from public.jobs where id = 'job-keep-shop')
);

rollback;
