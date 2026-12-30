import { NextResponse, type NextRequest } from "next/server";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  loadTeamMember,
  membershipRoleFor,
  officeOrAbove,
  revokeMemberInvites,
} from "@/lib/team-access-server";
import { membershipAccessForRole } from "@/lib/team-remove";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBodyOrEmpty } from "@/lib/json-body";

export async function POST(request: NextRequest) {
  let body: { orgId?: string; memberId?: string; email?: string; roleId?: string };
  try {
    body = (await readJsonBodyOrEmpty(request)) as typeof body;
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
      { ok: false, error: "Only owners, admins, or office can update team members." },
      { status: 403 },
    );
  }

  const admin = createAdminClient();
  try {
    const member = await loadTeamMember(sb, scope.orgId, body.memberId || "");
    if (!member) {
      return NextResponse.json(
        { ok: false, error: "Member not found." },
        { status: 404 },
      );
    }
    if (member.status !== "deactivated" || !member.authUserId) {
      return NextResponse.json(
        { ok: false, error: "This person is not waiting to be reactivated." },
        { status: 400 },
      );
    }

    const nextRole = body.roleId || member.roleId || "crew_standard";
    if (
      membershipAccessForRole(member.roleId) !== membershipAccessForRole(nextRole)
    ) {
      const actorRole = await membershipRoleFor(admin, scope.orgId, scope.userId);
      if (actorRole !== "owner") {
        return NextResponse.json(
          { ok: false, error: "Only an owner can change membership roles." },
          { status: 403 },
        );
      }
    }

    await revokeMemberInvites(sb, admin, scope.orgId, member);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not update this person.",
      },
      { status: 500 },
    );
  }
}
