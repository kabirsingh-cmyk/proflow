import { NextResponse, type NextRequest } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { removeTeamMember } from "@/lib/team-remove";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Remove a roster member. Office or above only. If they had joined, drop
 * organization_members too, then re-sync subscription seats on the server.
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
    body = {} as {
    orgId?: string;
    memberId?: string;
  };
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
  const { data: allowed, error: roleError } = await sb.rpc(
    "current_user_is_office_or_above",
    { p_org: scope.orgId },
  );
  if (roleError || allowed !== true) {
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
      officeOrAbove: allowed === true,
      actorUserId: scope.userId,
      memberId: body.memberId || "",
      loadMember: async (memberId) => {
        const { data, error } = await sb
          .from("team_members")
          .select("id, auth_user_id, role_id")
          .eq("organization_id", scope.orgId)
          .eq("id", memberId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return null;
        return {
          id: String(data.id),
          authUserId:
            typeof data.auth_user_id === "string" ? data.auth_user_id : null,
          roleId: typeof data.role_id === "string" ? data.role_id : null,
        };
      },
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
      membershipRole: async (userId) => {
        if (!admin) throw new Error("Could not check this member's role.");
        const { data, error } = await admin
          .from("organization_members")
          .select("role")
          .eq("organization_id", scope.orgId)
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return typeof data?.role === "string" ? data.role : null;
      },
      deleteMembership: async (userId) => {
        if (!admin) return;
        const { error } = await admin
          .from("organization_members")
          .delete()
          .eq("organization_id", scope.orgId)
          .eq("user_id", userId);
        if (error) throw new Error(error.message);
      },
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
