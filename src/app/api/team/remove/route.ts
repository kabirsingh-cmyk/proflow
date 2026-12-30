import { NextResponse, type NextRequest } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  deleteMembershipAsUser,
  loadTeamMember,
  memberHasTimesheetEntries,
  membershipRoleFor,
  officeOrAbove,
  revokeMemberInvites,
} from "@/lib/team-access-server";
import { removeTeamMember } from "@/lib/team-remove";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Remove a roster member. Office or above only. Ends access first, then
 * deletes the roster row, then re-syncs subscription seats on the server.
 */
export async function POST(request: NextRequest) {
  let body: {
    orgId?: string;
    memberId?: string;
  };
  try {
    body = (await readJsonBodyOrEmpty(request)) as {
      orgId?: string;
      memberId?: string;
    };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }
  const scope = await resolveMemberBillingScope(
    body.orgId || billingOrgHint(request),
  );
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, error: scope.error, code: scope.code },
      { status: scope.status },
    );
  }

  const sb = await createClient();
  let allowed = false;
  try {
    allowed = await officeOrAbove(sb, scope.orgId);
  } catch {
    allowed = false;
  }
  if (!allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "Only owners, admins, or office can remove team members.",
      },
      { status: 403 },
    );
  }

  const admin = createAdminClient();
  let result: Awaited<ReturnType<typeof removeTeamMember>>;
  try {
    result = await removeTeamMember({
      officeOrAbove: allowed,
      actorUserId: scope.userId,
      memberId: body.memberId || "",
      loadMember: (memberId) => loadTeamMember(sb, scope.orgId, memberId),
      deleteTeamMember: async (memberId) => {
        const { data, error } = await sb
          .from("team_members")
          .delete()
          .eq("organization_id", scope.orgId)
          .eq("id", memberId)
          .select("id");
        if (error) throw new Error(error.message);
        return (data ?? []).map((row) => String(row.id));
      },
      membershipRole: (userId) => membershipRoleFor(admin, scope.orgId, userId),
      deleteMembership: (userId) => deleteMembershipAsUser(sb, scope.orgId, userId),
      hasTimesheetEntries: (memberId) =>
        memberHasTimesheetEntries(sb, admin, scope.orgId, memberId),
      revokeInvites: (member) => revokeMemberInvites(sb, admin, scope.orgId, member),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not remove member.",
      },
      { status: 500 },
    );
  }

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status },
    );
  }

  await syncSeatsAfterMembershipChange(scope.orgId);
  return NextResponse.json({ ok: true });
}
