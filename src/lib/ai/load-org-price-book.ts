/**
 * Server-only: load the org price book from Postgres.
 * AI money paths must use this — never trust a client-supplied catalog.
 */

import {
  normalizePriceBookItem,
  type PriceBookItem,
} from "@/lib/price-book";
import type { SupabaseClient } from "@supabase/supabase-js";

const ROW_CAP = 500;

/**
 * Active (non-archived) price book items for `organizationId`.
 * Uses the caller's Supabase client (RLS applies for user JWT).
 */
export async function loadOrgPriceBookItems(
  sb: SupabaseClient,
  organizationId: string,
): Promise<
  | { ok: true; items: PriceBookItem[] }
  | { ok: false; reason: string }
> {
  const orgId = organizationId.trim();
  if (!orgId) {
    return { ok: false, reason: "organization_required" };
  }

  const { data, error } = await sb
    .from("price_book_items")
    .select(
      "id, name, description, category, unit_cents, item_type, is_seed, archived, created_at, updated_at",
    )
    .eq("organization_id", orgId)
    .eq("archived", false)
    .order("name")
    .limit(ROW_CAP);

  if (error) {
    return { ok: false, reason: error.message };
  }

  const items: PriceBookItem[] = [];
  for (const row of data ?? []) {
    const item = normalizePriceBookItem(row);
    if (item && !item.archived) items.push(item);
  }
  return { ok: true, items };
}
