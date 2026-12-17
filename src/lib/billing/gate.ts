import type { SupabaseClient } from "@supabase/supabase-js";
import { subscriptionAllowsAccess } from "./access";

export { isBillingGateExempt } from "./gate-paths";

/**
 * Allow when the user has no workspace yet, or at least one workspace whose
 * stored subscription status still grants access. Missing table fails open so
 * a deploy ahead of the migration does not lock every shop.
 */
export async function userHasBillingAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data: support } = await supabase
    .from("support_sessions")
    .select("id")
    .eq("operator_user_id", userId)
    .is("ended_at", null)
    .limit(1);
  if (support && support.length > 0) return true;

  const { data: members, error: memberError } = await supabase
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId);
  if (memberError) {
    console.warn("[billing gate] membership lookup failed", memberError.message);
    return true;
  }
  const orgIds = (members ?? [])
    .map((row) => String(row.organization_id))
    .filter(Boolean);
  if (orgIds.length === 0) return true;

  const { data: rows, error } = await supabase
    .from("workspace_subscriptions")
    .select("organization_id, status")
    .in("organization_id", orgIds);
  if (error) {
    console.warn("[billing gate] subscription lookup failed", error.message);
    return true;
  }

  const statusByOrg = new Map(
    (rows ?? []).map((row) => [String(row.organization_id), String(row.status)]),
  );
  return orgIds.some((orgId) =>
    subscriptionAllowsAccess(statusByOrg.get(orgId) ?? null),
  );
}
