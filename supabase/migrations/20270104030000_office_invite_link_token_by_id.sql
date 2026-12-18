-- Invite-id lookup for office invite tokens.
--
-- PR #204 adds office_invite_link_token(p_member_id, p_email) and stops
-- ordinary members from selecting organization_invites.token. That function
-- cannot look up a token by invite id. This overload returns the token for
-- one open invite when the caller is office or above. It does not revoke
-- the token column; that restriction stays on PR #204.

create or replace function public.office_invite_link_token(p_invite_id uuid)
returns table (
  token text,
  membership_role text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_invite_id is null then
    return;
  end if;

  return query
  select i.token, i.membership_role, i.expires_at
  from public.organization_invites i
  where i.id = p_invite_id
    and public.current_user_is_office_or_above(i.organization_id)
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  limit 1;
end;
$$;

revoke all on function public.office_invite_link_token(uuid) from public, anon;
grant execute on function public.office_invite_link_token(uuid) to authenticated;
