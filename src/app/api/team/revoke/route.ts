import { NextResponse, type NextRequest } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { createClient } from "@/lib/supabase/server";

/** Revoke an open invite, then re-sync seats on the server. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    orgId?: string;
    teamMemberId?: string;
    email?: string;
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

  const sb = await createClient();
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
