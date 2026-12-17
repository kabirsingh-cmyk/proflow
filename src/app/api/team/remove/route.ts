import { NextResponse, type NextRequest } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Remove a roster member. If they had joined, drop organization_members too,
 * then re-sync subscription seats on the server.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    orgId?: string;
    memberId?: string;
  };
  const scope = await resolveMemberBillingScope(
    body.orgId || billingOrgHint(request),
  );
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, error: scope.error, code: scope.code },
      { status: scope.status },
    );
  }

  const memberId = body.memberId?.trim() || "";
  if (!memberId) {
    return NextResponse.json(
      { ok: false, error: "Member is required." },
      { status: 400 },
    );
  }

  const sb = await createClient();
  const { data: member, error: memberError } = await sb
    .from("team_members")
    .select("id, auth_user_id, role_id")
    .eq("organization_id", scope.orgId)
    .eq("id", memberId)
    .maybeSingle();
  if (memberError) {
    return NextResponse.json(
      { ok: false, error: memberError.message },
      { status: 500 },
    );
  }
  if (!member) {
    return NextResponse.json(
      { ok: false, error: "Member not found." },
      { status: 404 },
    );
  }
  if (member.role_id === "owner") {
    return NextResponse.json(
      { ok: false, error: "The owner cannot be removed." },
      { status: 400 },
    );
  }

  const { error: deleteError } = await sb
    .from("team_members")
    .delete()
    .eq("organization_id", scope.orgId)
    .eq("id", memberId);
  if (deleteError) {
    return NextResponse.json(
      { ok: false, error: deleteError.message },
      { status: 500 },
    );
  }

  const authUserId =
    typeof member.auth_user_id === "string" ? member.auth_user_id : null;
  if (authUserId && authUserId !== scope.userId) {
    const admin = createAdminClient();
    if (admin) {
      const { data: membership } = await admin
        .from("organization_members")
        .select("role")
        .eq("organization_id", scope.orgId)
        .eq("user_id", authUserId)
        .maybeSingle();
      if (membership && membership.role !== "owner") {
        const { error: membershipError } = await admin
          .from("organization_members")
          .delete()
          .eq("organization_id", scope.orgId)
          .eq("user_id", authUserId);
        if (membershipError) {
          return NextResponse.json(
            { ok: false, error: membershipError.message },
            { status: 500 },
          );
        }
      }
    }
  }

  await syncSeatsAfterMembershipChange(scope.orgId);
  return NextResponse.json({ ok: true });
}
