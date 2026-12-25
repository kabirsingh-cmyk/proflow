export type TeamRemoveResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export type TeamRemoveMember = {
  id: string;
  authUserId: string | null;
  roleId: string | null;
};

/**
 * Remove a roster member. Office-or-above is required before any lookup.
 * The membership role is checked before anything is deleted, and
 * organization_members is touched only after the user-scoped team_members
 * delete returns the removed row. membershipRole must throw if it cannot look
 * the role up; null means the login has no membership.
 */
export async function removeTeamMember(input: {
  officeOrAbove: boolean;
  actorUserId: string;
  memberId: string;
  loadMember: (memberId: string) => Promise<TeamRemoveMember | null>;
  deleteTeamMember: (memberId: string) => Promise<string[]>;
  membershipRole: (userId: string) => Promise<string | null>;
  deleteMembership: (userId: string) => Promise<void>;
}): Promise<TeamRemoveResult> {
  if (!input.officeOrAbove) {
    return {
      ok: false,
      status: 403,
      error: "Only owners, admins, or office can remove team members.",
    };
  }

  const memberId = input.memberId.trim();
  if (!memberId) {
    return { ok: false, status: 400, error: "Member is required." };
  }

  const member = await input.loadMember(memberId);
  if (!member) {
    return { ok: false, status: 404, error: "Member not found." };
  }
  if (member.roleId === "owner") {
    return { ok: false, status: 400, error: "The owner cannot be removed." };
  }

  const authUserId = member.authUserId;
  const role = authUserId ? await input.membershipRole(authUserId) : null;
  if (role === "owner") {
    return { ok: false, status: 400, error: "The owner cannot be removed." };
  }
  if (role === "admin") {
    const actorRole = await input.membershipRole(input.actorUserId);
    if (actorRole !== "owner" && actorRole !== "admin") {
      return {
        ok: false,
        status: 403,
        error: "Only owners and admins can remove an admin.",
      };
    }
  }

  const deletedIds = await input.deleteTeamMember(memberId);
  if (!deletedIds.includes(memberId)) {
    return {
      ok: false,
      status: 403,
      error: "Only owners, admins, or office can remove team members.",
    };
  }

  if (authUserId && role && authUserId !== input.actorUserId) {
    await input.deleteMembership(authUserId);
  }

  return { ok: true };
}

/** Same first owner/admin org that revoke_organization_invite updates. */
export function inviteRevokeOrgMatches(
  requestedOrgId: string,
  firstOwnerAdminOrgId: string | null,
): boolean {
  return Boolean(requestedOrgId) && requestedOrgId === firstOwnerAdminOrgId;
}
