-- Prove timesheet save guards on a database that already has every earlier migration.
-- Run after 20270128010000_timesheet_save_guards.sql. The whole script rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/timesheet_save_guards.sql

begin;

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

select pg_temp.check(
  'duration_ms is bigint',
  (select data_type = 'bigint'
     from information_schema.columns
    where table_schema = 'public'
      and table_name = 'timesheet_entries'
      and column_name = 'duration_ms')
);

select pg_temp.check(
  'price-free view still hides rates and stays selectable',
  (select count(*) = 0
     from information_schema.columns
    where table_schema = 'public'
      and table_name = 'timesheet_entries_no_prices'
      and column_name in ('cost_rate_cents', 'bill_rate_cents'))
  and has_table_privilege('authenticated', 'public.timesheet_entries_no_prices', 'select')
  and has_table_privilege('service_role', 'public.timesheet_entries_no_prices', 'select')
  and not has_table_privilege('anon', 'public.timesheet_entries_no_prices', 'select')
);

create temp table ids as
select gen_random_uuid() as org,
       gen_random_uuid() as office,
       gen_random_uuid() as tech;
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
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select office, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'ts-office@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids
union all
select tech, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  'ts-tech@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now() from ids;

insert into public.organizations (id, name, slug)
select org, 'Timesheet Shop', 'ts-guard-shop' from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids
union all
select org, tech, 'tech' from ids;

insert into public.team_members (id, organization_id, full_name, pay_type, pay_rate_cents, auth_user_id)
select 'mem-tech', org, 'Tech One', 'hourly', 4000, tech from ids
union all
select 'mem-other', org, 'Tech Two', 'hourly', 4000, null from ids;

insert into public.jobs (id, organization_id, title, date, status, assignee_id, current_visit_index, visits)
select 'job-live', org, 'Live visit', '2026-12-02'::date, 'in_progress', 'mem-tech', 1,
  '[{"index":1,"status":"in_progress"}]'::jsonb from ids
union all
select 'job-fk', org, 'Delete me', '2026-12-02'::date, 'done', 'mem-tech', 1,
  '[{"index":1,"status":"done"}]'::jsonb from ids
union all
select 'job-return', org, 'Return visit', '2026-12-02'::date, 'scheduled', 'mem-tech', 2,
  '[{"index":1,"status":"done"},{"index":2,"status":"scheduled"}]'::jsonb from ids;

-- Office tab opened mid-visit. Tech later completes 4h. Approve sends only status.
insert into public.timesheet_entries (
  id, organization_id, member_id, job_id, visit_index, work_date,
  duration_ms, hours, source, status, notes
)
select 'ts-mid', org, 'mem-tech', 'job-live', 1, '2026-12-02',
  1800000, 0.5, 'visit', 'draft', 'mid visit' from ids;

do $$
begin
  perform pg_temp.act_as((select office from ids));
  set local role authenticated;
  begin
    perform public.set_timesheet_entry_status((select org from ids), 'ts-mid', 'approved');
    raise exception 'FAIL approve during an open visit should wait';
  exception when insufficient_privilege then
    raise notice 'PASS approve waits while the visit is still open';
  end;
  reset role;
end $$;

update public.jobs
set status = 'done',
    visits = '[{"index":1,"status":"done"}]'::jsonb
where id = 'job-live';

update public.timesheet_entries
set duration_ms = 14400000, hours = 4, ended_at = now()
where id = 'ts-mid';

select pg_temp.act_as((select office from ids));
set local role authenticated;
select public.set_timesheet_entry_status((select org from ids), 'ts-mid', 'approved');
reset role;

select pg_temp.check(
  'office approve keeps the database 4h and marks approved',
  (select status = 'approved' and duration_ms = 14400000 and hours = 4
     from public.timesheet_entries where id = 'ts-mid')
);

-- A finished visit stays reviewable after a return visit is scheduled.
insert into public.timesheet_entries (
  id, organization_id, member_id, job_id, visit_index, work_date,
  duration_ms, hours, source, status, notes
)
select 'ts-return', org, 'mem-tech', 'job-return', 1, '2026-12-02',
  3600000, 1, 'visit', 'draft', 'visit 1' from ids;

select pg_temp.act_as((select office from ids));
set local role authenticated;
select public.set_timesheet_entry_status((select org from ids), 'ts-return', 'submitted');
select public.set_timesheet_entry_status((select org from ids), 'ts-return', 'approved');
reset role;

select pg_temp.check(
  'finished visit stays submittable and approvable after a return visit is scheduled',
  (select status = 'approved' from public.timesheet_entries where id = 'ts-return')
);

-- Foreign-key clears keep hours and status for every status.
insert into public.timesheet_entries (
  id, organization_id, member_id, job_id, visit_index, work_date,
  duration_ms, hours, source, status, notes
)
select v.id, ids.org, 'mem-other', 'job-fk', 1, '2026-12-02',
  7200000, 2, 'visit', v.status, v.status
from ids, (values
  ('ts-fk-draft', 'draft'),
  ('ts-fk-submitted', 'submitted'),
  ('ts-fk-approved', 'approved'),
  ('ts-fk-locked', 'locked')
) as v(id, status);

-- Jobs with hours are kept, so lift that guard to check the foreign-key clear.
alter table public.jobs disable trigger jobs_keep_with_records;
delete from public.jobs where id = 'job-fk';
alter table public.jobs enable trigger jobs_keep_with_records;
delete from public.team_members where id = 'mem-other';

select pg_temp.check(
  'deleting a job or team member clears the key and keeps hours and status',
  (select count(*) = 4
     from public.timesheet_entries
    where id like 'ts-fk-%'
      and job_id is null
      and member_id is null
      and duration_ms = 7200000
      and hours = 2
      and status = replace(id, 'ts-fk-', ''))
);

-- Tech save reports a refused row and leaves the stored status alone.
insert into public.jobs (id, organization_id, title, date, status, assignee_id, current_visit_index, visits)
select 'job-tech', org, 'Tech visit', '2026-12-02'::date, 'done', 'mem-tech', 1,
  '[{"index":1,"status":"done"}]'::jsonb from ids;

insert into public.timesheet_entries (
  id, organization_id, member_id, job_id, visit_index, work_date,
  duration_ms, hours, source, status, notes
)
select 'ts-locked-tech', org, 'mem-tech', 'job-tech', 1, '2026-12-02',
  3600000, 1, 'visit', 'locked', 'locked' from ids;

select pg_temp.act_as((select tech from ids));
set local role authenticated;
select pg_temp.check(
  'tech save reports the refused locked row',
  (public.save_tech_timesheet_entries(
      (select org from ids),
      jsonb_build_array(jsonb_build_object(
        'id', 'ts-locked-tech',
        'member_id', 'mem-tech',
        'job_id', 'job-tech',
        'visit_index', 1,
        'work_date', '2026-12-02',
        'duration_ms', 7200000,
        'hours', 2,
        'source', 'visit',
        'status', 'draft',
        'notes', 'rewrite'
      ))
    ) -> 'refused' -> 0 ->> 'id') = 'ts-locked-tech'
);
reset role;

select pg_temp.check(
  'refused locked row keeps its real status and hours',
  (select status = 'locked' and duration_ms = 3600000
     from public.timesheet_entries where id = 'ts-locked-tech')
);

-- A clock older than 25 days fits in bigint and saves beside a normal row.
insert into public.timesheet_entries (
  id, organization_id, member_id, job_id, visit_index, work_date,
  duration_ms, hours, source, status, notes
)
select 'ts-long', org, 'mem-tech', 'job-tech', 1, '2026-11-01',
  2246400000, 624, 'visit', 'draft', 'long' from ids;

select pg_temp.check(
  'duration longer than 25 days is stored',
  (select duration_ms = 2246400000 from public.timesheet_entries where id = 'ts-long')
);

rollback;
