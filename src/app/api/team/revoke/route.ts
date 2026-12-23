import { NextResponse, type NextRequest } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { createClient } from "@/lib/supabase/server";
import { inviteRevokeOrgMatches } from "@/lib/team-remove";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/** Revoke an open invite, then re-sync seats on the server. */
export async function POST(request: NextRequest) {
  let body: {
    orgId?: string;
    teamMemberId?: string;
    email?: string;
  };
  try {
    body = (await readJsonBodyOrEmpty(request)) as {
    orgId?: string;
    teamMemberId?: string;
    email?: string;
  };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {} as {
    orgId?: string;
    teamMemberId?: string;
    email?: string;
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
  const { data: userData } = await sb.auth.getUser();
  const { data: firstManaged } = await sb
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userData.user?.id ?? scope.userId)
    .in("role", ["owner", "admin"])
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const firstManagedOrgId = firstManaged?.organization_id
    ? String(firstManaged.organization_id)
    : null;
  if (!inviteRevokeOrgMatches(scope.orgId, firstManagedOrgId)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Invite revoke must use the workspace this account manages.",
      },
      { status: 403 },
    );
  }

  const { error } = await sb.rpc("revoke_organization_invite", {
    p_team_member_id: body.teamMemberId?.trim() || null,
    p_email: body.email?.trim().toLowerCase() || null,
  });
  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message || "Could not revoke invite" },
      { status: 400 },
    );
  }

  await syncSeatsAfterMembershipChange(scope.orgId);
  return NextResponse.json({ ok: true });
}
