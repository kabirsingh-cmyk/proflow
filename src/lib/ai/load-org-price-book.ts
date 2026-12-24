/**
 * Server-only: load the org price book from Postgres.
 * AI money paths must use this — never trust a client-supplied catalog.
 */

import {
  normalizePriceBookItem,
  type PriceBookItem,
} from "@/lib/price-book";
import { isFieldTech, type MembershipRole } from "@/lib/permissions";
import { readTable } from "@/lib/workspace/price-free";
import type { SupabaseClient } from "@supabase/supabase-js";

const ROW_CAP = 500;

/**
 * Active (non-archived) price book items for `organizationId`.
 * Uses the caller's Supabase client (RLS applies for user JWT). Techs get the
 * same items with every price at 0.
 */
export async function loadOrgPriceBookItems(
  sb: SupabaseClient,
  organizationId: string,
  role: MembershipRole | null = null,
): Promise<
  | { ok: true; items: PriceBookItem[] }
  | { ok: false; reason: string }
> {
  const orgId = organizationId.trim();
  if (!orgId) {
    return { ok: false, reason: "organization_required" };
  }

  const withLink =
    "id, name, description, category, unit_cents, item_type, is_seed, source, inventory_item_id, archived, created_at, updated_at";
  const withSource =
    "id, name, description, category, unit_cents, item_type, is_seed, source, archived, created_at, updated_at";
  const bare =
    "id, name, description, category, unit_cents, item_type, is_seed, archived, created_at, updated_at";

  const primary = await sb
    .from(readTable("price_book_items", role))
    .select(isFieldTech(role) ? withLink.replace("unit_cents, ", "") : withLink)
    .eq("organization_id", orgId)
    .eq("archived", false)
    .order("name")
    .limit(ROW_CAP);

  let rows: unknown[] | null = primary.data as unknown[] | null;
  let error = primary.error;

  // Soft-fail if #6 inventory_item_id or #7 source column not applied yet.
  if (
    error &&
    /inventory_item_id|source|column/i.test(error.message) &&
    /does not exist|schema cache/i.test(error.message)
  ) {
    const mid = await sb
      .from("price_book_items")
      .select(withSource)
      .eq("organization_id", orgId)
      .eq("archived", false)
      .order("name")
      .limit(ROW_CAP);
    rows = mid.data as unknown[] | null;
    error = mid.error;
  }
  if (
    error &&
    /source|column/i.test(error.message) &&
    /does not exist|schema cache/i.test(error.message)
  ) {
    const fallback = await sb
      .from("price_book_items")
      .select(bare)
      .eq("organization_id", orgId)
      .eq("archived", false)
      .order("name")
      .limit(ROW_CAP);
    rows = fallback.data as unknown[] | null;
    error = fallback.error;
  }

  if (error) {
    return { ok: false, reason: error.message };
  }

  const items: PriceBookItem[] = [];
  for (const row of rows ?? []) {
    const item = normalizePriceBookItem(row);
    if (item && !item.archived) items.push(item);
  }
  return { ok: true, items };
}
