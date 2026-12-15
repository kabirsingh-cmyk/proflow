-- Local check for public.mfa_aal_ok() + RESTRICTIVE MFA policies.
-- Run after: supabase start && supabase db reset
--
--   npx supabase db query -f supabase/tests/mfa_aal_ok_local_check.sql
--
-- Expect NOTICE: PASS privilege, PASS A, PASS B, PASS C.
-- Do NOT grant SELECT on auth.mfa_factors to authenticated.

do $$
declare
  v_uid uuid := gen_random_uuid();
  v_org uuid := gen_random_uuid();
  v_count bigint;
  v_priv boolean;
begin
  if to_regprocedure('public.mfa_aal_ok()') is null then
    raise exception 'public.mfa_aal_ok() missing — migration not applied';
  end if;

  select has_table_privilege('authenticated', 'auth.mfa_factors', 'select') into v_priv;
  if coalesce(v_priv, false) then
    raise exception 'FAIL: authenticated must NOT have SELECT on auth.mfa_factors';
  end if;
  raise notice 'PASS privilege: authenticated has no SELECT on auth.mfa_factors';

  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) values (
    v_uid,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'mfa-aal-ok-check@example.com',
    crypt('check-only-not-a-login', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  );

  insert into public.organizations (id, name, slug)
  values (v_org, 'MFA AAL Check Org', 'mfa-aal-ok-check-' || substr(replace(v_uid::text, '-', ''), 1, 12));

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org, v_uid, 'owner');

  insert into public.customers (id, organization_id, company_name)
  values ('mfa-aal-ok-cust-' || substr(replace(v_uid::text, '-', ''), 1, 8), v_org, 'MFA AAL Check Customer');

  -- A) authenticated, no factors, aal1 → rows
  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', v_uid::text,
      'role', 'authenticated',
      'aal', 'aal1'
    )::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.aal', 'aal1', true);

  set local role authenticated;
  select count(*) into v_count from public.customers;
  reset role;
  if v_count < 1 then
    raise exception 'FAIL A: expected customers rows with no factors at aal1, got %', v_count;
  end if;
  raise notice 'PASS A: no factors + aal1 → customers count=%', v_count;

  -- B) verified factor + aal1 → 0
  insert into auth.mfa_factors (
    id, user_id, friendly_name, factor_type, status, created_at, updated_at
  ) values (
    gen_random_uuid(), v_uid, 'check-totp', 'totp', 'verified', now(), now()
  );

  set local role authenticated;
  select count(*) into v_count from public.customers;
  reset role;
  if v_count <> 0 then
    raise exception 'FAIL B: expected 0 customers with verified factor at aal1, got %', v_count;
  end if;
  raise notice 'PASS B: verified factor + aal1 → customers count=0';

  -- C) verified factor + aal2 → rows
  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', v_uid::text,
      'role', 'authenticated',
      'aal', 'aal2'
    )::text,
    true
  );
  perform set_config('request.jwt.claim.aal', 'aal2', true);

  set local role authenticated;
  select count(*) into v_count from public.customers;
  reset role;
  if v_count < 1 then
    raise exception 'FAIL C: expected customers rows with verified factor at aal2, got %', v_count;
  end if;
  raise notice 'PASS C: verified factor + aal2 → customers count=%', v_count;

  delete from auth.mfa_factors where user_id = v_uid;
  delete from public.customers where organization_id = v_org;
  delete from public.organization_members where organization_id = v_org;
  delete from public.organizations where id = v_org;
  delete from auth.users where id = v_uid;
end $$;
