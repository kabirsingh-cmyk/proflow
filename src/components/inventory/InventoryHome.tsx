"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { InventoryPage } from "@/components/inventory/InventoryPage";
import { inventoryHref, parseInventoryTab } from "@/lib/inventory-page";
import { inventoryTabsForRole, type InventoryTab } from "@/lib/nav-moves";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const TAB_LABELS: Record<InventoryTab, string> = {
  catalog: "Stock",
  orders: "Orders",
  locations: "Locations",
  counts: "Counts",
  transfers: "Transfers",
  ledger: "Ledger",
  parts: "Parts requests",
};

export function InventoryHome() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const role = workspace.membershipRole;
  const tab = parseInventoryTab(searchParams.get("tab"), role);

  return (
    <div className="profile-page settings-page">
      <header className="page-hero">
        <div>
          <h1 className="page-title">Inventory</h1>
        </div>
      </header>

      <div className="checklists-tabs" role="tablist" aria-label="Inventory">
        {inventoryTabsForRole(role).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`chip${tab === value ? " is-selected" : ""}`}
            onClick={() =>
              router.replace(inventoryHref(value, searchParams.toString()), {
                scroll: false,
              })
            }
          >
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>

      <InventoryPage section={tab} />
    </div>
  );
}
