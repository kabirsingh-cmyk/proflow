-- FSM-176 / Kabir #59: DB-enforced MFA when the user has a verified factor.
-- RESTRICTIVE policies AND with existing permissive RLS — aal1 sessions on
-- MFA-enrolled users get zero rows; users without 2FA stay on aal1/aal2.
-- service_role bypasses RLS and is unaffected.
--
-- Kabir applies this on hosted Proflow Supabase by hand before merge.
-- Safe to apply first (before app deploy): only tightens enrolled-MFA users.
--
-- Manual check after apply (aal1 JWT for a user with verified TOTP):
--   select count(*) from public.customers;  -- expect 0

do $$
declare
  r record;
  policy_sql text;
begin
  for r in
    select n.nspname as schemaname, c.relname as tablename
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and c.relrowsecurity = true
      and n.nspname = 'public'
  loop
    execute format(
      'drop policy if exists mfa_required_when_enrolled on %I.%I',
      r.schemaname,
      r.tablename
    );

    policy_sql := format(
      $policy$
      create policy mfa_required_when_enrolled on %I.%I
        as restrictive
        to authenticated
        using (
          array[(select auth.jwt()->>'aal')] <@ (
            select case
              when count(id) > 0 then array['aal2']
              else array['aal1', 'aal2']
            end
            from auth.mfa_factors
            where user_id = (select auth.uid())
              and status = 'verified'
          )
        )
        with check (
          array[(select auth.jwt()->>'aal')] <@ (
            select case
              when count(id) > 0 then array['aal2']
              else array['aal1', 'aal2']
            end
            from auth.mfa_factors
            where user_id = (select auth.uid())
              and status = 'verified'
          )
        )
      $policy$,
      r.schemaname,
      r.tablename
    );
    execute policy_sql;
  end loop;
end $$;

-- Visit photos / invoice PDFs live in storage.objects (RLS already on).
do $$
begin
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage'
      and c.relname = 'objects'
      and c.relrowsecurity = true
  ) then
    execute 'drop policy if exists mfa_required_when_enrolled on storage.objects';
    execute $policy$
      create policy mfa_required_when_enrolled on storage.objects
        as restrictive
        to authenticated
        using (
          array[(select auth.jwt()->>'aal')] <@ (
            select case
              when count(id) > 0 then array['aal2']
              else array['aal1', 'aal2']
            end
            from auth.mfa_factors
            where user_id = (select auth.uid())
              and status = 'verified'
          )
        )
        with check (
          array[(select auth.jwt()->>'aal')] <@ (
            select case
              when count(id) > 0 then array['aal2']
              else array['aal1', 'aal2']
            end
            from auth.mfa_factors
            where user_id = (select auth.uid())
              and status = 'verified'
          )
        )
    $policy$;
  end if;
end $$;

comment on schema public is
  'Jobsflow public schema — MFA restrictive policy mfa_required_when_enrolled applied to all RLS tables (20261230010000).';
