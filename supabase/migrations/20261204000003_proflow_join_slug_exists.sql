-- Public join-code probe so signup can fail fast before creating an account.
create or replace function public.workspace_slug_exists(org_slug text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.organizations
    where slug = lower(trim(org_slug))
  );
$$;

revoke all on function public.workspace_slug_exists(text) from public;
grant execute on function public.workspace_slug_exists(text) to anon, authenticated;
