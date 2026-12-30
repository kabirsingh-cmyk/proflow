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
} from "@/lib/team-access-server";
import { membershipAccessForRole } from "@/lib/team-remove";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBodyOrEmpty } from "@/lib/json-body";

export async function POST(request: NextRequest) {
  let body: { orgId?: string; memberId?: string; roleId?: string };
  try {
    body = (await readJsonBodyOrEmpty(request)) as {
      orgId?: string;
      memberId?: string;
      roleId?: string;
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
  const admin = createAdminClient();
  try {
    const actorRole = await membershipRoleFor(admin, scope.orgId, scope.userId);
    if (actorRole !== "owner") {
      return NextResponse.json(
        { ok: false, error: "Only an owner can change membership roles." },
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
    if (!member.authUserId) {
      return NextResponse.json({ ok: true });
    }
    if (member.roleId === "owner" || member.authUserId === scope.userId) {
      return NextResponse.json(
        { ok: false, error: "The owner role cannot be changed here." },
        { status: 400 },
      );
    }

    const nextRole = membershipAccessForRole(body.roleId);
    if (nextRole === "owner") {
      return NextResponse.json(
        { ok: false, error: "The owner role cannot be changed here." },
        { status: 400 },
      );
    }

    const { data, error } = await sb
      .from("organization_members")
      .update({ role: nextRole })
      .eq("organization_id", scope.orgId)
      .eq("user_id", member.authUserId)
      .select("user_id");
    if (error) throw new Error(error.message);
    if (!(data ?? []).some((row) => String(row.user_id) === member.authUserId)) {
      return NextResponse.json(
        { ok: false, error: "Could not update this person's access." },
        { status: 403 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not update role.",
      },
      { status: 500 },
    );
  }
}
