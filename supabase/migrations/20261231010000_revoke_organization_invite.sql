-- Owner/admin revoke of open organization invites (sets revoked_at).
-- Clients have no UPDATE policy on organization_invites — revoke via this RPC.

create or replace function public.revoke_organization_invite(
  p_team_member_id text default null,
  p_email text default null
)
returns table (
  revoked_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  org uuid;
  email_norm text;
  n integer := 0;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select m.organization_id
    into org
  from public.organization_members m
  where m.user_id = uid
    and m.role in ('owner', 'admin')
  order by m.created_at asc
  limit 1;

  if org is null then
    raise exception 'Only owners and admins can revoke invites';
  end if;

  email_norm := lower(trim(coalesce(p_email, '')));
  if (p_team_member_id is null or trim(p_team_member_id) = '')
     and (email_norm is null or email_norm = '') then
    raise exception 'team_member_id or email is required';
  end if;

  update public.organization_invites i
  set revoked_at = now()
  where i.organization_id = org
    and i.accepted_at is null
    and i.revoked_at is null
    and (
      (
        p_team_member_id is not null
        and trim(p_team_member_id) <> ''
        and i.team_member_id = trim(p_team_member_id)
      )
      or (
        email_norm <> ''
        and lower(i.email) = email_norm
      )
    );

  get diagnostics n = row_count;
  revoked_count := n;
  return next;
end;
$$;

revoke all on function public.revoke_organization_invite(text, text) from public;
revoke all on function public.revoke_organization_invite(text, text) from anon;
grant execute on function public.revoke_organization_invite(text, text) to authenticated;
