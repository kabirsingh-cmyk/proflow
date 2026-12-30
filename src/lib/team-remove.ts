export type TeamRemoveResult =
  | { ok: true; inviteUrl?: string | null }
  | { ok: false; status: number; error: string };

export type TeamRemoveMember = {
  id: string;
  authUserId: string | null;
  roleId: string | null;
  email?: string | null;
  status?: string | null;
};

export const HOURS_ON_RECORD_ERROR =
  "This person has hours on record. Deactivate them instead.";

export const ACCESS_OFF_MESSAGE =
  "Your access to this shop is turned off. Ask the owner.";

export function membershipAccessForRole(
  roleId: string | null | undefined,
): "owner" | "admin" | "office" | "tech" {
  if (roleId === "owner") return "owner";
  if (roleId === "admin") return "admin";
  if (roleId === "manager") return "office";
  return "tech";
}

type TeamActorInput = {
  officeOrAbove: boolean;
  actorUserId: string;
  memberId: string;
  loadMember: (memberId: string) => Promise<TeamRemoveMember | null>;
  membershipRole: (userId: string) => Promise<string | null>;
};

async function loadManagedMember(
  input: TeamActorInput,
  action: "remove" | "deactivate",
): Promise<
  | { ok: true; member: TeamRemoveMember; authUserId: string | null; role: string | null }
  | { ok: false; status: number; error: string }
> {
  if (!input.officeOrAbove) {
    return {
      ok: false,
      status: 403,
      error:
        action === "remove"
          ? "Only owners, admins, or office can remove team members."
          : "Only owners, admins, or office can deactivate team members.",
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
    return {
      ok: false,
      status: 400,
      error:
        action === "remove"
          ? "The owner cannot be removed."
          : "The owner cannot be deactivated.",
    };
  }

  const authUserId = member.authUserId;
  const role = authUserId ? await input.membershipRole(authUserId) : null;
  if (role === "owner") {
    return {
      ok: false,
      status: 400,
      error:
        action === "remove"
          ? "The owner cannot be removed."
          : "The owner cannot be deactivated.",
    };
  }
  if (role === "admin" || role === "office") {
    const actorRole = await input.membershipRole(input.actorUserId);
    if (role === "admin" && actorRole !== "owner" && actorRole !== "admin") {
      return {
        ok: false,
        status: 403,
        error:
          action === "remove"
            ? "Only owners and admins can remove an admin."
            : "Only owners and admins can deactivate an admin.",
      };
    }
    if (role === "office" && actorRole !== "owner" && actorRole !== "admin") {
      return {
        ok: false,
        status: 403,
        error:
          action === "remove"
            ? "Only owners and admins can remove office staff."
            : "Only owners and admins can deactivate office staff.",
      };
    }
  }

  return { ok: true, member, authUserId, role };
}

async function endAccess(input: {
  actorUserId: string;
  authUserId: string | null;
  role: string | null;
  deleteMembership: (userId: string) => Promise<string[] | void>;
}): Promise<TeamRemoveResult | null> {
  if (!input.authUserId || !input.role || input.authUserId === input.actorUserId) {
    return null;
  }
  const deleted = await input.deleteMembership(input.authUserId);
  if (Array.isArray(deleted) && !deleted.includes(input.authUserId)) {
    return {
      ok: false,
      status: 403,
      error: "Could not end this person's access.",
    };
  }
  return null;
}

/**
 * Remove a roster member. Office-or-above is required before any lookup.
 * Access ends before the roster row is deleted so a failure can be retried.
 * membershipRole must throw if it cannot look the role up; null means the
 * login has no membership.
 */
export async function removeTeamMember(input: {
  officeOrAbove: boolean;
  actorUserId: string;
  memberId: string;
  loadMember: (memberId: string) => Promise<TeamRemoveMember | null>;
  deleteTeamMember: (memberId: string) => Promise<string[]>;
  membershipRole: (userId: string) => Promise<string | null>;
  deleteMembership: (userId: string) => Promise<string[] | void>;
  hasTimesheetEntries?: (memberId: string) => Promise<boolean>;
  revokeInvites?: (member: TeamRemoveMember) => Promise<void>;
}): Promise<TeamRemoveResult> {
  const loaded = await loadManagedMember(input, "remove");
  if (!loaded.ok) return loaded;

  if (input.hasTimesheetEntries && (await input.hasTimesheetEntries(loaded.member.id))) {
    return { ok: false, status: 409, error: HOURS_ON_RECORD_ERROR };
  }

  if (input.revokeInvites) {
    await input.revokeInvites(loaded.member);
  }

  const accessError = await endAccess({
    actorUserId: input.actorUserId,
    authUserId: loaded.authUserId,
    role: loaded.role,
    deleteMembership: input.deleteMembership,
  });
  if (accessError) return accessError;

  const deletedIds = await input.deleteTeamMember(loaded.member.id);
  if (!deletedIds.includes(loaded.member.id)) {
    return {
      ok: false,
      status: 403,
      error: "Only owners, admins, or office can remove team members.",
    };
  }

  return { ok: true };
}

/** Deactivate a roster member with the same permission checks as remove. */
export async function deactivateTeamMember(input: {
  officeOrAbove: boolean;
  actorUserId: string;
  memberId: string;
  loadMember: (memberId: string) => Promise<TeamRemoveMember | null>;
  membershipRole: (userId: string) => Promise<string | null>;
  deleteMembership: (userId: string) => Promise<string[] | void>;
  markDeactivated: (memberId: string) => Promise<string[]>;
  revokeInvites?: (member: TeamRemoveMember) => Promise<void>;
}): Promise<TeamRemoveResult> {
  const loaded = await loadManagedMember(input, "deactivate");
  if (!loaded.ok) return loaded;

  if (input.revokeInvites) {
    await input.revokeInvites(loaded.member);
  }

  const accessError = await endAccess({
    actorUserId: input.actorUserId,
    authUserId: loaded.authUserId,
    role: loaded.role,
    deleteMembership: input.deleteMembership,
  });
  if (accessError) return accessError;

  const updatedIds = await input.markDeactivated(loaded.member.id);
  if (!updatedIds.includes(loaded.member.id)) {
    return {
      ok: false,
      status: 403,
      error: "Only owners, admins, or office can deactivate team members.",
    };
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
