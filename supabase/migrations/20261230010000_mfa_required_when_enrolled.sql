-- FSM-176 / Kabir #59 follow-up: DB-enforced MFA when the user has a verified factor.
-- Do NOT grant SELECT on auth.mfa_factors to authenticated — read factors only
-- inside SECURITY DEFINER public.mfa_aal_ok() (owner postgres).
--
-- RESTRICTIVE policies AND with existing permissive RLS:
--   - no verified factors → aal1 or aal2 OK
--   - verified factor + aal1 → blocked (0 rows)
--   - verified factor + aal2 → OK
-- service_role bypasses RLS and is unaffected.
--
-- Prod note: the prior inline auth.mfa_factors policy broke (permission denied);
-- this revision is safe for `supabase db reset` and for re-apply after rollback.

create or replace function public.mfa_aal_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (auth.jwt()->>'aal') = 'aal2'
    or not exists (
      select 1
      from auth.mfa_factors f
      where f.user_id = auth.uid()
        and f.status = 'verified'
    );
$$;

alter function public.mfa_aal_ok() owner to postgres;

revoke all on function public.mfa_aal_ok() from public;
grant execute on function public.mfa_aal_ok() to authenticated;

do $$
declare
  r record;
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
    execute format(
      $policy$
      create policy mfa_required_when_enrolled on %I.%I
        as restrictive
        to authenticated
        using ((select public.mfa_aal_ok()))
        with check ((select public.mfa_aal_ok()))
      $policy$,
      r.schemaname,
      r.tablename
    );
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
        using ((select public.mfa_aal_ok()))
        with check ((select public.mfa_aal_ok()))
    $policy$;
  end if;
end $$;

comment on function public.mfa_aal_ok() is
  'True when JWT is aal2, or the user has no verified MFA factors. SECURITY DEFINER reads auth.mfa_factors — do not grant SELECT on that table to authenticated.';

comment on schema public is
  'Jobsflow public schema — MFA restrictive policy mfa_required_when_enrolled via public.mfa_aal_ok() (20261230010000).';
