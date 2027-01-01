"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { ClickableRow } from "@/components/ClickableRow";
import {
  cancelPurchaseOrder,
  cancelTransfer,
  createPurchaseOrder,
  discardCount,
  ensureInventoryHydrated,
  reloadInventoryStock,
  fulfillTransfer,
  formatMoney,
  getInventorySnapshot,
  dismissInventoryRefusal,
  getInventoryRefusalMessage,
  getInventorySyncError,
  getServerInventorySnapshot,
  isInventoryHydratedForOrg,
  lowStockItems,
  markPurchaseOrderOrdered,
  movementLabel,
  openPurchaseOrders,
  poStatusLabel,
  purchaseOrderOpenQty,
  qtyAt,
  receivePurchaseOrder,
  receiveStock,
  requestTransfer,
  saveWarehouseLocation,
  startCount,
  stockLocationLabel,
  subscribeInventory,
  supplierById,
  totalQty,
  visibleStockLocations,
  warehouseLocation,
  type InventoryItem,
  type InventoryPurchaseOrder,
} from "@/lib/inventory";
import { InventoryCountPanel } from "@/components/inventory/InventoryCountPanel";
import { InventoryItemCreateSheet } from "@/components/inventory/InventoryItemCreateSheet";
import { InventoryMoreMenu } from "@/components/inventory/InventoryMoreMenu";
import { InventoryMoveSheet } from "@/components/inventory/InventoryMoveSheet";
import { InventoryPoReceiveSheet } from "@/components/inventory/InventoryPoReceiveSheet";
import { InventoryPoSheet } from "@/components/inventory/InventoryPoSheet";
import { InventorySuggestionsPanel } from "@/components/inventory/InventorySuggestionsPanel";
import { SkuScanField } from "@/components/inventory/SkuScanField";
import { PartsShopQueue } from "@/components/parts/PartsShopQueue";
import {
  ACTIVITY_TABS,
  inventoryHref,
  isActivityTab,
  parseInventoryTab,
  stockItems,
} from "@/lib/inventory-page";
import {
  inventoryTabsForRole,
  type InventoryTab,
} from "@/lib/nav-moves";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  ensurePriceBookHydrated,
  getPriceBookSnapshot,
  getPriceBookSyncError,
  getServerPriceBookSnapshot,
  isPriceBookHydratedForOrg,
  subscribePriceBook,
  partPriceLabel,
} from "@/lib/price-book";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  marginPercent,
  partCostCents,
  partPriceCents,
} from "@/lib/item-pricing";

const TOP_TABS: { tab: InventoryTab; label: string }[] = [
  { tab: "catalog", label: "Stock" },
  { tab: "orders", label: "Orders" },
  { tab: "parts", label: "Parts requests" },
  { tab: "transfers", label: "Activity" },
];

const ACTIVITY_LABELS: Partial<Record<InventoryTab, string>> = {
  transfers: "Transfers",
  counts: "Counts",
  ledger: "History",
};

export function InventoryPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const priceBook = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
  );
  const state = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const allowedTabs = inventoryTabsForRole(workspace.membershipRole);
  const tab = parseInventoryTab(
    searchParams.get("tab"),
    workspace.membershipRole,
  );
  const [query, setQuery] = useState("");
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [stockLocationId, setStockLocationId] = useState<string>("all");
  const [lowOnly, setLowOnly] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [poCreateOpen, setPoCreateOpen] = useState(false);
  const [itemCreateOpen, setItemCreateOpen] = useState(false);
  const [receivePo, setReceivePo] = useState<InventoryPurchaseOrder | null>(
    null,
  );
  const [countLocationId, setCountLocationId] = useState<string | null>(null);
  const [shortageReason, setShortageReason] = useState("");
  const canWarehouse = useCan("action.inventoryWarehouse");
  const canSeePrices = useCan("nav.priceBook");

  useEffect(() => {
    void ensureInventoryHydrated().then(() => reloadInventoryStock());
    void ensurePriceBookHydrated();
    return () => dismissInventoryRefusal();
  }, [workspace.ready, workspace.orgId]);

  function selectTab(next: InventoryTab) {
    router.replace(inventoryHref(next, searchParams.toString()), {
      scroll: false,
    });
  }

  const syncError = hydrated ? getInventorySyncError() : null;
  const refusalMessage = useSyncExternalStore(
    subscribeInventory,
    getInventoryRefusalMessage,
    () => null,
  );
  const refusal = hydrated ? refusalMessage : null;
  const [poSaving, setPoSaving] = useState(false);
  const poSavingRef = useRef(false);
  const priceBookError = hydrated && canSeePrices ? getPriceBookSyncError() : null;
  const pricesReady =
    !canSeePrices ||
    !workspace.orgId ||
    !isSupabaseConfigured() ||
    isPriceBookHydratedForOrg(workspace.orgId);
  const partsLoaded =
    workspace.ready &&
    (!workspace.orgId ||
      !isSupabaseConfigured() ||
      isInventoryHydratedForOrg(workspace.orgId));

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const low = useMemo(() => lowStockItems(state), [state]);
  const stockLocations = visibleStockLocations(state);
  const locationId = stockLocations.some((l) => l.id === stockLocationId)
    ? stockLocationId
    : "all";
  const [warehouseName, setWarehouseName] = useState<string | null>(null);
  const [warehouseSaving, setWarehouseSaving] = useState(false);
  const lowFilter = lowOnly && low.length > 0;
  const items = useMemo(
    () => stockItems(state, { query, locationId, lowOnly: lowFilter }),
    [state, query, locationId, lowFilter],
  );
  const openPos = useMemo(() => openPurchaseOrders(state), [state]);

  const openTransfers = state.transfers.filter((t) => t.status === "requested");
  const draftCounts = state.counts.filter((c) => c.status === "draft");
  const warehouse = warehouseLocation(state);

  const ledger = useMemo(() => {
    let rows = state.movements;
    if (locationFilter !== "all") {
      rows = rows.filter(
        (m) =>
          m.fromLocationId === locationFilter ||
          m.toLocationId === locationFilter,
      );
    }
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((m) => {
        const item = state.items.find((i) => i.id === m.itemId);
        return (
          item?.sku.toLowerCase().includes(q) ||
          item?.name.toLowerCase().includes(q) ||
          m.note.toLowerCase().includes(q) ||
          m.actorName.toLowerCase().includes(q)
        );
      });
    }
    return rows.slice(0, 80);
  }, [state, locationFilter, query]);

  function locName(id: string | null): string {
    if (!id) return "—";
    return stockLocationLabel(state.locations.find((l) => l.id === id));
  }

  function itemById(id: string): InventoryItem | undefined {
    return state.items.find((i) => i.id === id);
  }

  function receiveNextOrder() {
    if (needsWarehouse()) return;
    selectTab("orders");
    const next = openPos.find(
      (p) => p.status === "ordered" || p.status === "partial",
    );
    if (next) setReceivePo(next);
    else flash("No orders are waiting to be received");
  }

  function needsWarehouse() {
    if (warehouse) return false;
    flash("Add your warehouse to start tracking stock");
    selectTab("catalog");
    return true;
  }
  const addPart = { label: "Add part", onSelect: () => setItemCreateOpen(true) };
  const newOrder = {
    label: "New order",
    onSelect: () => {
      if (needsWarehouse()) return;
      setPoCreateOpen(true);
    },
  };
  const requestStock = {
    label: "Request transfer",
    onSelect: () => setTransferOpen(true),
  };
  const mainAction =
    tab === "transfers" || (tab === "catalog" && !canWarehouse)
      ? requestStock
      : tab === "catalog"
        ? addPart
        : tab === "orders" && canWarehouse
          ? newOrder
          : null;
  const moreActions = [
    addPart,
    newOrder,
    { label: "Receive an order", onSelect: receiveNextOrder },
    {
      label: "Receive without an order",
      onSelect: () => {
        if (needsWarehouse()) return;
        setReceiveOpen(true);
      },
    },
    requestStock,
    {
      label: "Count stock",
      onSelect: () => {
        if (needsWarehouse()) return;
        selectTab("counts");
      },
    },
  ].filter((action) => action !== mainAction);

  const tabCounts: Partial<Record<InventoryTab, number>> = {
    orders: openPos.length,
    transfers: openTransfers.length + draftCounts.length,
  };
  const partCount = state.items.filter((i) => i.active).length;

  return (
    <div
      className={`profile-page settings-page inventory-page inventory-home ledger-list${hydrated ? " is-ready" : ""}`}
    >
      <header className="page-hero">
        <div>
          <h1 className="page-title">Inventory</h1>
          <p className="page-summary">
            {partsLoaded || partCount
              ? `${partCount} ${partCount === 1 ? "part" : "parts"}`
              : ""}
            {low.length ? ` · ${low.length} low` : ""}
          </p>
        </div>
        {tab === "parts" ? null : (
          <div className="hero-actions">
            {canWarehouse ? <InventoryMoreMenu actions={moreActions} /> : null}
            {mainAction ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={mainAction.onSelect}
              >
                {mainAction.label}
              </button>
            ) : null}
          </div>
        )}
      </header>

      <div className="inventory-nav" role="tablist" aria-label="Inventory">
        {TOP_TABS.filter((top) => allowedTabs.includes(top.tab)).map((top) => {
          const active =
            top.tab === "transfers" ? isActivityTab(tab) : tab === top.tab;
          const count = tabCounts[top.tab];
          return (
            <button
              key={top.tab}
              type="button"
              role="tab"
              aria-selected={active}
              className={`inventory-nav-tab${active ? " is-active" : ""}`}
              onClick={() => selectTab(top.tab)}
            >
              {top.label}
              {count ? (
                <span className="inventory-nav-count">{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {isActivityTab(tab) ? (
        <div className="chip-row" role="tablist" aria-label="Activity">
          {ACTIVITY_TABS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={`chip${tab === value ? " is-selected" : ""}`}
              onClick={() => selectTab(value)}
            >
              {ACTIVITY_LABELS[value]}
            </button>
          ))}
        </div>
      ) : null}

      {refusal ? (
        <p className="module-sync-error" role="status">
          {refusal}{" "}
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={() => dismissInventoryRefusal()}
          >
            Dismiss
          </button>
        </p>
      ) : null}
      {syncError ? (
        <p className="module-sync-error" role="status">
          Couldn&apos;t sync inventory: {syncError}
        </p>
      ) : null}
      {priceBookError ? (
        <p className="module-sync-error" role="status">
          Couldn&apos;t load prices: {priceBookError}
        </p>
      ) : null}

      {tab === "parts" ? <PartsShopQueue embedded /> : null}

      {tab === "catalog" || tab === "ledger" ? (
        <div className="inventory-toolbar ledger-filters">
          <SkuScanField
            className="inventory-search"
            label="Search SKU, barcode, or name"
            value={query}
            onChange={setQuery}
            state={state}
            placeholder="Search or scan a part"
            onResolved={(hit) => setQuery(hit.sku)}
          />
          {tab === "catalog" && stockLocations.length > 1 ? (
            <label className="field">
              <span className="field-label">Location</span>
              <select
                className="field-control"
                value={locationId}
                onChange={(e) => setStockLocationId(e.target.value)}
              >
                <option value="all">All locations</option>
                {stockLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {stockLocationLabel(l)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {tab === "catalog" && locationId === "all" && low.length ? (
            <button
              type="button"
              className={`chip${lowFilter ? " is-selected" : ""}`}
              aria-pressed={lowFilter}
              onClick={() => setLowOnly((current) => !current)}
            >
              Low stock ({low.length})
            </button>
          ) : null}
          {tab === "ledger" ? (
            <label className="field">
              <span className="field-label">Location</span>
              <select
                className="field-control"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
              >
                <option value="all">All locations</option>
                {visibleStockLocations(state).map((l) => (
                  <option key={l.id} value={l.id}>
                    {stockLocationLabel(l)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      {tab === "catalog" || tab === "transfers" ? (
        <InventorySuggestionsPanel
          state={state}
          onAccepted={flash}
          onOpenTransfers={() => selectTab("transfers")}
        />
      ) : null}

      {tab === "catalog" && canWarehouse && !warehouse ? (
        <section className="panel inventory-table-panel">
          <p className="empty-title">Add your warehouse to start tracking stock</p>
          <label className="field">
            <span className="field-label">Warehouse name</span>
            <input
              className="field-control"
              value={warehouseName ?? ""}
              onChange={(e) => setWarehouseName(e.target.value)}
              placeholder="Main warehouse"
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={warehouseSaving}
            onClick={() => {
              if (warehouseSaving) return;
              setWarehouseSaving(true);
              void saveWarehouseLocation(warehouseName || "Warehouse")
                .then((result) => {
                  flash(result.ok ? "Warehouse saved" : result.reason);
                })
                .finally(() => setWarehouseSaving(false));
            }}
          >
            Add warehouse
          </button>
        </section>
      ) : null}

      {tab === "catalog" && canWarehouse && warehouse ? (
        <section className="panel">
          <label className="field">
            <span className="field-label">Warehouse</span>
            <input
              className="field-control"
              value={warehouseName ?? warehouse.name}
              onChange={(e) => setWarehouseName(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            disabled={warehouseSaving}
            onClick={() => {
              if (warehouseSaving) return;
              setWarehouseSaving(true);
              void saveWarehouseLocation((warehouseName ?? warehouse.name).trim())
                .then((result) => {
                  flash(result.ok ? "Warehouse renamed" : result.reason);
                })
                .finally(() => setWarehouseSaving(false));
            }}
          >
            Rename warehouse
          </button>
        </section>
      ) : null}

      {tab === "catalog" ? (
        <section className="panel inventory-table-panel">
          {items.length ? (
            <table className="inventory-table inventory-stock-table">
              <thead>
                <tr>
                  <th>Part</th>
                  <th className="num">On hand</th>
                  {canSeePrices ? (
                    <>
                      {locationId === "all" ? (
                        <th className="num is-wide-only">Reorder at</th>
                      ) : null}
                      <th className="num is-wide-only">Price</th>
                      <th className="num is-wide-only">Margin</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const total = totalQty(state, row.id);
                  const onHand =
                    locationId === "all"
                      ? total
                      : qtyAt(state, locationId, row.id);
                  const isLow =
                    locationId === "all" &&
                    row.reorderAt > 0 &&
                    total <= row.reorderAt;
                  const margin = marginPercent(
                    partPriceCents(priceBook.items, row.id),
                    partCostCents(row),
                  );
                  return (
                    <ClickableRow
                      as="tr"
                      key={row.id}
                      href={`/inventory/${row.id}`}
                    >
                      <td>
                        <Link
                          href={`/inventory/${row.id}`}
                          className="inventory-part-name"
                        >
                          {row.name}
                        </Link>
                        <span className="inventory-part-meta">
                          {row.sku}
                          {row.category ? ` · ${row.category}` : ""}
                        </span>
                      </td>
                      <td className="num">
                        {isLow ? (
                          <span className="inventory-low-tag">Low</span>
                        ) : null}
                        <strong>{onHand}</strong>
                      </td>
                      {canSeePrices ? (
                        <>
                          {locationId === "all" ? (
                            <td className="num is-wide-only">
                              {row.reorderAt || "—"}
                            </td>
                          ) : null}
                          <td className="num is-wide-only">
                            {pricesReady
                              ? partPriceLabel(priceBook.items, row.id)
                              : "—"}
                          </td>
                          <td className="num is-wide-only">
                            {margin == null ? "—" : `${margin}%`}
                          </td>
                        </>
                      ) : null}
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          ) : !partsLoaded && !partCount ? (
            syncError ? null : <p className="body-copy">Loading parts…</p>
          ) : (
            <div className="checklists-empty inventory-catalog-empty">
              <p className="empty-title">
                {partCount ? "No parts match" : "No parts yet"}
              </p>
              <p className="field-hint">
                {partCount
                  ? "Try another search or location."
                  : "Add the parts you keep in stock, then receive them or place an order."}
              </p>
            </div>
          )}
        </section>
      ) : null}

      {tab === "orders" ? (
        <section className="panel inventory-table-panel">
          {!state.purchaseOrders.length ? (
            <p className="empty-hint">
              No purchase orders yet
              {canWarehouse
                ? " — create a multi-line PO and receive into the warehouse."
                : "."}
            </p>
          ) : (
            <ul className="inventory-transfer-list inventory-po-list">
              {state.purchaseOrders.map((po) => {
                const supplier = supplierById(state, po.supplierId);
                const qty = purchaseOrderOpenQty(po);
                const canReceive =
                  canWarehouse &&
                  (po.status === "ordered" || po.status === "partial");
                return (
                  <li key={po.id} className="inventory-transfer-card inventory-po-card">
                    <div className="inventory-transfer-top">
                      <span className={`status-pill status-po-${po.status}`}>
                        {poStatusLabel(po.status)}
                      </span>
                      <strong className="inventory-sku-link">{po.poNumber}</strong>
                      <span className="field-hint">
                        {supplier?.name ?? "No supplier"}
                        {supplier?.accountCode
                          ? ` · acct ${supplier.accountCode}`
                          : ""}
                      </span>
                    </div>
                    <ul className="inventory-transfer-lines">
                      {po.lines.map((line) => {
                        const it = itemById(line.itemId);
                        return (
                          <li key={`${po.id}-${line.itemId}`}>
                            <strong>{it?.sku ?? line.itemId}</strong>
                            {" · "}
                            {line.qtyReceived}/{line.qtyOrdered} ea
                            {" @ "}
                            {formatMoney(line.unitCostCents)}
                            {line.supplierSku ? (
                              <span className="field-hint">
                                {" "}
                                · {line.supplierSku}
                              </span>
                            ) : null}
                            {" — "}
                            {it?.name}
                          </li>
                        );
                      })}
                    </ul>
                    <p className="field-hint">
                      {qty.received} of {qty.ordered} ea received
                      {po.expectedAt
                        ? ` · expected ${new Date(po.expectedAt).toLocaleDateString(
                            "en-US",
                            { month: "short", day: "numeric" },
                          )}`
                        : ""}
                      {po.note ? ` — ${po.note}` : ""}
                    </p>
                    {canWarehouse ? (
                      <div className="inventory-transfer-actions inventory-po-actions">
                        {po.status === "draft" ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-tiny"
                            onClick={() => {
                              const result = markPurchaseOrderOrdered(po.id);
                              flash(
                                result.ok
                                  ? `${po.poNumber} marked ordered`
                                  : result.reason,
                              );
                            }}
                          >
                            Mark ordered
                          </button>
                        ) : null}
                        {canReceive ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-tiny"
                            onClick={() => setReceivePo(po)}
                          >
                            Receive
                          </button>
                        ) : null}
                        {po.status === "draft" || po.status === "ordered" ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-tiny"
                            onClick={() => {
                              const result = cancelPurchaseOrder(po.id);
                              flash(
                                result.ok
                                  ? `${po.poNumber} cancelled`
                                  : result.reason,
                              );
                            }}
                          >
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <p className="field-hint">
                        Warehouse receive is office-only — techs consume from their stock.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="inventory-supplier-band">
            <p className="section-kicker">Supplier book</p>
            <div className="inventory-chip-row">
              {state.suppliers
                .filter((s) => s.active)
                .map((s) => (
                  <span key={s.id} className="inventory-chip">
                    <span className="inventory-chip-sku">{s.name}</span>
                    <span>
                      {s.accountCode || "no acct"}
                      {s.phone ? ` · ${s.phone}` : ""}
                    </span>
                  </span>
                ))}
            </div>
          </div>
        </section>
      ) : null}

      {tab === "counts" ? (
        <section className="panel inventory-table-panel">
          <header className="panel-head">
            <div>
              <p className="field-hint">
                Count a location, scan to bump, then post variances to the
                ledger — no silent qty edits.
              </p>
            </div>
          </header>

          {canWarehouse ? (
            <div className="inventory-count-start-row">
              {state.locations
                .filter((l) => visibleStockLocations(state).some((row) => row.id === l.id) || l.active)
                .map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    onClick={() => {
                      const existing = state.counts.find(
                        (c) =>
                          c.locationId === loc.id && c.status === "draft",
                      );
                      if (existing) {
                        setCountLocationId(existing.id);
                        flash(`Resumed draft count for ${stockLocationLabel(loc)}`);
                        return;
                      }
                      const result = startCount({ locationId: loc.id });
                      if (!result.ok) {
                        flash(result.reason);
                        return;
                      }
                      const draft = result.state.counts.find(
                        (c) =>
                          c.locationId === loc.id && c.status === "draft",
                      );
                      setCountLocationId(draft?.id ?? null);
                      flash(`Cycle count started for ${stockLocationLabel(loc)}`);
                    }}
                  >
                    Count {stockLocationLabel(loc)}
                  </button>
                ))}
            </div>
          ) : (
            <p className="field-hint">
              Cycle counts are office-only — techs consume from their stock.
            </p>
          )}

          {!state.counts.length ? (
            <p className="empty-hint">
              No counts yet — start one for the warehouse or a tech.
            </p>
          ) : (
            <ul className="inventory-transfer-list">
              {state.counts.map((count) => {
                const loc = state.locations.find(
                  (l) => l.id === count.locationId,
                );
                const variance = count.lines.reduce(
                  (sum, line) =>
                    sum + Math.abs(line.countedQty - line.systemQty),
                  0,
                );
                return (
                  <li key={count.id} className="inventory-transfer-card">
                    <div className="inventory-transfer-top">
                      <span
                        className={`status-pill status-count-${count.status}`}
                      >
                        {count.status}
                      </span>
                      <strong>{loc ? stockLocationLabel(loc) : count.locationId}</strong>
                      <span className="field-hint">
                        {count.lines.length} lines · {variance} abs variance
                      </span>
                    </div>
                    <p className="field-hint">
                      {count.countedByName}
                      {count.postedAt
                        ? ` · posted ${new Date(count.postedAt).toLocaleString(
                            "en-US",
                            {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            },
                          )}`
                        : ` · started ${new Date(
                            count.createdAt,
                          ).toLocaleString("en-US", {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}`}
                      {count.note ? ` — ${count.note}` : ""}
                    </p>
                    <div className="inventory-transfer-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-tiny"
                        onClick={() => setCountLocationId(count.id)}
                      >
                        {count.status === "draft" ? "Continue" : "View"}
                      </button>
                      {count.status === "draft" && canWarehouse ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-tiny"
                          onClick={() => {
                            void discardCount(count.id).then((result) => {
                              flash(
                                result.ok
                                  ? "Draft count discarded"
                                  : result.reason,
                              );
                            });
                          }}
                        >
                          Discard
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "transfers" ? (
        <section className="panel inventory-table-panel">
          {!state.transfers.length ? (
            <p className="empty-hint">
              No transfers yet — request warehouse → tech stock from here.
            </p>
          ) : (
            <ul className="inventory-transfer-list">
              {state.transfers.map((xfer) => (
                <li key={xfer.id} className="inventory-transfer-card">
                  <div className="inventory-transfer-top">
                    <span className={`status-pill status-${xfer.status}`}>
                      {xfer.status}
                    </span>
                    <span className="field-hint">
                      {locName(xfer.fromLocationId)} → {locName(xfer.toLocationId)}
                    </span>
                  </div>
                  <ul className="inventory-transfer-lines">
                    {xfer.lines.map((line) => {
                      const it = itemById(line.itemId);
                      return (
                        <li key={`${xfer.id}-${line.itemId}`}>
                          <strong>{it?.sku ?? line.itemId}</strong> · {line.qty} ea
                          {" — "}
                          {it?.name}
                        </li>
                      );
                    })}
                  </ul>
                  {xfer.note ? <p className="field-hint">{xfer.note}</p> : null}
                  <p className="field-hint">
                    Requested by {xfer.requestedByName}
                    {xfer.fulfilledAt
                      ? ` · fulfilled by ${xfer.fulfilledByName}`
                      : ""}
                  </p>
                  {xfer.status === "requested" && canWarehouse ? (
                    <div className="inventory-transfer-actions">
                      <label className="field inventory-inline-field">
                        <span className="field-label">Shortage reason (if needed)</span>
                        <input
                          className="field-control"
                          value={shortageReason}
                          onChange={(e) => setShortageReason(e.target.value)}
                          placeholder="Required only if from-location is short"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-primary btn-tiny"
                        onClick={() => {
                          const result = fulfillTransfer(xfer.id, {
                            shortageReason: shortageReason || undefined,
                          });
                          if (!result.ok) {
                            flash(result.reason);
                            return;
                          }
                          setShortageReason("");
                          flash("Transfer fulfilled — ledger updated");
                        }}
                      >
                        Fulfill
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        onClick={() => {
                          const result = cancelTransfer(xfer.id);
                          flash(result.ok ? "Transfer cancelled" : result.reason);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "ledger" ? (
        <section className="panel inventory-table-panel">
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>SKU</th>
                  <th>Qty</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Who / why</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((m) => {
                  const it = itemById(m.itemId);
                  return (
                    <ClickableRow
                      as="tr"
                      key={m.id}
                      href={`/inventory/${m.itemId}`}
                    >
                      <td className="inventory-mono">
                        {new Date(m.createdAt).toLocaleString("en-US", {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </td>
                      <td>{movementLabel(m.movementType)}</td>
                      <td>
                        <Link href={`/inventory/${m.itemId}`} className="inventory-sku-link">
                          {it?.sku ?? m.itemId}
                        </Link>
                      </td>
                      <td>{m.qty} ea</td>
                      <td>{locName(m.fromLocationId)}</td>
                      <td>{locName(m.toLocationId)}</td>
                      <td>
                        <span>{m.actorName}</span>
                        {m.note ? <span className="field-hint"> — {m.note}</span> : null}
                        {m.shortageReason ? (
                          <span className="inventory-shortage-flag">
                            {" "}
                            Override: {m.shortageReason}
                          </span>
                        ) : null}
                        {m.jobId && !m.note.includes(m.jobId) ? (
                          <span className="field-hint">
                            {" "}
                            ·{" "}
                            <Link href={`/jobs/${m.jobId}`}>job</Link>
                          </span>
                        ) : m.jobId ? (
                          <span className="field-hint">
                            {" "}
                            ·{" "}
                            <Link href={`/jobs/${m.jobId}`}>open job</Link>
                          </span>
                        ) : null}
                      </td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!ledger.length ? (
            <p className="empty-hint">No movements match.</p>
          ) : null}
        </section>
      ) : null}

      {itemCreateOpen && canWarehouse ? (
        <InventoryItemCreateSheet
          suppliers={state.suppliers}
          onClose={() => setItemCreateOpen(false)}
          onCreated={(itemId, sku) => {
            setItemCreateOpen(false);
            selectTab("catalog");
            flash(`Created ${sku}`);
            router.push(`/inventory/${itemId}`);
          }}
        />
      ) : null}

      {poCreateOpen && warehouse && canWarehouse ? (
        <InventoryPoSheet
          suppliers={state.suppliers}
          items={state.items}
          warehouse={warehouse}
          saving={poSaving}
          onClose={() => setPoCreateOpen(false)}
          onSubmit={(payload) => {
            if (poSavingRef.current) return;
            poSavingRef.current = true;
            setPoSaving(true);
            void createPurchaseOrder(payload)
              .then((result) => {
                if (!result.ok) {
                  flash(result.reason);
                  return;
                }
                setPoCreateOpen(false);
                selectTab("orders");
                flash(
                  payload.markOrdered
                    ? "PO created and marked ordered"
                    : "Draft PO saved",
                );
              })
              .finally(() => {
                poSavingRef.current = false;
                setPoSaving(false);
              });
          }}
        />
      ) : null}

      {receivePo && canWarehouse ? (
        <InventoryPoReceiveSheet
          state={state}
          po={receivePo}
          onClose={() => setReceivePo(null)}
          onSubmit={(lines) => {
            const result = receivePurchaseOrder({
              poId: receivePo.id,
              lines,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            const updated = result.state.purchaseOrders.find(
              (p) => p.id === receivePo.id,
            );
            setReceivePo(null);
            selectTab("orders");
            flash(
              updated?.status === "received"
                ? `${receivePo.poNumber} fully received — costs updated`
                : `${receivePo.poNumber} partial receive posted`,
            );
          }}
        />
      ) : null}

      {receiveOpen && warehouse && canWarehouse ? (
        <InventoryMoveSheet
          mode="receive"
          locations={state.locations}
          items={state.items}
          defaultToId={warehouse.id}
          onClose={() => setReceiveOpen(false)}
          onSubmit={({ itemId, locationId, qty, note }) => {
            const result = receiveStock({
              itemId,
              toLocationId: locationId,
              qty,
              note,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setReceiveOpen(false);
            flash(`Received ${qty} ea`);
          }}
        />
      ) : null}

      {transferOpen ? (
        <InventoryMoveSheet
          mode="transfer"
          locations={state.locations}
          items={state.items}
          defaultFromId={warehouse?.id}
          defaultToId={
            state.locations.find((l) => l.locationType === "truck")?.id
          }
          onClose={() => setTransferOpen(false)}
          onSubmit={({ itemId, fromLocationId, locationId, qty, note }) => {
            if (!fromLocationId) {
              flash("Pick a from location");
              return;
            }
            const result = requestTransfer({
              fromLocationId,
              toLocationId: locationId,
              lines: [{ itemId, qty }],
              note,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setTransferOpen(false);
            selectTab("transfers");
            flash("Transfer requested");
          }}
        />
      ) : null}

      {countLocationId ? (
        <InventoryCountPanel
          countId={countLocationId}
          onClose={() => setCountLocationId(null)}
          onPosted={() => {
            setCountLocationId(null);
            flash("Count posted — variances written to ledger");
          }}
        />
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
