import { can, type MembershipRole } from "./permissions";
import {
  INVENTORY_STOCK_TABS,
  type InventoryStockTab,
  type InventoryTab,
} from "./nav-moves";

export type ItemsTab = "price" | "stock" | Exclude<InventoryTab, "catalog">;

type SearchValue = string | string[] | undefined;
type SearchInput = Record<string, SearchValue> | URLSearchParams | string;

const STOCK_TAB_SET = new Set<string>(INVENTORY_STOCK_TABS);

function appendSearch(params: URLSearchParams, search: SearchInput) {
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

function withSearch(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function inventoryTabFromQuery(tab: string | null): ItemsTab {
  if (tab === "parts") return "parts";
  if (tab === "stock" || tab === "catalog" || tab == null || tab === "") {
    return "stock";
  }
  if (STOCK_TAB_SET.has(tab) && tab !== "catalog") {
    return tab as Exclude<InventoryStockTab, "catalog">;
  }
  return "stock";
}

/** Old inventory list. Catalog becomes Stock; other tabs keep their names. */
export function inventoryRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  const next = inventoryTabFromQuery(params.get("tab"));
  params.set("tab", next);
  return withSearch("/items", params);
}

/** Old price book list opens the Items price book tab. */
export function priceBookRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.delete("tab");
  return withSearch("/items", params);
}

/** Old shop queue opens Parts requests on Items. */
export function partsRequestsToItems(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.set("tab", "parts");
  return withSearch("/items", params);
}

export function itemsTabsForRole(
  role: MembershipRole | null | undefined,
): ItemsTab[] {
  const tabs: ItemsTab[] = [];
  if (can(role, "nav.priceBook")) tabs.push("price");
  if (can(role, "nav.inventory")) {
    tabs.push("stock", ...INVENTORY_STOCK_TABS.filter((tab) => tab !== "catalog"));
  }
  if (can(role, "nav.parts")) tabs.push("parts");
  return tabs;
}

export function canSeeItemsNav(
  role: MembershipRole | null | undefined,
): boolean {
  return (
    can(role, "nav.priceBook") ||
    can(role, "nav.inventory") ||
    can(role, "nav.parts")
  );
}

export function itemsHrefForRole(
  role: MembershipRole | null | undefined,
): string {
  if (can(role, "nav.priceBook")) return "/items";
  if (can(role, "nav.inventory")) return "/items?tab=stock";
  if (can(role, "nav.parts")) return "/items?tab=parts";
  return "/items";
}

export function parseItemsTab(
  raw: string | null,
  allowed: ItemsTab[],
): ItemsTab {
  let tab: ItemsTab | null = null;
  if (raw == null || raw === "" || raw === "price") tab = "price";
  else if (raw === "stock" || raw === "catalog") tab = "stock";
  else if (raw === "parts" || STOCK_TAB_SET.has(raw)) tab = raw as ItemsTab;
  if (tab && allowed.includes(tab)) return tab;
  return allowed[0] ?? "price";
}

export function inventorySectionForItemsTab(
  tab: ItemsTab,
): InventoryTab | null {
  if (tab === "price") return null;
  if (tab === "stock") return "catalog";
  return tab;
}

export function pricesDiffer(
  priceBookCents: number,
  inventorySellCents: number,
): boolean {
  return priceBookCents !== inventorySellCents;
}

export function canSeeLinkedPriceBookPrice(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "nav.priceBook");
}
