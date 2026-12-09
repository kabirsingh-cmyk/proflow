-- FSM-77: join-by-slug supports office | tech (never admin/owner via public join).
-- Invite path remains the way to grant admin. Default stays tech.

drop function if exists public.join_organization(text);

create or replace function public.join_organization(
  org_slug text,
  p_membership_role text default 'tech'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  target uuid;
  existing uuid;
  user_email text;
  role_mem text;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  role_mem := lower(trim(coalesce(p_membership_role, 'tech')));
  if role_mem not in ('office', 'tech') then
    raise exception 'Join role must be office or tech';
  end if;

  select organization_id into existing
  from public.organization_members
  where user_id = uid
  limit 1;
  if existing is not null then
    return existing;
  end if;

  select id into target
  from public.organizations
  where slug = lower(trim(org_slug))
  limit 1;

  if target is null then
    raise exception 'Workspace not found';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (target, uid, role_mem)
  on conflict (organization_id, user_id) do nothing;

  select email into user_email from auth.users where id = uid;
  if user_email is not null then
    update public.team_members
    set
      auth_user_id = uid,
      status = case when status = 'pending' then 'active' else status end,
      joined_at = coalesce(joined_at, now()),
      updated_at = now()
    where organization_id = target
      and lower(email) = lower(user_email)
      and auth_user_id is null;
  end if;

  return target;
end;
$$;

revoke all on function public.join_organization(text, text) from public;
revoke all on function public.join_organization(text, text) from anon;
grant execute on function public.join_organization(text, text) to authenticated;
