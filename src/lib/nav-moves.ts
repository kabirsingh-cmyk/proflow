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

export function inventoryTabsForRole(
  role: MembershipRole | null | undefined,
): InventoryTab[] {
  const tabs: InventoryTab[] = [];
  if (can(role, "nav.inventory")) tabs.push(...INVENTORY_STOCK_TABS);
  if (can(role, "nav.parts")) tabs.push("parts");
  return tabs;
}
