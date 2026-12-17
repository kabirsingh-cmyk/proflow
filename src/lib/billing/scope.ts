import { NextResponse, type NextRequest } from "next/server";
import { resolveStripeScope, type ScopeResult } from "@/lib/stripe/connection";
import { STRIPE_ORG_HEADER } from "@/lib/stripe/constants";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export function billingOrgHint(request: NextRequest): string | null {
  return (
    request.headers.get(STRIPE_ORG_HEADER) ||
    request.nextUrl.searchParams.get("org") ||
    null
  );
}

/** Office-or-above, same people who manage Payments. */
export async function resolveBillingScope(
  orgHint?: string | null,
): Promise<ScopeResult> {
  return resolveStripeScope(orgHint);
}

export function billingScopeError(
  result: Extract<ScopeResult, { ok: false }>,
) {
  return NextResponse.json(
    { ok: false, error: result.error, code: result.code },
    { status: result.status },
  );
}

export type MemberBillingScope =
  | { ok: true; orgId: string; userId: string }
  | { ok: false; status: number; code: string; error: string };

/** Any signed-in workspace member can read access + past_due for the banner. */
export async function resolveMemberBillingScope(
  orgHint?: string | null,
): Promise<MemberBillingScope> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      code: "local_only",
      error: "Sign in to a live workspace.",
    };
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: "not_signed_in",
      error: "Sign in to view billing.",
    };
  }

  let orgId = orgHint?.trim() || null;
  if (orgId && !/^[0-9a-f-]{36}$/i.test(orgId)) orgId = null;
  if (!orgId) {
    const { data } = await sb
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    orgId = data?.organization_id ? String(data.organization_id) : null;
  }
  if (!orgId) {
    return {
      ok: false,
      status: 403,
      code: "no_org",
      error: "No workspace found for this user.",
    };
  }

  const { data: membership } = await sb
    .from("organization_members")
    .select("organization_id")
    .eq("organization_id", orgId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      error: "You are not a member of this workspace.",
    };
  }

  return { ok: true, orgId, userId: user.id };
}
