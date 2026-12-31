-- Prove a crew member can save visit work on a crew job, and that a tech
-- outside the crew cannot. Run after 20270208010000_crew_job_assignment.sql.
-- The whole script rolls back. Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/crew_visit.sql

begin;

grant select on public.support_sessions to authenticated;
-- Hosted already grants table access. Local Postgres does not replay that.
grant select, insert on public.inventory_movements to authenticated;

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
       gen_random_uuid() as other_org,
       gen_random_uuid() as office,
       gen_random_uuid() as crew_tech,
       gen_random_uuid() as named_tech,
       gen_random_uuid() as outside_tech,
       gen_random_uuid() as other_org_tech;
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
select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'crew-visit-' || n || '@example.com', 'x', now(), '{}', '{}', now(), now()
from ids, lateral (values
  (office, 'office'),
  (crew_tech, 'crew'),
  (named_tech, 'named'),
  (outside_tech, 'out'),
  (other_org_tech, 'other')
) v(u, n);

insert into public.organizations (id, name, slug, settings)
select org, 'Crew Visit Shop', 'crew-visit-shop', '{}'::jsonb from ids
union all
select other_org, 'Other Crew Shop', 'other-crew-shop', '{}'::jsonb from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids
union all
select org, crew_tech, 'tech' from ids
union all
select org, named_tech, 'tech' from ids
union all
select org, outside_tech, 'tech' from ids
union all
select other_org, other_org_tech, 'tech' from ids;

insert into public.team_members (id, organization_id, full_name, auth_user_id, crew_ids)
select 'cv-crew', org, 'Crew Tech', crew_tech, array['crew-north'] from ids
union all
select 'cv-named', org, 'Named Tech', named_tech, array['crew-north'] from ids
union all
select 'cv-out', org, 'Outside Tech', outside_tech, array['crew-south'] from ids
union all
select 'cv-other', other_org, 'Other Org Tech', other_org_tech, array['crew-north'] from ids;

insert into public.jobs (id, organization_id, kind, title, crew_id, assignee_id, date, status, price_cents)
select 'cv-open', org, 'job', 'Crew visit', 'crew-north', null, current_date, 'scheduled', 4400 from ids
union all
select 'cv-named-job', org, 'job', 'Named crew visit', 'crew-north', 'cv-named', current_date, 'scheduled', 5500 from ids
union all
select 'cv-solo', org, 'job', 'Solo visit', null, 'cv-named', current_date, 'scheduled', 6600 from ids
union all
select 'cv-none', org, 'job', 'Open visit', null, null, current_date, 'scheduled', 0 from ids
union all
select 'cv-other-job', other_org, 'job', 'Other shop visit', 'crew-north', null, current_date, 'scheduled', 0 from ids;

insert into public.inventory_items (id, organization_id, sku, name)
select 'cv-item', org, 'CAP-1', 'Capacitor' from ids;
insert into public.inventory_locations (id, organization_id, location_type, name, tech_member_id)
select 'cv-truck-crew', org, 'truck', 'Crew truck', 'cv-crew' from ids
union all
select 'cv-truck-named', org, 'truck', 'Named truck', 'cv-named' from ids;
insert into public.inventory_balances (organization_id, location_id, item_id, qty)
select org, 'cv-truck-crew', 'cv-item', 4 from ids
union all
select org, 'cv-truck-named', 'cv-item', 4 from ids;

-- Crew member saves a crew job with no named tech, including notes.
do $$
declare
  v_org uuid := (select org from ids);
begin
  perform pg_temp.act_as((select crew_tech from ids));
  set local role authenticated;
  perform public.save_tech_visit(v_org, '{"id":"cv-open","status":"done","title":"Crew visit"}');
  update public.job_staff set visit_notes = 'Coil cleaned' where job_id = 'cv-open';
  reset role;
  perform pg_temp.check(
    'crew member saves a crew job with no named tech',
    (select status from public.jobs where id = 'cv-open') = 'done'
    and (select visit_notes from public.job_staff where job_id = 'cv-open') = 'Coil cleaned'
  );
end $$;

-- Crew member saves a crew job that names a different crew member.
do $$
declare
  v_org uuid := (select org from ids);
begin
  perform pg_temp.act_as((select crew_tech from ids));
  set local role authenticated;
  perform public.save_tech_visit(v_org, '{"id":"cv-named-job","status":"in_progress"}');
  update public.job_staff set visit_notes = 'Started on site' where job_id = 'cv-named-job';
  reset role;
  perform pg_temp.check(
    'crew member saves a crew job named for another tech',
    (select status from public.jobs where id = 'cv-named-job') = 'in_progress'
    and (select visit_notes from public.job_staff where job_id = 'cv-named-job') = 'Started on site'
    and (select assignee_id from public.jobs where id = 'cv-named-job') = 'cv-named'
  );
end $$;

-- Named tech can still save.
do $$
declare
  v_org uuid := (select org from ids);
begin
  perform pg_temp.act_as((select named_tech from ids));
  set local role authenticated;
  perform public.save_tech_visit(v_org, '{"id":"cv-solo","status":"done"}');
  reset role;
  perform pg_temp.check(
    'named tech can still save',
    (select status from public.jobs where id = 'cv-solo') = 'done'
  );
end $$;

-- Tech outside the crew is refused. Same crew id in another organization is refused.
do $$
declare
  v_org uuid := (select org from ids);
  v_count bigint;
begin
  perform pg_temp.act_as((select outside_tech from ids));
  set local role authenticated;
  begin
    perform public.save_tech_visit(v_org, '{"id":"cv-named-job","status":"done"}');
    raise exception 'FAIL outside tech saved a crew visit';
  exception when insufficient_privilege then null;
  end;
  update public.job_staff set visit_notes = 'Should not save' where job_id = 'cv-named-job';
  get diagnostics v_count = row_count;
  reset role;
  perform pg_temp.check('tech outside the crew is refused', v_count = 0);

  perform pg_temp.act_as((select other_org_tech from ids));
  set local role authenticated;
  begin
    perform public.save_tech_visit(v_org, '{"id":"cv-open","status":"scheduled"}');
    raise exception 'FAIL other organization tech saved a crew visit';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform pg_temp.check(
    'same crew id in another organization is refused',
    (select status from public.jobs where id = 'cv-open') = 'done'
  );

  perform pg_temp.act_as((select crew_tech from ids));
  set local role authenticated;
  begin
    perform public.save_tech_visit(v_org, '{"id":"cv-none","status":"done"}');
    raise exception 'FAIL crew member saved a job with no crew and no assignee';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform pg_temp.check(
    'job with no crew and no assignee stays closed',
    (select status from public.jobs where id = 'cv-none') = 'scheduled'
  );
end $$;

-- Crew member uses parts from their own truck, not another tech's truck.
do $$
declare
  v_org uuid := (select org from ids);
begin
  perform pg_temp.act_as((select crew_tech from ids));
  set local role authenticated;
  insert into public.inventory_movements (
    id, organization_id, movement_type, item_id, from_location_id, qty, job_id
  ) values (
    'cv-move-own', v_org, 'consume', 'cv-item', 'cv-truck-crew', 1, 'cv-named-job'
  );
  begin
    insert into public.inventory_movements (
      id, organization_id, movement_type, item_id, from_location_id, qty, job_id
    ) values (
      'cv-move-other', v_org, 'consume', 'cv-item', 'cv-truck-named', 1, 'cv-named-job'
    );
    raise exception 'FAIL crew member used another tech truck';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform pg_temp.check(
    'crew member uses parts from their own truck only',
    exists (select 1 from public.inventory_movements where id = 'cv-move-own')
    and not exists (select 1 from public.inventory_movements where id = 'cv-move-other')
  );
end $$;

-- A crew member's save cannot change crew, assignee or prices.
do $$
declare
  v_org uuid := (select org from ids);
  v_job public.jobs;
begin
  perform pg_temp.act_as((select crew_tech from ids));
  set local role authenticated;
  perform public.save_tech_visit(v_org, '{
    "id":"cv-named-job",
    "status":"paused",
    "crew_id":"crew-south",
    "assignee_id":"cv-crew",
    "price_cents":1
  }');
  reset role;
  select * into v_job from public.jobs where id = 'cv-named-job';
  perform pg_temp.check(
    'crew save leaves crew, assignee and price unchanged',
    v_job.status = 'paused'
    and v_job.crew_id = 'crew-north'
    and v_job.assignee_id = 'cv-named'
    and v_job.price_cents = 5500
  );
end $$;

rollback;
