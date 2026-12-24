import {
  lowStockItems,
  qtyAt,
  searchItems,
  type InventoryItem,
  type InventoryState,
} from "./inventory";
import { type MembershipRole } from "./permissions";
import {
  INVENTORY_STOCK_TABS,
  inventoryTabsForRole,
  type InventoryTab,
} from "./nav-moves";

type SearchValue = string | string[] | undefined;
type SearchInput = Record<string, SearchValue> | URLSearchParams | string;

const INVENTORY_TABS = new Set<string>([...INVENTORY_STOCK_TABS, "parts"]);

function toParams(search: SearchInput): URLSearchParams {
  if (typeof search === "string" || search instanceof URLSearchParams) {
    return new URLSearchParams(search);
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string") params.append(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
  return params;
}

function withSearch(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** Inventory address for a tab, keeping the rest of the query. Stock is the bare page. */
export function inventoryHref(
  tab: InventoryTab,
  search: SearchInput = "",
): string {
  const params = toParams(search);
  if (tab === "catalog") params.delete("tab");
  else params.set("tab", tab);
  return withSearch("/inventory", params);
}

export function parseInventoryTab(
  raw: string | null,
  role: MembershipRole | null | undefined,
): InventoryTab {
  const allowed = inventoryTabsForRole(role);
  const tab = INVENTORY_TABS.has(raw ?? "") ? (raw as InventoryTab) : "catalog";
  return allowed.includes(tab) ? tab : (allowed[0] ?? "catalog");
}

/** The old combined Items page. Bare /items opens Inventory, which every role can see. */
export function itemsRedirect(search: SearchInput = ""): string {
  const params = toParams(search);
  const tab = params.get("tab");
  if (tab === "price") {
    params.delete("tab");
    return withSearch("/price-book", params);
  }
  return inventoryHref(
    INVENTORY_TABS.has(tab ?? "") ? (tab as InventoryTab) : "catalog",
    params,
  );
}

/** Tabs that live together under Activity. */
export const ACTIVITY_TABS = ["transfers", "counts", "ledger"] as const;

export function isActivityTab(tab: InventoryTab): boolean {
  return (ACTIVITY_TABS as readonly string[]).includes(tab);
}

/**
 * Parts on the Stock tab. A location shows only what is stocked there. Low
 * stock compares the shop-wide total, so it applies to all locations only.
 */
export function stockItems(
  state: InventoryState,
  filters: { query: string; locationId: string; lowOnly: boolean },
): InventoryItem[] {
  const found = searchItems(state, filters.query);
  if (filters.locationId !== "all") {
    return found.filter((item) => qtyAt(state, filters.locationId, item.id) !== 0);
  }
  if (!filters.lowOnly) return found;
  const low = new Set(lowStockItems(state).map((item) => item.id));
  return found.filter((item) => low.has(item.id));
}
