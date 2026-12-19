import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { parseMembershipRole } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type Row = Record<string, unknown>;

export type OfficeGate =
  | { ok: true; sb: SupabaseClient; user: User; orgId: string }
  | { ok: false; response: NextResponse };

function isOfficeRole(role: ReturnType<typeof parseMembershipRole>): boolean {
  return role === "owner" || role === "admin" || role === "office";
}

/**
 * Office and above, checked on the server. Another org's row is 404.
 * A tech in the same org is 403.
 */
export async function requireOfficeForOrg(
  orgId: string | null,
  signInMessage: string,
  forbiddenMessage: string,
): Promise<OfficeGate> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "supabase_not_configured", message: "Sign in to a workspace first" },
        { status: 503 },
      ),
    };
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "not_signed_in", message: signInMessage },
        { status: 401 },
      ),
    };
  }
  if (!orgId) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "not_found", message: "Not found" },
        { status: 404 },
      ),
    };
  }
  const { data: memberRows, error } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("organization_id", orgId);
  if (error) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "db_error", message: error.message },
        { status: 500 },
      ),
    };
  }
  const roles = (memberRows ?? [])
    .map((row) => parseMembershipRole((row as Row).role))
    .filter((role): role is NonNullable<typeof role> => role !== null);
  if (roles.length === 0) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "not_found", message: "Not found" },
        { status: 404 },
      ),
    };
  }
  if (!roles.some((role) => isOfficeRole(role))) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "forbidden", message: forbiddenMessage },
        { status: 403 },
      ),
    };
  }
  return { ok: true, sb, user, orgId };
}

/**
 * Resolve the org for a credit memo the caller belongs to, then require office.
 * A tech in that org gets 403. Another org, or an unknown id, gets 404.
 */
export async function requireOfficeForCreditMemo(
  id: string,
  signInMessage: string,
  forbiddenMessage: string,
): Promise<OfficeGate> {
  if (!isSupabaseConfigured()) {
    return requireOfficeForOrg(null, signInMessage, forbiddenMessage);
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return requireOfficeForOrg(null, signInMessage, forbiddenMessage);
  }
  const { data, error } = await sb.rpc("credit_memo_member_org", { p_id: id });
  if (error) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "db_error", message: error.message },
        { status: 500 },
      ),
    };
  }
  const orgId = typeof data === "string" && data ? data : null;
  return requireOfficeForOrg(orgId, signInMessage, forbiddenMessage);
}
