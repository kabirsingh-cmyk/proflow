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
  membershipRoleFor,
  officeOrAbove,
  revokeMemberInvites,
} from "@/lib/team-access-server";
import { deactivateTeamMember } from "@/lib/team-remove";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBodyOrEmpty } from "@/lib/json-body";

export async function POST(request: NextRequest) {
  let body: { orgId?: string; memberId?: string };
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
        error: "Only owners, admins, or office can deactivate team members.",
      },
      { status: 403 },
    );
  }

  const admin = createAdminClient();
  let result: Awaited<ReturnType<typeof deactivateTeamMember>>;
  try {
    result = await deactivateTeamMember({
      officeOrAbove: allowed,
      actorUserId: scope.userId,
      memberId: body.memberId || "",
      loadMember: (memberId) => loadTeamMember(sb, scope.orgId, memberId),
      membershipRole: (userId) => membershipRoleFor(admin, scope.orgId, userId),
      deleteMembership: (userId) => deleteMembershipAsUser(sb, scope.orgId, userId),
      markDeactivated: async (memberId) => {
        const { data, error } = await sb
          .from("team_members")
          .update({ status: "deactivated", updated_at: new Date().toISOString() })
          .eq("organization_id", scope.orgId)
          .eq("id", memberId)
          .select("id");
        if (error) throw new Error(error.message);
        return (data ?? []).map((row) => String(row.id));
      },
      revokeInvites: (member) => revokeMemberInvites(sb, admin, scope.orgId, member),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not deactivate member.",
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
