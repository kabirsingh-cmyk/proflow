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
  revokeMemberInvites,
} from "@/lib/team-access-server";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBodyOrEmpty } from "@/lib/json-body";

export async function POST(request: NextRequest) {
  let body: {
    orgId?: string;
    memberId?: string;
    email?: string;
    roleId?: string;
    fullName?: string;
    crewIds?: string[];
  };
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
  const admin = createAdminClient();
  try {
    const actorRole = await membershipRoleFor(admin, scope.orgId, scope.userId);
    if (actorRole !== "owner" && actorRole !== "admin") {
      return NextResponse.json(
        { ok: false, error: "Only owners and admins can invite." },
        { status: 403 },
      );
    }

    const member = await loadTeamMember(sb, scope.orgId, body.memberId || "");
    if (!member) {
      return NextResponse.json(
        { ok: false, error: "Member not found." },
        { status: 404 },
      );
    }

    const email = (body.email ?? member.email ?? "").trim().toLowerCase();
    const roleId = body.roleId || member.roleId || "crew_standard";
    if (!email.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Valid email is required" },
        { status: 400 },
      );
    }

    await revokeMemberInvites(sb, admin, scope.orgId, {
      ...member,
      email,
    });

    const { data, error } = await sb.rpc("create_organization_invite", {
      p_email: email,
      p_full_name: (body.fullName ?? "").trim(),
      p_team_role_id: roleId === "owner" ? "admin" : roleId,
      p_crew_ids: Array.isArray(body.crewIds) ? body.crewIds : [],
      p_team_member_id: member.id,
    });
    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message || "Could not create invite" },
        { status: 400 },
      );
    }
    const row = Array.isArray(data) ? data[0] : data;
    const token =
      row && typeof row === "object" && typeof (row as { token?: unknown }).token === "string"
        ? (row as { token: string }).token
        : null;
    if (!token) {
      return NextResponse.json(
        { ok: false, error: "Could not create a new invite." },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not replace invite.",
      },
      { status: 500 },
    );
  }
}
