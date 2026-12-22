/**
 * team_members writes that stay compatible with column-level SELECT grants.
 * Authenticated cannot read pay_type, pay_rate_cents, or pay_notes on the
 * base table, so INSERT…ON CONFLICT DO UPDATE cannot include those columns.
 */

import type { MembershipRole } from "@/lib/permissions";
import type { TeamMember } from "@/lib/team";
import { memberToRow } from "@/lib/workspace/mappers";

const PAY_COLUMNS = ["pay_type", "pay_rate_cents", "pay_notes"] as const;

export type TeamMemberWriteError = { message?: string } | null;

type TeamMembersTable = {
  upsert: (
    values: Record<string, unknown> | Record<string, unknown>[],
    options: { onConflict: string },
  ) => PromiseLike<{ error: TeamMemberWriteError }>;
  update: (values: Record<string, unknown>) => {
    eq: (
      column: string,
      value: string,
    ) => {
      eq: (
        column: string,
        value: string,
      ) => PromiseLike<{ error: TeamMemberWriteError }>;
    };
  };
};

export type TeamMembersWriter = {
  from: (table: "team_members") => TeamMembersTable;
};

export function canWriteTeamPay(
  role: MembershipRole | null | undefined,
): boolean {
  return role === "owner" || role === "admin" || role === "office";
}

export function memberRowWithoutPay(
  member: TeamMember,
  organizationId: string,
): Record<string, unknown> {
  const row = { ...memberToRow(member, organizationId) };
  for (const column of PAY_COLUMNS) {
    delete row[column];
  }
  return row;
}

export function teamPayChanged(
  previous: TeamMember | undefined,
  next: TeamMember,
): boolean {
  if (!previous) return true;
  return (
    previous.payType !== next.payType ||
    previous.payRateCents !== next.payRateCents ||
    previous.payNotes !== next.payNotes
  );
}

function throwWriteError(error: TeamMemberWriteError): void {
  if (error) throw error;
}

export async function persistTeamMembers(
  sb: TeamMembersWriter,
  orgId: string,
  members: TeamMember[],
  previousMembers: TeamMember[],
  role: MembershipRole | null | undefined,
): Promise<void> {
  if (!members.length) return;

  const rows = members.map((member) => memberRowWithoutPay(member, orgId));
  const payload = rows.length === 1 ? rows[0] : rows;
  const { error } = await sb
    .from("team_members")
    .upsert(payload, { onConflict: "id" });
  throwWriteError(error);

  if (!canWriteTeamPay(role)) return;

  const previousById = new Map(
    previousMembers.map((member) => [member.id, member]),
  );
  for (const member of members) {
    if (!teamPayChanged(previousById.get(member.id), member)) continue;
    const { error: payError } = await sb
      .from("team_members")
      .update({
        pay_type: member.payType,
        pay_rate_cents: member.payRateCents,
        pay_notes: member.payNotes,
      })
      .eq("id", member.id)
      .eq("organization_id", orgId);
    throwWriteError(payError);
  }
}
