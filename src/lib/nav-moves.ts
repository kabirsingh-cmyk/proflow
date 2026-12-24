import { can, type MembershipRole } from "./permissions";

/** Inventory tabs that stay on the inventory page. Parts is the old shop queue. */
export const INVENTORY_STOCK_TABS = [
  "catalog",
  "orders",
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
  if (can(role, "nav.inventory")) {
    // Purchase orders are about cost, so techs don't get them.
    tabs.push(
      ...INVENTORY_STOCK_TABS.filter(
        (tab) => tab !== "orders" || can(role, "nav.priceBook"),
      ),
    );
  }
  if (can(role, "nav.parts")) tabs.push("parts");
  return tabs;
}
