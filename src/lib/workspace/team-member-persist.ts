/**
 * team_members writes that stay compatible with column-level SELECT grants.
 * Authenticated cannot read pay_type, pay_rate_cents, or pay_notes on the
 * base table, so INSERT…ON CONFLICT DO UPDATE cannot include those columns.
 */

import type { MembershipRole } from "@/lib/permissions";
import type { TeamMember } from "@/lib/team";
import { memberToRow } from "@/lib/workspace/mappers";
import {
  expectedVersion,
  rememberVersionStep,
  versionOf,
} from "@/lib/workspace/save-if-unchanged";

const PAY_COLUMNS = ["pay_type", "pay_rate_cents", "pay_notes"] as const;

export type TeamMemberWriteError = { message?: string } | null;

type TeamMembersTable = {
  insert: (
    values: Record<string, unknown> | Record<string, unknown>[],
  ) => PromiseLike<{ error: TeamMemberWriteError }>;
  update: (values: Record<string, unknown>) => {
    eq: (
      column: string,
      value: string,
    ) => {
      eq: (
        column: string,
        value: string,
      ) => {
        eq: (
          column: string,
          value: string | number,
        ) => {
          select: (columns: string) => PromiseLike<{
            data: Array<{ version?: number }> | null;
            error: TeamMemberWriteError;
          }>;
        } & PromiseLike<{ error: TeamMemberWriteError }>;
      } & PromiseLike<{ error: TeamMemberWriteError }>;
    };
  };
  select: (columns: string) => {
    eq: (
      column: string,
      value: string,
    ) => {
      eq: (
        column: string,
        value: string,
      ) => {
        maybeSingle: () => PromiseLike<{
          data: { version?: number } | null;
          error: TeamMemberWriteError;
        }>;
      };
    };
  };
};

export type TeamMembersWriter = {
  from: (table: "team_members") => TeamMembersTable;
};

export type TeamMemberSaveOutcome =
  | { status: "saved"; version: number }
  | { status: "stale"; version: number }
  | { status: "deleted" };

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
  delete row.version;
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

async function readMemberVersion(
  sb: TeamMembersWriter,
  orgId: string,
  memberId: string,
  fallback: number,
): Promise<number> {
  const fresh = await sb
    .from("team_members")
    .select("version")
    .eq("id", memberId)
    .eq("organization_id", orgId)
    .maybeSingle();
  throwWriteError(fresh.error);
  const version = Number(fresh.data?.version);
  return Number.isFinite(version) ? version : fallback;
}

async function writePay(
  sb: TeamMembersWriter,
  orgId: string,
  member: TeamMember,
): Promise<void> {
  const { error } = await sb
    .from("team_members")
    .update({
      pay_type: member.payType,
      pay_rate_cents: member.payRateCents,
      pay_notes: member.payNotes,
    })
    .eq("id", member.id)
    .eq("organization_id", orgId);
  throwWriteError(error);
}

export async function persistTeamMembers(
  sb: TeamMembersWriter,
  orgId: string,
  members: TeamMember[],
  previousMembers: TeamMember[],
  role: MembershipRole | null | undefined,
): Promise<TeamMemberSaveOutcome[]> {
  if (!members.length) return [];

  const previousById = new Map(
    previousMembers.map((member) => [member.id, member]),
  );
  const outcomes: TeamMemberSaveOutcome[] = [];

  for (const member of members) {
    const previous = previousById.get(member.id);
    const row = memberRowWithoutPay(member, orgId);

    if (!previous) {
      const { error } = await sb.from("team_members").insert(row);
      throwWriteError(error);
      let version = 1;
      if (canWriteTeamPay(role) && teamPayChanged(undefined, member)) {
        await writePay(sb, orgId, member);
        const afterPay = await readMemberVersion(sb, orgId, member.id, 2);
        // Pay adds one. A higher version is someone else's write.
        if (afterPay === 2) {
          version = afterPay;
          rememberVersionStep("members", member.id, 1, version);
        }
      }
      outcomes.push({ status: "saved", version });
      continue;
    }

    const loaded = versionOf(member) ?? versionOf(previous) ?? 1;
    const expected = expectedVersion("members", member.id, loaded);
    const updateRow = { ...row };
    delete updateRow.id;
    delete updateRow.organization_id;
    delete updateRow.created_at;
    const { data, error } = await sb
      .from("team_members")
      .update(updateRow)
      .eq("id", member.id)
      .eq("organization_id", orgId)
      .eq("version", expected)
      .select("version");
    throwWriteError(error);

    if (data && data.length > 0) {
      const savedVersion = Number(data[0]?.version ?? expected + 1);
      rememberVersionStep("members", member.id, expected, savedVersion);
      let version = savedVersion;
      if (canWriteTeamPay(role) && teamPayChanged(previous, member)) {
        await writePay(sb, orgId, member);
        const afterPay = await readMemberVersion(
          sb,
          orgId,
          member.id,
          savedVersion + 1,
        );
        // Pay adds one. A higher version is someone else's write.
        if (afterPay === savedVersion + 1) {
          version = afterPay;
          rememberVersionStep("members", member.id, savedVersion, version);
        }
      }
      outcomes.push({ status: "saved", version });
      continue;
    }

    const fresh = await sb
      .from("team_members")
      .select("version")
      .eq("id", member.id)
      .eq("organization_id", orgId)
      .maybeSingle();
    throwWriteError(fresh.error);
    if (!fresh.data) {
      outcomes.push({ status: "deleted" });
      continue;
    }
    outcomes.push({
      status: "stale",
      version: Number(fresh.data.version ?? expected),
    });
  }

  return outcomes;
}
