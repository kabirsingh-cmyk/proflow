"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { InventoryPage } from "@/components/inventory/InventoryPage";
import { PriceBookPage } from "@/components/price-book/PriceBookPage";
import {
  canSeeItemsNav,
  inventorySectionForItemsTab,
  itemsTabsForRole,
  parseItemsTab,
  type ItemsTab,
} from "@/lib/items-page";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const TAB_LABELS: Record<ItemsTab, string> = {
  price: "Price book",
  stock: "Stock",
  orders: "Orders",
  locations: "Locations",
  counts: "Counts",
  transfers: "Transfers",
  ledger: "Ledger",
  parts: "Parts requests",
};

export function ItemsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const role = workspace.membershipRole;
  const allowedTabs = itemsTabsForRole(role);
  const tab = parseItemsTab(searchParams.get("tab"), allowedTabs);

  useEffect(() => {
    if (!canSeeItemsNav(role) || allowedTabs.length === 0) return;
    const current = searchParams.get("tab");
    const expected = tab === "price" ? null : tab;
    if (
      current === expected ||
      (tab === "price" && (current == null || current === "price"))
    ) {
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "price") params.delete("tab");
    else params.set("tab", tab);
    const query = params.toString();
    router.replace(query ? `/items?${query}` : "/items", { scroll: false });
  }, [allowedTabs.length, role, router, searchParams, tab]);

  function selectTab(next: ItemsTab) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "price") params.delete("tab");
    else params.set("tab", next);
    const query = params.toString();
    router.replace(query ? `/items?${query}` : "/items", { scroll: false });
  }

  if (!canSeeItemsNav(role)) return null;

  const inventorySection = inventorySectionForItemsTab(tab);

  return (
    <div className="profile-page settings-page">
      <header className="page-hero">
        <div>
          <h1 className="page-title">Items</h1>
        </div>
      </header>

      <div className="checklists-tabs" role="tablist" aria-label="Items">
        {allowedTabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`chip${tab === value ? " is-active" : ""}`}
            onClick={() => selectTab(value)}
          >
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>

      {inventorySection ? (
        <InventoryPage embedded section={inventorySection} />
      ) : (
        <PriceBookPage embedded />
      )}
    </div>
  );
}
