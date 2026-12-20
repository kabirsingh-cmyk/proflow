import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { STRIPE_ORG_HEADER } from "@/lib/stripe/constants";

/** Org Held / Retention still to bill for the active workspace. */
export async function GET(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, message: "Sign in to a workspace first" }, { status: 503 });
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return NextResponse.json({ ok: false, message: "Sign in first" }, { status: 401 });
  }

  const url = new URL(request.url);
  const requestedOrg =
    url.searchParams.get("organizationId")?.trim() ||
    request.headers.get(STRIPE_ORG_HEADER)?.trim() ||
    "";

  const { data: memberships, error: membershipError } = await sb
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userData.user.id);
  if (membershipError) {
    return NextResponse.json({ ok: false, message: membershipError.message }, { status: 500 });
  }
  const orgIds = (memberships ?? [])
    .map((row) => (typeof row.organization_id === "string" ? row.organization_id : ""))
    .filter(Boolean);
  const orgId = requestedOrg || (orgIds.length === 1 ? orgIds[0]! : "");
  if (!orgId || !orgIds.includes(orgId)) {
    return NextResponse.json(
      { ok: false, message: "Active organization is required" },
      { status: requestedOrg ? 404 : 400 },
    );
  }

  const { data, error } = await sb.rpc("org_retention_still_to_bill", { p_org: orgId });
  if (error) {
    return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, summary: data });
}
