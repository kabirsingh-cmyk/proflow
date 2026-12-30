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
} from "@/lib/team-access-server";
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
        error: "Only owners, admins, or office can reactivate team members.",
      },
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
    if (member.roleId === "owner") {
      return NextResponse.json(
        { ok: false, error: "The owner cannot be reactivated." },
        { status: 400 },
      );
    }

    if (!member.authUserId) {
      const { data, error } = await sb
        .from("team_members")
        .update({ status: "active", updated_at: new Date().toISOString() })
        .eq("organization_id", scope.orgId)
        .eq("id", member.id)
        .select("id");
      if (error) throw new Error(error.message);
      if (!(data ?? []).some((row) => String(row.id) === member.id)) {
        return NextResponse.json(
          {
            ok: false,
            error: "Only owners, admins, or office can reactivate team members.",
          },
          { status: 403 },
        );
      }
      return NextResponse.json({ ok: true, inviteUrl: null });
    }

    const actorRole = await membershipRoleFor(admin, scope.orgId, scope.userId);
    if (actorRole !== "owner" && actorRole !== "admin") {
      return NextResponse.json(
        { ok: false, error: "Only owners and admins can invite." },
        { status: 403 },
      );
    }
    if (!member.email?.trim()) {
      return NextResponse.json(
        { ok: false, error: "Add an email on this person before sending an invite" },
        { status: 400 },
      );
    }

    const { data, error } = await sb.rpc("create_organization_invite", {
      p_email: member.email.trim().toLowerCase(),
      p_full_name: "",
      p_team_role_id: member.roleId === "owner" ? "admin" : member.roleId,
      p_crew_ids: [],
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
        { ok: false, error: "Invite created but no token returned" },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not reactivate member.",
      },
      { status: 500 },
    );
  }
}
