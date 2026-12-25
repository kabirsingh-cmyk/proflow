-- Prove app logins can read but not write the Stripe connection, and that the
-- server still can.
-- Run after 20270127010000_stripe_connections_server_writes.sql. Rolls back.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stripe_connections_server_writes.sql

begin;

-- Rows changed or returned, or -1 when the database refuses the statement.
create function pg_temp.try(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then
  return -1;
end $$;

create function pg_temp.check(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;

do $$ begin
  execute format('grant usage on schema %s to authenticated, service_role', pg_my_temp_schema()::regnamespace);
end $$;

create temp table ids as select gen_random_uuid() as org, gen_random_uuid() as new_org,
  gen_random_uuid() as owner, gen_random_uuid() as office, gen_random_uuid() as tech;
grant select on ids to authenticated, service_role;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'scw-' || n || '@example.com', 'x', now(), '{}', '{}', now(), now()
from ids, lateral (values (owner,'owner'),(office,'office'),(tech,'tech')) v(u, n);
insert into public.organizations (id, name, slug)
select org, 'Stripe Shop', 'scw-shop' from ids union all select new_org, 'New Shop', 'scw-new' from ids;
insert into public.organization_members (organization_id, user_id, role)
select o, u, r from ids, lateral (values (org,owner,'owner'),(org,office,'office'),(org,tech,'tech'),
  (new_org,owner,'owner'),(new_org,office,'office')) v(o, u, r);
insert into public.stripe_connections (organization_id, stripe_account_id) select org, 'acct_scw' from ids;

do $$
declare
  who text;
  person uuid;
  shop uuid := (select org from ids);
  fresh uuid := (select new_org from ids);
begin
  foreach who in array array['owner', 'office', 'tech'] loop
    execute format('select %I from ids', who) into person;
    perform set_config('request.jwt.claims',
      json_build_object('sub', person, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    set local role authenticated;
    perform pg_temp.check(who || ' reads the connection only if office or above',
      (select count(*) from public.stripe_connections) = case who when 'tech' then 0 else 1 end);
    perform pg_temp.check(who || ' cannot update it',
      pg_temp.try(format('update public.stripe_connections set stripe_account_id = ''acct_x'' where organization_id = %L', shop)) = -1);
    perform pg_temp.check(who || ' cannot insert one',
      pg_temp.try(format('insert into public.stripe_connections (organization_id, stripe_account_id) values (%L, ''acct_y'')', fresh)) = -1);
    perform pg_temp.check(who || ' cannot delete it',
      pg_temp.try(format('delete from public.stripe_connections where organization_id = %L', shop)) = -1);
    perform pg_temp.check(who || ' cannot truncate it', pg_temp.try('truncate public.stripe_connections') = -1);
    reset role;
  end loop;

  set local role service_role;
  perform pg_temp.check('the server still writes it',
    pg_temp.try(format('update public.stripe_connections set charges_enabled = true where organization_id = %L', shop)) = 1);
  reset role;
end $$;

select public.assert_billing_write_policies();
select pg_temp.check('billing write policies are still complete', true);

rollback;
