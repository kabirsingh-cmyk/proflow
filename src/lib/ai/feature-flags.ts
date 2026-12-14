/**
 * Org-scoped feature flags via `feature_flag_enabled` RPC.
 * Soft-fails open for known AI flags when RPC/table is missing (local/demo).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Flags that should stay usable before migration is applied locally. */
const SOFT_OPEN_ON_RPC_FAIL = new Set([
  "ai_price_book_draft",
  "ai_invoice_reply_triage",
]);

export async function isFeatureFlagEnabled(
  sb: SupabaseClient,
  key: string,
  organizationId: string | null | undefined,
): Promise<boolean> {
  const flag = key.trim().toLowerCase();
  if (!flag) return false;
  const orgId = organizationId?.trim() || null;
  const { data, error } = await sb.rpc("feature_flag_enabled", {
    p_key: flag,
    p_org_id: orgId,
  });
  if (error) {
    console.error("[feature_flag_enabled]", flag, error.message);
    return SOFT_OPEN_ON_RPC_FAIL.has(flag);
  }
  return data === true;
}
