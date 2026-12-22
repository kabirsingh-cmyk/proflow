/**
 * Membership change rules mirrored by the organization_members policies.
 * Only an owner can change roles. A member cannot promote themselves.
 * Only an owner can remove the owner.
 */

import type { MembershipRole } from "./permissions.ts";

export function canChangeMembershipRole(actor: MembershipRole | null): boolean {
  return actor === "owner";
}

export function canRemoveMembership(input: {
  actor: MembershipRole | null;
  target: MembershipRole | null;
}): boolean {
  if (input.target === "owner") return input.actor === "owner";
  return (
    input.actor === "owner" ||
    input.actor === "admin" ||
    input.actor === "office"
  );
}

export function membershipRoleChangeError(input: {
  actor: MembershipRole | null;
  actorUserId: string;
  targetUserId: string;
  nextRole: MembershipRole;
}): string | null {
  if (!canChangeMembershipRole(input.actor)) {
    return "Only an owner can change membership roles";
  }
  if (
    input.actorUserId === input.targetUserId &&
    input.nextRole !== "owner"
  ) {
    return "The owner cannot remove their own owner role";
  }
  if (input.actorUserId === input.targetUserId && input.nextRole === "owner") {
    return null;
  }
  return null;
}
