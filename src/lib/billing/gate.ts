import type { SupabaseClient } from "@supabase/supabase-js";
import {
  billingAccessLevel,
  type BillingAccessLevel,
} from "./access";

export { isBillingGateExempt } from "./gate-paths";

type AccessRow = {
  organization_id: string;
  status: string | null;
  trial_ends_at: string | null;
  stripe_subscription_id: string | null;
};

function levelFor(row: AccessRow | undefined): BillingAccessLevel {
  if (!row) return "full";
  return billingAccessLevel({
    status: row.status,
    trialEndsAt: row.trial_ends_at,
    stripeSubscriptionId: row.stripe_subscription_id,
  });
}

async function workspaceAccessRows(
  supabase: SupabaseClient,
  userId: string,
): Promise<AccessRow[] | "open"> {
  const { data: support } = await supabase
    .from("support_sessions")
    .select("id")
    .eq("operator_user_id", userId)
    .is("ended_at", null)
    .limit(1);
  if (support && support.length > 0) return "open";

  const { data: members, error: memberError } = await supabase
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId);
  if (memberError) {
    console.warn("[billing gate] membership lookup failed", memberError.message);
    return "open";
  }
  const orgIds = (members ?? [])
    .map((row) => String(row.organization_id))
    .filter(Boolean);
  if (orgIds.length === 0) return "open";

  const { data: rows, error } = await supabase
    .from("workspace_subscriptions")
    .select("organization_id, status, trial_ends_at, stripe_subscription_id")
    .in("organization_id", orgIds);
  if (error) {
    console.warn("[billing gate] subscription lookup failed", error.message);
    return "open";
  }

  const byOrg = new Map(
    (rows ?? []).map((row) => [
      String(row.organization_id),
      {
        organization_id: String(row.organization_id),
        status: typeof row.status === "string" ? row.status : null,
        trial_ends_at:
          typeof row.trial_ends_at === "string" ? row.trial_ends_at : null,
        stripe_subscription_id:
          typeof row.stripe_subscription_id === "string"
            ? row.stripe_subscription_id
            : null,
      } satisfies AccessRow,
    ]),
  );
  return orgIds.map(
    (orgId) =>
      byOrg.get(orgId) ?? {
        organization_id: orgId,
        status: null,
        trial_ends_at: null,
        stripe_subscription_id: null,
      },
  );
}

/**
 * Read access stays open when a workspace is canceled or the trial expired.
 * Missing table fails open so a deploy ahead of the migration does not lock shops.
 */
export async function userHasBillingReadAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  void supabase;
  void userId;
  return true;
}

/** Writes stay open for trialing, active, and past_due (grace) workspaces. */
export async function userHasBillingWriteAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const rows = await workspaceAccessRows(supabase, userId);
  if (rows === "open") return true;
  return rows.some((row) => levelFor(row) !== "readonly");
}

/** @deprecated Writes are the gated action. Reads stay available. */
export async function userHasBillingAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  return userHasBillingWriteAccess(supabase, userId);
}
