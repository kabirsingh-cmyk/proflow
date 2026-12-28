/**
 * team_members writes that stay compatible with column-level SELECT grants.
 * Authenticated cannot read pay_type, pay_rate_cents, or pay_notes on the
 * base table, so INSERT…ON CONFLICT DO UPDATE cannot include those columns.
 * Reads use the public columns, or team_members_visible when pay is allowed.
 */

import type { MembershipRole } from "@/lib/permissions";
import type { TeamMember } from "@/lib/team";
import { TEAM_MEMBER_PUBLIC_COLUMNS } from "@/lib/team-pay";
import { memberFromRow, memberToRow } from "@/lib/workspace/mappers";
import {
  clearPendingCreate,
  rememberOwnWrite,
  rememberTriedValues,
  rememberUnsentEdit,
  rememberLostWrite,
  saveVersionedFields,
  type VersionedSaveResult,
  isDuplicateWrite,
  pendingCreate,
  rememberPendingCreate,
  rememberServerCopy,
  serverCopy,
  versionOf,
} from "@/lib/workspace/save-if-unchanged";

const PAY_COLUMNS = ["pay_type", "pay_rate_cents", "pay_notes"] as const;

export type TeamMemberWriteError = { code?: string; message?: string } | null;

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
          data: Record<string, unknown> | null;
          error: TeamMemberWriteError;
        }>;
      };
    };
  };
};

export type TeamMembersWriter = {
  from: (table: "team_members" | "team_members_visible") => TeamMembersTable;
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

function memberSaveRow(
  member: TeamMember,
  organizationId: string,
  role: MembershipRole | null | undefined,
): Record<string, unknown> {
  const row = memberRowWithoutPay(member, organizationId);
  if (!canWriteTeamPay(role)) return row;
  return {
    ...row,
    pay_type: member.payType,
    pay_rate_cents: member.payRateCents,
    pay_notes: member.payNotes,
  };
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

async function writePay(
  sb: TeamMembersWriter,
  orgId: string,
  member: TeamMember,
  expected: number,
): Promise<number | null> {
  const { data, error } = await sb
    .from("team_members")
    .update({
      pay_type: member.payType,
      pay_rate_cents: member.payRateCents,
      pay_notes: member.payNotes,
    })
    .eq("id", member.id)
    .eq("organization_id", orgId)
    .eq("version", expected)
    .select("version");
  throwWriteError(error);
  if (!data || data.length === 0) return null;
  return Number(data[0]?.version ?? expected + 1);
}

function memberOutcome(result: VersionedSaveResult, version: number): TeamMemberSaveOutcome {
  if (result.status === "deleted") return { status: "deleted" };
  // A row matched to an earlier add has no version of its own yet.
  if (result.status === "saved") return { status: "saved", version: result.version || version };
  return { status: "stale", version };
}

function memberEdit(
  member: TeamMember,
  previous: TeamMember | undefined,
  orgId: string,
  role: MembershipRole | null | undefined,
) {
  const version = versionOf(member);
  return {
    kind: "members" as const,
    id: member.id,
    version,
    next: memberSaveRow(member, orgId, role),
    screen:
      previous && versionOf(previous) === version
        ? memberSaveRow(previous, orgId, role)
        : undefined,
  };
}

export async function persistTeamMembers(
  sb: TeamMembersWriter,
  orgId: string,
  members: TeamMember[],
  previousMembers: TeamMember[],
  role: MembershipRole | null | undefined,
): Promise<TeamMemberSaveOutcome[]> {
  try {
    return await persistMemberRows(sb, orgId, members, previousMembers, role);
  } catch (error) {
    // The members after the one that failed were never sent.
    const previousById = new Map(previousMembers.map((member) => [member.id, member]));
    for (const member of members) {
      rememberUnsentEdit(memberEdit(member, previousById.get(member.id), orgId, role));
    }
    throw error;
  }
}

async function persistMemberRows(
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
    const { next: row, version, screen } = memberEdit(member, previous, orgId, role);

    const fetchMember = async () => {
      const table = canWriteTeamPay(role) ? "team_members_visible" : "team_members";
      const columns = canWriteTeamPay(role) ? "*" : TEAM_MEMBER_PUBLIC_COLUMNS;
      const fresh = await sb
        .from(table)
        .select(columns)
        .eq("id", member.id)
        .eq("organization_id", orgId)
        .maybeSingle();
      throwWriteError(fresh.error);
      if (!fresh.data) return null;
      const loaded = memberFromRow(fresh.data);
      return {
        ...memberSaveRow(loaded, orgId, role),
        version: versionOf(loaded) ?? 1,
      };
    };
    const writeMember = async (patch: Record<string, unknown>, expected: number) => {
      const { data, error } = await sb
        .from("team_members")
        .update(patch)
        .eq("id", member.id)
        .eq("organization_id", orgId)
        .eq("version", expected)
        .select("version");
      throwWriteError(error);
      if (!data || data.length === 0) return null;
      return Number(data[0]?.version ?? expected + 1);
    };

    if (version == null) {
      const insertRow = memberRowWithoutPay(member, orgId);
      const pendingRow = canWriteTeamPay(role)
        ? { ...insertRow, pay_type: "none", pay_rate_cents: null, pay_notes: "" }
        : insertRow;
      if (!pendingCreate("members", member.id)) {
        // The row may already be saved from this tab, with a later step failed.
        rememberPendingCreate("members", member.id, {
          ...pendingRow,
          ...serverCopy("members", member.id, 1),
        });
      }
      const { error } = await sb.from("team_members").insert(insertRow);
      if (error && !isDuplicateWrite(error)) {
        const landed = await fetchMember();
        if (!landed) throwWriteError(error);
      }
      if (error) {
        const server = await fetchMember();
        const created = pendingCreate("members", member.id);
        clearPendingCreate("members", member.id);
        if (!server || !created) {
          outcomes.push({ status: "stale", version: 1 });
          continue;
        }
        const result = await saveVersionedFields({
          kind: "members",
          id: member.id,
          version: Number(created.version ?? 0),
          base: created,
          next: row,
          screen,
          write: writeMember,
          fetch: fetchMember,
        });
        outcomes.push(memberOutcome(result, Number(server.version ?? 1)));
        continue;
      }
      clearPendingCreate("members", member.id);
      rememberServerCopy("members", member.id, 1, { ...insertRow, version: 1 });
      let savedVersion = 1;
      if (canWriteTeamPay(role) && teamPayChanged(undefined, member)) {
        const pay = {
          pay_type: member.payType,
          pay_rate_cents: member.payRateCents,
          pay_notes: member.payNotes,
        };
        rememberTriedValues("members", member.id, pay);
        let paid: number | null;
        try {
          paid = await writePay(sb, orgId, member, 1);
        } catch (error) {
          rememberLostWrite("members", member.id, {
            expected: 1,
            base: pendingRow,
            changed: pay,
            patch: pay,
          });
          throw error;
        }
        if (paid == null) {
          outcomes.push({ status: "stale", version: 1 });
          continue;
        }
        savedVersion = paid;
        rememberServerCopy("members", member.id, paid, { ...row, version: paid });
        rememberOwnWrite("members", member.id, paid, pay);
      }
      outcomes.push({ status: "saved", version: savedVersion });
      continue;
    }

    if (
      previous &&
      versionOf(previous) === version &&
      !serverCopy("members", member.id, version)
    ) {
      rememberServerCopy(
        "members",
        member.id,
        version,
        memberSaveRow(previous, orgId, role),
      );
    }
    const loaded = serverCopy("members", member.id, version);
    if (!loaded) {
      outcomes.push({ status: "stale", version });
      continue;
    }

    const result = await saveVersionedFields({
      kind: "members",
      id: member.id,
      version,
      base: loaded,
      next: row,
      screen,
      write: writeMember,
      fetch: fetchMember,
    });
    outcomes.push(memberOutcome(result, version));
  }

  return outcomes;
}
