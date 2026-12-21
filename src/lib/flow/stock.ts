import { sessionOrgId, type FlowContext, type FlowSupabase } from "@/lib/flow/context";

export type StockMatch = {
  itemId: string;
  sku: string;
  name: string;
  locations: Array<{
    locationId: string;
    locationName: string;
    locationType: string;
    qty: number;
  }>;
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Free-text match: every word in the query must appear in the SKU or name. */
export function stockQueryMatches(query: string, sku: string, name: string): boolean {
  const hay = `${sku} ${name}`.toLowerCase();
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9/+.-]+/)
    .filter(Boolean);
  if (!tokens.length) return false;
  return tokens.every((token) => hay.includes(token));
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Read-only stock lookup for the session org.
 * Model-supplied org ids are ignored.
 */
export async function checkStock(
  sb: FlowSupabase,
  ctx: FlowContext,
  input: { query: string; location?: string | null; orgId?: unknown; organizationId?: unknown },
): Promise<{ matches: StockMatch[] }> {
  const orgId = sessionOrgId(ctx, input as Record<string, unknown>);
  const query = input.query.trim();
  if (!query) return { matches: [] };

  const itemsRes = await sb
    .from("inventory_items")
    .select("id, sku, name, active")
    .eq("organization_id", orgId)
    .eq("active", true)
    .limit(200);
  if (itemsRes.error) throw new Error(itemsRes.error.message);

  const items = ((itemsRes.data ?? []) as Array<Record<string, unknown>>).filter(
    (row) => stockQueryMatches(query, text(row.sku), text(row.name)),
  );
  if (!items.length) return { matches: [] };

  const itemIds = items.map((row) => text(row.id)).filter(Boolean);
  const [locRes, balRes] = await Promise.all([
    sb
      .from("inventory_locations")
      .select("id, name, location_type, active")
      .eq("organization_id", orgId),
    sb
      .from("inventory_balances")
      .select("location_id, item_id, qty")
      .eq("organization_id", orgId)
      .in("item_id", itemIds),
  ]);
  if (locRes.error) throw new Error(locRes.error.message);
  if (balRes.error) throw new Error(balRes.error.message);

  const locationFilter = input.location?.trim().toLowerCase() ?? "";
  const locations = ((locRes.data ?? []) as Array<Record<string, unknown>>).filter(
    (row) => {
      if (row.active === false) return false;
      if (!locationFilter) return true;
      const name = text(row.name).toLowerCase();
      const type = text(row.location_type).toLowerCase();
      return name.includes(locationFilter) || type.includes(locationFilter);
    },
  );
  const locById = new Map(locations.map((row) => [text(row.id), row]));

  const balances = (balRes.data ?? []) as Array<Record<string, unknown>>;
  const matches: StockMatch[] = items.slice(0, 12).map((item) => {
    const itemId = text(item.id);
    const locs = balances
      .filter((bal) => text(bal.item_id) === itemId && locById.has(text(bal.location_id)))
      .map((bal) => {
        const loc = locById.get(text(bal.location_id))!;
        return {
          locationId: text(loc.id),
          locationName: text(loc.name) || text(loc.location_type),
          locationType: text(loc.location_type),
          qty: num(bal.qty),
        };
      });
    return {
      itemId,
      sku: text(item.sku),
      name: text(item.name),
      locations: locs,
    };
  });

  return { matches };
}
