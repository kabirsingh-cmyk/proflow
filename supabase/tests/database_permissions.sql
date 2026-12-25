-- Prove who can write the roster, memberships and workspaces, and that two-step
-- sign-in applies inside database functions.
-- Run after 20270125020000_two_step_in_functions.sql. The whole script rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/database_permissions.sql

begin;

create function pg_temp.act_as(p_user uuid, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end $$;

-- Rows changed or returned, or -1 when the database refuses the statement.
create function pg_temp.try(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege or raise_exception or no_data_found then
  return -1;
end $$;

create function pg_temp.check(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;

do $$ begin
  execute format('grant usage on schema %s to authenticated', pg_my_temp_schema()::regnamespace);
end $$;

create temp table ids as select
  gen_random_uuid() as org, gen_random_uuid() as other_org, gen_random_uuid() as owner,
  gen_random_uuid() as admin, gen_random_uuid() as admin2, gen_random_uuid() as office,
  gen_random_uuid() as office2, gen_random_uuid() as tech, gen_random_uuid() as tech2,
  gen_random_uuid() as outsider, gen_random_uuid() as portal;
grant select on ids to authenticated;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'dbp-' || n || '@example.com', 'x', now(), '{}', '{}', now(), now()
from ids, lateral (values (owner,'owner'),(admin,'admin'),(admin2,'admin2'),(office,'office'),
  (office2,'office2'),(tech,'tech'),(tech2,'tech2'),(outsider,'outsider'),(portal,'portal')) v(u, n);

insert into public.organizations (id, name, slug)
select org, 'Permissions Shop', 'dbp-shop' from ids
union all select other_org, 'Other Shop', 'dbp-other' from ids;
insert into public.organization_members (organization_id, user_id, role)
select org, u, r from ids, lateral (values (owner,'owner'),(admin,'admin'),(admin2,'admin'),
  (office,'office'),(office2,'office'),(tech,'tech'),(tech2,'tech')) v(u, r);
insert into public.team_members (id, organization_id, full_name, auth_user_id)
select 'dbp-owner', org, 'Olive Owner', owner from ids
union all select 'dbp-tech', org, 'Terry Tech', tech from ids
union all select 'dbp-other', other_org, 'Other Person', null from ids;
insert into public.customers (id, organization_id, first_name, last_name, auth_user_id)
select 'dbp-cus', org, 'Pat', 'Portal', portal from ids;

-- Views stay read only for app logins, including views added later.
select pg_temp.check('no public view is writable by an app login: ' || coalesce(string_agg(c.relname || ' ' || p, ', '), 'none'), count(*) = 0)
from pg_class c, unnest(array['anon','authenticated']) r, unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p
where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and has_table_privilege(r, c.oid, p);

set local role authenticated;

-- Roster
select pg_temp.act_as(tech) from ids;
select pg_temp.check('tech reads the roster', (select count(*) from public.team_members_visible) = 2);
select pg_temp.check('tech cannot update the roster view', pg_temp.try($q$update public.team_members_visible set full_name = 'x' where id = 'dbp-owner'$q$) = -1);
select pg_temp.check('tech cannot insert through the roster view', pg_temp.try(format($q$insert into public.team_members_visible (id, organization_id, full_name) values ('dbp-new', %L, 'x')$q$, org)) = -1) from ids;
select pg_temp.check('tech cannot delete through the roster view', pg_temp.try($q$delete from public.team_members_visible where id = 'dbp-owner'$q$) = -1);
select pg_temp.act_as(office) from ids;
select pg_temp.check('office reads the roster', (select count(*) from public.team_members_visible) = 2);

-- Workspaces
select pg_temp.act_as(outsider) from ids;
select pg_temp.check('outsider cannot insert into another roster', pg_temp.try(format($q$insert into public.team_members_visible (id, organization_id, full_name) values ('dbp-new', %L, 'x')$q$, other_org)) = -1) from ids;
select pg_temp.check('a workspace cannot be inserted directly', pg_temp.try($q$insert into public.organizations (name, slug) values ('Direct', 'dbp-direct')$q$) = -1);
select pg_temp.try($q$select public.bootstrap_organization('Fresh Shop')$q$);
select pg_temp.check('sign-up still creates a workspace', (select count(*) from public.current_user_org_ids()) = 1);

-- Memberships
select pg_temp.act_as(office) from ids;
select pg_temp.check('office cannot remove an admin', pg_temp.try(format($q$delete from public.organization_members where user_id = %L$q$, admin2)) < 1) from ids;
select pg_temp.check('office cannot remove another office login', pg_temp.try(format($q$delete from public.organization_members where user_id = %L$q$, office2)) < 1) from ids;
select pg_temp.check('office removes a tech', pg_temp.try(format($q$delete from public.organization_members where user_id = %L$q$, tech2)) = 1) from ids;
select pg_temp.act_as(admin) from ids;
select pg_temp.check('admin cannot remove the owner', pg_temp.try(format($q$delete from public.organization_members where user_id = %L$q$, owner)) < 1) from ids;
select pg_temp.check('admin removes an admin', pg_temp.try(format($q$delete from public.organization_members where user_id = %L$q$, admin2)) = 1) from ids;
select pg_temp.act_as(owner) from ids;
select pg_temp.check('owner removes office', pg_temp.try(format($q$delete from public.organization_members where user_id = %L$q$, office2)) = 1) from ids;

-- Two-step sign-in. Before enrolling, a password login works as usual.
select pg_temp.check('invite works without two-step sign-in', pg_temp.try($q$select * from public.create_organization_invite('dbp-a@example.com')$q$) = 1);

reset role;
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
select gen_random_uuid(), u, 'app', 'totp', 'verified', now(), now() from ids, lateral (values (owner), (portal)) v(u);
set local role authenticated;

select pg_temp.act_as(owner, 'aal1') from ids;
select pg_temp.check('password only: no roster', (select count(*) from public.team_members_visible) = 0);
select pg_temp.check('password only: no workspaces', (select count(*) from public.current_user_org_ids()) = 0);
select pg_temp.check('password only: no role', (select public.current_user_org_role(org) from ids) is null);
select pg_temp.check('password only: not office or admin', (select not public.current_user_is_office_or_above(org) and not public.current_user_is_org_admin(org) from ids));
select pg_temp.check('password only: cannot invite', pg_temp.try($q$select * from public.create_organization_invite('dbp-b@example.com')$q$) = -1);
select pg_temp.check('password only: cannot revoke an invite', pg_temp.try($q$select * from public.revoke_organization_invite(null, 'dbp-a@example.com')$q$) = -1);
select pg_temp.act_as(owner, 'aal2') from ids;
select pg_temp.check('with code: roster', (select count(*) from public.team_members_visible) = 2);
select pg_temp.check('with code: can invite', pg_temp.try($q$select * from public.create_organization_invite('dbp-b@example.com')$q$) = 1);
select pg_temp.check('with code: can revoke', pg_temp.try($q$select * from public.revoke_organization_invite(null, 'dbp-a@example.com')$q$) = 1);

select pg_temp.act_as(portal, 'aal1') from ids;
select pg_temp.check('password only: no portal links', (select count(*) from public.get_my_portal_links()) + (select count(*) from public.current_user_portal_customer_ids()) = 0);
select pg_temp.act_as(portal, 'aal2') from ids;
select pg_temp.check('with code: portal links', (select count(*) from public.get_my_portal_links()) = 1 and (select count(*) from public.current_user_portal_customer_ids()) = 1);

reset role;
select pg_temp.check('tables with app policies all require two-step sign-in: ' || coalesce(string_agg(t, ', '), 'none'), count(*) = 0)
from (
  select distinct p.tablename::text as t from pg_policies p
  where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and p.roles && array['authenticated']::name[]
    and not exists (select 1 from pg_policies m where m.schemaname = 'public'
      and m.tablename = p.tablename and m.policyname = 'mfa_required_when_enrolled')
) missing;

rollback;
