-- FSM-76 production data path:
-- 1) Reaffirm membership rows only via SECURITY DEFINER bootstrap/join/invite.
-- 2) No direct INSERT policy on organization_members (closes self-join hole).
-- Invite email UX + role RLS matrix remain FSM-77.

drop policy if exists organization_members_insert on public.organization_members;

comment on table public.organization_members is
  'Org membership. Rows are created only by SECURITY DEFINER RPCs '
  '(bootstrap_organization, join_organization, accept_organization_invite). '
  'No authenticated INSERT policy — prevents self-join by org UUID.';
