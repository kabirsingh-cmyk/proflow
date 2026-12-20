"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  cancelPurchaseOrder,
  cancelTransfer,
  createPurchaseOrder,
  discardCount,
  ensureInventoryHydrated,
  fulfillTransfer,
  formatMoney,
  getInventorySnapshot,
  getInventorySyncError,
  getServerInventorySnapshot,
  lowStockItems,
  marginPercent,
  markPurchaseOrderOrdered,
  movementLabel,
  openPurchaseOrders,
  poStatusLabel,
  purchaseOrderOpenQty,
  receivePurchaseOrder,
  receiveStock,
  requestTransfer,
  searchItems,
  startCount,
  subscribeInventory,
  supplierById,
  totalQty,
  type InventoryItem,
  type InventoryLocation,
  type InventoryPurchaseOrder,
} from "@/lib/inventory";
import { InventoryCountPanel } from "@/components/inventory/InventoryCountPanel";
import { InventoryItemCreateSheet } from "@/components/inventory/InventoryItemCreateSheet";
import { InventoryMoveSheet } from "@/components/inventory/InventoryMoveSheet";
import { InventoryPoReceiveSheet } from "@/components/inventory/InventoryPoReceiveSheet";
import { InventoryPoSheet } from "@/components/inventory/InventoryPoSheet";
import { InventorySuggestionsPanel } from "@/components/inventory/InventorySuggestionsPanel";
import { SkuScanField } from "@/components/inventory/SkuScanField";
import { PartsShopQueue } from "@/components/parts/PartsShopQueue";
import {
  inventoryTabsForRole,
  type InventoryStockTab,
  type InventoryTab,
} from "@/lib/nav-moves";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  getPriceBookSnapshot,
  getServerPriceBookSnapshot,
  subscribePriceBook,
  formatPriceBookMoney,
} from "@/lib/price-book";
import { canSeeLinkedPriceBookPrice, pricesDiffer } from "@/lib/items-page";

type TabId = InventoryStockTab;

export function InventoryPage({
  embedded = false,
  section,
}: {
  embedded?: boolean;
  section?: InventoryTab;
} = {}) {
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
  const [stockTab, setStockTab] = useState<TabId>("catalog");
  const allowedTabs = inventoryTabsForRole(workspace.membershipRole);
  const wantsParts = (section ?? (searchParams.get("tab") === "parts" ? "parts" : stockTab)) === "parts";
  const tab: InventoryTab = section
    ? allowedTabs.includes(section)
      ? section
      : (allowedTabs[0] ?? "catalog")
    : wantsParts && allowedTabs.includes("parts")
      ? "parts"
      : allowedTabs.includes(stockTab)
        ? stockTab
        : (allowedTabs[0] ?? "catalog");
  const [query, setQuery] = useState("");
  const [locationFilter, setLocationFilter] = useState<string>("all");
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

  useEffect(() => {
    void ensureInventoryHydrated();
    if (!canSeeLinkedPriceBookPrice(workspace.membershipRole)) return;
    void import("@/lib/price-book").then((mod) => mod.ensurePriceBookHydrated());
  }, [workspace.membershipRole]);

  useEffect(() => {
    if (embedded || allowedTabs.length === 0) return;
    if (wantsParts && !allowedTabs.includes("parts") && allowedTabs.includes("catalog")) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      const qs = params.toString();
      router.replace(qs ? `/items?${qs}` : "/items?tab=stock");
      return;
    }
    if (!wantsParts && !allowedTabs.includes("catalog") && allowedTabs.includes("parts")) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", "parts");
      router.replace(`/items?${params.toString()}`);
    }
  }, [embedded, workspace.membershipRole, wantsParts, router, searchParams]);

  function selectTab(next: InventoryTab) {
    const params = new URLSearchParams(searchParams.toString());
    const tabName = next === "catalog" ? "stock" : next;
    params.set("tab", tabName);
    if (!embedded) setStockTab(next === "parts" ? stockTab : next);
    router.replace(`/items?${params.toString()}`);
  }

  const syncError = hydrated ? getInventorySyncError() : null;

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const low = useMemo(() => lowStockItems(state), [state]);
  const items = useMemo(
    () => searchItems(state, query),
    [state, query],
  );
  const openPos = useMemo(() => openPurchaseOrders(state), [state]);

  const openTransfers = state.transfers.filter((t) => t.status === "requested");
  const draftCounts = state.counts.filter((c) => c.status === "draft");
  const warehouse = state.locations.find((l) => l.locationType === "warehouse");

  const locationRows = useMemo(() => {
    return state.locations
      .filter((l) => l.active)
      .map((loc) => {
        const lines = state.balances.filter(
          (b) => b.locationId === loc.id && b.qty !== 0,
        );
        const skus = lines.length;
        const units = lines.reduce((sum, b) => sum + b.qty, 0);
        return { loc, skus, units };
      });
  }, [state]);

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
    return state.locations.find((l) => l.id === id)?.name ?? id;
  }

  function itemById(id: string): InventoryItem | undefined {
    return state.items.find((i) => i.id === id);
  }

  return (
    <div className={`${embedded ? "inventory-page ledger-list" : "profile-page settings-page inventory-page ledger-list"}${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          {embedded ? null : <h1 className="page-title">Inventory</h1>}
          <p className="page-summary">
            <strong>{state.items.filter((i) => i.active).length}</strong> SKUs ·{" "}
            <strong>{openPos.length}</strong> open POs ·{" "}
            <strong>{openTransfers.length}</strong> transfers ·{" "}
            <strong>{draftCounts.length}</strong> draft counts ·{" "}
            <strong>{low.length}</strong> low stock
          </p>
        </div>
        {tab === "parts" ? null : (
        <div className="hero-actions">
          {canWarehouse ? (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  selectTab("catalog");
                  setItemCreateOpen(true);
                }}
              >
                Add item
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPoCreateOpen(true)}
              >
                New PO
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  selectTab("orders");
                  const next = openPos.find(
                    (p) => p.status === "ordered" || p.status === "partial",
                  );
                  if (next) setReceivePo(next);
                }}
              >
                Receive PO
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setReceiveOpen(true)}
              >
                Quick receive
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => selectTab("counts")}
              >
                Cycle counts
                {draftCounts.length ? ` (${draftCounts.length})` : ""}
              </button>
            </>
          ) : null}
          <button
            type="button"
            className={canWarehouse ? "btn btn-ghost" : "btn btn-primary"}
            onClick={() => setTransferOpen(true)}
          >
            Request transfer
          </button>
        </div>
        )}
      </section>

      {syncError ? (
        <p className="module-sync-error" role="status">
          Sync failed — Postgres is source of truth: {syncError}
        </p>
      ) : null}

      {tab === "parts" ? null : (
      <InventorySuggestionsPanel
        state={state}
        onAccepted={flash}
        onOpenTransfers={() => selectTab("transfers")}
      />
      )}

      {tab !== "parts" && low.length ? (
        <section className="panel inventory-low-band" aria-label="Low stock">
          <p className="section-kicker">Reorder signal</p>
          <div className="inventory-chip-row">
            {low.slice(0, 8).map((item) => (
              <Link
                key={item.id}
                href={`/inventory/${item.id}`}
                className="inventory-chip is-warn"
              >
                <span className="inventory-chip-sku">{item.sku}</span>
                <span>
                  {totalQty(state, item.id)} / {item.reorderAt} ea
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {embedded ? null : (
      <div className="settings-tabs inventory-tabs" role="tablist">
        {(
          [
            ["catalog", "Catalog"],
            ["orders", `Orders${openPos.length ? ` (${openPos.length})` : ""}`],
            ["locations", "Locations"],
            [
              "counts",
              `Counts${draftCounts.length ? ` (${draftCounts.length})` : ""}`,
            ],
            ["transfers", `Transfers${openTransfers.length ? ` (${openTransfers.length})` : ""}`],
            ["ledger", "Ledger"],
            ["parts", "Parts"],
          ] as const
        )
          .filter(([id]) => allowedTabs.includes(id))
          .map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`settings-tab${tab === id ? " is-active" : ""}`}
            onClick={() => selectTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      )}

      {tab === "parts" ? <PartsShopQueue embedded /> : null}

      {tab !== "parts" && (tab === "catalog" || tab === "ledger") && (
        <div className="inventory-toolbar ledger-filters">
          <SkuScanField
            className="inventory-search"
            label="Search SKU, barcode, or name"
            value={query}
            onChange={setQuery}
            state={state}
            placeholder="e.g. BC-HVAC-TH-WIFI, thermostat…"
            hint="USB scanner types here + Enter. Tap Scan for camera."
            onResolved={(hit) => setQuery(hit.sku)}
          />
          {tab === "ledger" ? (
            <label className="field">
              <span className="field-label">Location</span>
              <select
                className="field-control"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
              >
                <option value="all">All locations</option>
                {state.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      )}

      {tab === "catalog" ? (
        <section className="panel inventory-table-panel">
          <header className="panel-head">
            <div>
              <h2 className="panel-title">Catalog</h2>
            </div>
            {canWarehouse ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setItemCreateOpen(true)}
              >
                Add item
              </button>
            ) : null}
          </header>
          <div className="inventory-table-wrap">
            <table className="inventory-table inventory-table-dense">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Name</th>
                  <th>Barcode</th>
                  <th>Supplier</th>
                  <th>Supp. SKU</th>
                  <th className="num">On hand</th>
                  <th className="num">Reorder</th>
                  <th className="num">Sell</th>
                  <th className="num">Last cost</th>
                  <th className="num">Margin</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const onHand = totalQty(state, row.id);
                  const lowRow = row.reorderAt > 0 && onHand <= row.reorderAt;
                  const supplier = supplierById(state, row.supplierId);
                  const margin = marginPercent(row);
                  const lastCost = row.lastCostCents || row.costCents;
                  return (
                    <tr key={row.id} className={lowRow ? "is-warn-row" : undefined}>
                      <td>
                        <Link href={`/inventory/${row.id}`} className="inventory-sku-link">
                          {row.sku}
                        </Link>
                      </td>
                      <td>
                        <Link href={`/inventory/${row.id}`}>{row.name}</Link>
                        {row.category ? ` · ${row.category}` : ""}
                      </td>
                      <td className="inventory-mono">{row.barcode || "—"}</td>
                      <td>{supplier?.name ?? "—"}</td>
                      <td className="inventory-mono">
                        {row.supplierSku || "—"}
                      </td>
                      <td className="num">
                        <strong>{onHand}</strong> ea
                      </td>
                      <td className="num">{row.reorderAt || "—"}</td>
                      <td className="num">
                        {formatMoney(row.priceCents)}
                        {canSeeLinkedPriceBookPrice(workspace.membershipRole)
                          ? (() => {
                              const linked = priceBook.items.find(
                                (book) =>
                                  book.inventoryItemId === row.id &&
                                  !book.archived,
                              );
                              if (!linked) return null;
                              const differ = pricesDiffer(
                                linked.unitCents,
                                row.priceCents,
                              );
                              return (
                                <span
                                  className="field-hint"
                                  title="Quotes and invoices use the price-book price."
                                >
                                  {` · Price book ${formatPriceBookMoney(linked.unitCents)}`}
                                  {differ ? " · Prices differ" : ""}
                                </span>
                              );
                            })()
                          : null}
                      </td>
                      <td className="num">
                        <span className="inventory-mono">
                          {formatMoney(lastCost)}
                        </span>
                        {row.lastReceivedAt
                          ? ` · recv ${new Date(row.lastReceivedAt).toLocaleDateString(
                              "en-US",
                              { month: "short", day: "numeric" },
                            )}`
                          : ""}
                      </td>
                      <td className="num">
                        {margin == null ? "—" : `${margin}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!items.length ? (
            <div className="checklists-empty inventory-catalog-empty">
              <p className="empty-title">
                {query.trim()
                  ? "No parts match that search"
                  : "No catalog items yet"}
              </p>
              <p className="field-hint">
                {query.trim()
                  ? "Try another SKU, name, or barcode — or add a new item."
                  : "Add a SKU to the warehouse catalog, then receive stock or open a PO."}
              </p>
              {canWarehouse ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setItemCreateOpen(true)}
                >
                  Add item
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === "orders" ? (
        <section className="panel inventory-table-panel">
          <header className="panel-head">
            <div>
              <h2 className="panel-title">Purchase orders</h2>
            </div>
            {canWarehouse ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setPoCreateOpen(true)}
              >
                New PO
              </button>
            ) : null}
          </header>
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
                        Warehouse receive is office-only — techs consume from truck.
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

      {tab === "locations" ? (
        <div className="inventory-location-grid">
          {locationRows.map(({ loc, skus, units }) => (
            <LocationCard
              key={loc.id}
              loc={loc}
              skus={skus}
              units={units}
              stateBalances={state.balances}
              items={state.items}
              onCount={
                canWarehouse
                  ? () => {
                      const result = startCount({ locationId: loc.id });
                      if (!result.ok) {
                        flash(result.reason);
                        return;
                      }
                      const draft = result.state.counts.find(
                        (c) => c.locationId === loc.id && c.status === "draft",
                      );
                      setCountLocationId(draft?.id ?? null);
                      flash(`Cycle count started for ${loc.name}`);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}

      {tab === "counts" ? (
        <section className="panel inventory-table-panel">
          <header className="panel-head">
            <div>
              <h2 className="panel-title">Cycle counts</h2>
              <p className="field-hint">
                Count a location, scan to bump, then post variances to the
                ledger — no silent qty edits.
              </p>
            </div>
          </header>

          {canWarehouse ? (
            <div className="inventory-count-start-row">
              {state.locations
                .filter((l) => l.active)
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
                        flash(`Resumed draft count for ${loc.name}`);
                        return;
                      }
                      const result = startCount({
                        locationId: loc.id,
                        countedByName: "Greg Edwards",
                      });
                      if (!result.ok) {
                        flash(result.reason);
                        return;
                      }
                      const draft = result.state.counts.find(
                        (c) =>
                          c.locationId === loc.id && c.status === "draft",
                      );
                      setCountLocationId(draft?.id ?? null);
                      flash(`Cycle count started for ${loc.name}`);
                    }}
                  >
                    Count {loc.name}
                  </button>
                ))}
            </div>
          ) : (
            <p className="field-hint">
              Cycle counts are office-only — techs consume from truck stock.
            </p>
          )}

          {!state.counts.length ? (
            <p className="empty-hint">
              No counts yet — start one for the warehouse or a van.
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
                      <strong>{loc?.name ?? count.locationId}</strong>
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
                            const result = discardCount(count.id);
                            flash(
                              result.ok
                                ? "Draft count discarded"
                                : result.reason,
                            );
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
          <header className="panel-head">
            <div>
              <h2 className="panel-title">Transfer queue</h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => setTransferOpen(true)}
            >
              New request
            </button>
          </header>
          {!state.transfers.length ? (
            <p className="empty-hint">
              No transfers yet — request warehouse → truck stock from here.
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
                    <tr key={m.id}>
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
                            <Link href={`/schedule/${m.jobId}`}>job</Link>
                          </span>
                        ) : m.jobId ? (
                          <span className="field-hint">
                            {" "}
                            ·{" "}
                            <Link href={`/schedule/${m.jobId}`}>open job</Link>
                          </span>
                        ) : null}
                      </td>
                    </tr>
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
          onClose={() => setPoCreateOpen(false)}
          onSubmit={(payload) => {
            const result = createPurchaseOrder(payload);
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
            const item = state.items.find((i) => i.id === itemId);
            const result = receiveStock({
              itemId,
              toLocationId: locationId,
              qty,
              note,
              unitCostCents: item?.lastCostCents || item?.costCents,
              supplierSku: item?.supplierSku,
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

function LocationCard({
  loc,
  skus,
  units,
  stateBalances,
  items,
  onCount,
}: {
  loc: InventoryLocation;
  skus: number;
  units: number;
  stateBalances: ReturnType<typeof getInventorySnapshot>["balances"];
  items: InventoryItem[];
  onCount?: () => void;
}) {
  const top = stateBalances
    .filter((b) => b.locationId === loc.id && b.qty > 0)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  return (
    <article className="panel inventory-location-card">
      <header className="panel-head">
        <div>
          <h2 className="panel-title">{loc.name}</h2>
        </div>
        {onCount ? (
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onCount}>
            Cycle count
          </button>
        ) : null}
      </header>
      <p className="field-hint">
        {skus} SKUs · {units} units on hand
        {loc.techMemberId ? ` · tech ${loc.techMemberId}` : ""}
      </p>
      <ul className="inventory-location-top">
        {top.map((b) => {
          const it = items.find((i) => i.id === b.itemId);
          return (
            <li key={`${b.locationId}-${b.itemId}`}>
              <Link href={`/inventory/${b.itemId}`}>
                <strong>{it?.sku}</strong> {it?.name}
              </Link>
              <span>{b.qty} ea</span>
            </li>
          );
        })}
        {!top.length ? <li className="field-hint">Empty — transfer stock in.</li> : null}
      </ul>
    </article>
  );
}
