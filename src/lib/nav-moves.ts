import { can, type MembershipRole } from "./permissions";

/** Inventory tabs that stay on the inventory page. Parts is the old shop queue. */
export const INVENTORY_STOCK_TABS = [
  "catalog",
  "orders",
  "locations",
  "counts",
  "transfers",
  "ledger",
] as const;

export type InventoryStockTab = (typeof INVENTORY_STOCK_TABS)[number];
export type InventoryTab = InventoryStockTab | "parts";

type SearchValue = string | string[] | undefined;

function appendSearch(
  params: URLSearchParams,
  search: Record<string, SearchValue> | URLSearchParams | string,
) {
  const source =
    typeof search === "string"
      ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
      : search instanceof URLSearchParams
        ? search
        : null;
  if (source) {
    source.forEach((value, key) => {
      params.append(key, value);
    });
    return;
  }
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string") params.append(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
}

/** Old shop-queue address, with the original query string kept beside tab=parts. */
export function partsRequestsRedirect(
  search: Record<string, SearchValue> | URLSearchParams | string = "",
): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.set("tab", "parts");
  return `/items?${params.toString()}`;
}

export function inventoryTabsForRole(
  role: MembershipRole | null | undefined,
): InventoryTab[] {
  const tabs: InventoryTab[] = [];
  if (can(role, "nav.inventory")) tabs.push(...INVENTORY_STOCK_TABS);
  if (can(role, "nav.parts")) tabs.push("parts");
  return tabs;
}

export function canSeeInventoryNav(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "nav.inventory") || can(role, "nav.parts");
}

export function inventoryHrefForRole(
  role: MembershipRole | null | undefined,
): string {
  if (can(role, "nav.inventory")) return "/items?tab=stock";
  if (can(role, "nav.parts")) return "/items?tab=parts";
  return "/items?tab=stock";
}
