"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  adjustStock,
  archiveInventoryItem,
  dismissInventoryRefusal,
  ensureInventoryHydrated,
  formatMoney,
  getInventoryRefusalMessage,
  getInventorySnapshot,
  getInventorySyncError,
  reloadInventoryStock,
  getServerInventorySnapshot,
  isInventoryHydratedForOrg,
  movementLabel,
  qtyAt,
  receiveStock,
  restoreInventoryItem,
  stockLocationLabel,
  subscribeInventory,
  supplierById,
  totalQty,
  visibleStockLocations,
  warehouseLocation,
} from "@/lib/inventory";
import { InventoryMoveSheet } from "@/components/inventory/InventoryMoveSheet";
import {
  getSettingsSnapshot,
  getServerSettingsSnapshot,
  sellFromPartsMarkup,
  subscribeSettings,
} from "@/lib/settings";
import {
  ensurePriceBookHydrated,
  partPriceLabel,
  getPriceBookSnapshot,
  getPriceBookSyncError,
  getServerPriceBookSnapshot,
  isPriceBookHydratedForOrg,
  subscribePriceBook,
} from "@/lib/price-book";
import { savePart } from "@/lib/item-catalog";
import {
  marginPercent,
  partCostCents,
  partPriceCents,
} from "@/lib/item-pricing";
import { CatalogLoadStatus } from "@/components/workspace/CatalogLoadStatus";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = { itemId: string };

function moneyToCents(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function InventoryItemDetail({ itemId }: Props) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const refusalMessage = useSyncExternalStore(
    subscribeInventory,
    getInventoryRefusalMessage,
    () => null,
  );
  const syncMessage = useSyncExternalStore(
    subscribeInventory,
    getInventorySyncError,
    () => null,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const canWarehouse = useCan("action.inventoryWarehouse");
  const canSeePrices = useCan("nav.priceBook");
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const priceBook = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
  );
  const [sheet, setSheet] = useState<"receive" | "adjust" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [editingCosts, setEditingCosts] = useState(false);
  /** When true, cost changes do not overwrite sell this edit session. */
  const [priceManual, setPriceManual] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void ensureInventoryHydrated().then(() => reloadInventoryStock());
    void ensurePriceBookHydrated();
    return () => dismissInventoryRefusal();
  }, [workspace.ready, workspace.orgId]);

  const needsOrgCatalog = Boolean(workspace.orgId) && isSupabaseConfigured();
  const catalogReady =
    workspace.ready &&
    (!needsOrgCatalog ||
      (workspace.orgId != null &&
        isInventoryHydratedForOrg(workspace.orgId) &&
        isPriceBookHydratedForOrg(workspace.orgId)));
  const catalogSyncError =
    workspace.ready && needsOrgCatalog && !catalogReady
      ? getInventorySyncError() || getPriceBookSyncError()
      : null;
  const item = catalogReady
    ? state.items.find((i) => i.id === itemId)
    : undefined;
  const [costInput, setCostInput] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [supplierSku, setSupplierSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [skuInput, setSkuInput] = useState("");
  const [categoryInput, setCategoryInput] = useState("");
  const [reorderInput, setReorderInput] = useState("");
  const openedPart = useRef<{
    name: string;
    sku: string;
    category: string;
    reorderAt: number;
    supplierId: string;
    supplierSku: string;
    barcode: string;
    costCents: number;
    priceCents: number;
  } | null>(null);
  const priceCents = partPriceCents(priceBook.items, itemId);
  const [syncedItem, setSyncedItem] = useState<typeof item>(undefined);
  const [syncedPrice, setSyncedPrice] = useState(priceCents);
  const [syncedCatalogReady, setSyncedCatalogReady] = useState(false);

  if (
    !editingCosts &&
    catalogReady &&
    item &&
    (item !== syncedItem ||
      priceCents !== syncedPrice ||
      catalogReady !== syncedCatalogReady)
  ) {
    setSyncedItem(item);
    setSyncedPrice(priceCents);
    setSyncedCatalogReady(catalogReady);
    setCostInput(centsToInput(item.lastCostCents || item.costCents));
    setPriceInput(priceCents == null ? "" : centsToInput(priceCents));
    setSupplierId(item.supplierId ?? "");
    setSupplierSku(item.supplierSku);
    setBarcode(item.barcode);
    setNameInput(item.name);
    setSkuInput(item.sku);
    setCategoryInput(item.category);
    setReorderInput(String(item.reorderAt || 0));
    setPriceManual(false);
  } else if (catalogReady !== syncedCatalogReady) {
    setSyncedCatalogReady(catalogReady);
  }

  const rateCardSuggestion = useMemo(() => {
    const costCents = moneyToCents(costInput);
    return sellFromPartsMarkup(costCents, {
      enabled: settings.partsMarkupEnabled,
      tiers: settings.partsMarkupTiers,
    });
  }, [costInput, settings.partsMarkupEnabled, settings.partsMarkupTiers]);

  function applyRateCardSell() {
    if (!rateCardSuggestion) {
      flash(
        settings.partsMarkupEnabled
          ? "No rate-card tier matches this cost"
          : "Parts rate card is off — enable it in Business settings",
      );
      return;
    }
    setPriceInput(centsToInput(rateCardSuggestion.priceCents));
    setPriceManual(false);
  }

  function onCostChange(raw: string) {
    setCostInput(raw);
    if (priceManual) return;
    const costCents = moneyToCents(raw);
    const suggested = sellFromPartsMarkup(costCents, {
      enabled: settings.partsMarkupEnabled,
      tiers: settings.partsMarkupTiers,
    });
    if (suggested) setPriceInput(centsToInput(suggested.priceCents));
  }

  const balances = useMemo(
    () =>
      visibleStockLocations(state)
        .map((loc) => ({
          loc,
          qty: qtyAt(state, loc.id, itemId),
        }))
        .filter((row) => row.qty !== 0 || row.loc.locationType === "warehouse"),
    [state, itemId],
  );
  const history = useMemo(
    () => state.movements.filter((m) => m.itemId === itemId).slice(0, 40),
    [state.movements, itemId],
  );
  const relatedPos = useMemo(
    () =>
      state.purchaseOrders
        .filter((p) => p.lines.some((l) => l.itemId === itemId))
        .slice(0, 6),
    [state.purchaseOrders, itemId],
  );

  function flash(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  function locName(id: string | null) {
    if (!id) return "—";
    return stockLocationLabel(state.locations.find((l) => l.id === id));
  }

  if (!workspace.ready) {
    return (
      <div className="profile-page">
        <WorkspaceBootStatus loadingLabel="Loading part…" />
      </div>
    );
  }

  if (!catalogReady) {
    return (
      <div className="profile-page">
        <CatalogLoadStatus
          loadingLabel="Loading part…"
          error={catalogSyncError}
        />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="profile-page">
        <p className="empty-hint">Part not found.</p>
        <Link href="/inventory" className="btn btn-ghost">
          ← Stock
        </Link>
      </div>
    );
  }

  const onHand = totalQty(state, item.id);
  const low = item.reorderAt > 0 && onHand <= item.reorderAt;
  const wh = warehouseLocation(state);
  const supplier = supplierById(state, item.supplierId);
  const lastCost = partCostCents(item);
  const margin = marginPercent(priceCents, lastCost);

  return (
    <div
      className={`profile-page settings-page inventory-page${hydrated ? " is-ready" : ""}`}
    >
      {refusalMessage ? (
        <p className="module-sync-error" role="status">
          {refusalMessage}{" "}
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={() => dismissInventoryRefusal()}
          >
            Dismiss
          </button>
        </p>
      ) : null}
      {syncMessage ? (
        <p className="module-sync-error" role="status">
          Couldn&apos;t sync inventory: {syncMessage}
        </p>
      ) : null}
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/inventory">Stock</Link> · {item.category || "Part"}
          </p>
          <h1 className="page-title">{item.name}</h1>
          <p className="page-summary">
            <span className="inventory-sku-badge">{item.sku}</span>
            {" · "}
            {onHand} ea across network
            {low ? " · below reorder" : ""}
            {supplier ? ` · ${supplier.name}` : ""}
            {item.supplierSku ? ` · ${item.supplierSku}` : ""}
          </p>
        </div>
        <div className="hero-actions">
          {canWarehouse ? (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (!wh) {
                    flash("Add your warehouse to start tracking stock");
                    return;
                  }
                  setSheet("receive");
                }}
              >
                Receive
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  if (!wh) {
                    flash("Add your warehouse to start tracking stock");
                    return;
                  }
                  setSheet("adjust");
                }}
              >
                Adjust
              </button>
            </>
          ) : (
            <p className="field-hint">
              Warehouse receive is office-only. Consume from your stock on job
              complete.
            </p>
          )}
        </div>
      </section>

      <section
        className="summary-grid summary-grid-dense inventory-summary"
        aria-label="Item summary"
      >
        <div className={`panel settings-panel${low ? " inventory-warn-panel" : ""}`}>
          <p className="field-label">On hand</p>
          <p className="summary-value">{onHand}</p>
        </div>
        {canSeePrices ? (
          <>
            <div className="panel settings-panel">
              <p className="field-label">Sell</p>
              <p className="summary-value">
                {partPriceLabel(priceBook.items, item.id)}
              </p>
            </div>
            <div className="panel settings-panel">
              <p className="field-label">Last cost</p>
              <p className="summary-value">{lastCost == null ? "—" : formatMoney(lastCost)}</p>
            </div>
            <div className="panel settings-panel">
              <p className="field-label">Margin</p>
              <p className="summary-value">
                {margin == null ? "—" : `${margin}%`}
              </p>
            </div>
          </>
        ) : null}
      </section>

      <div className="inventory-detail-grid">
        <section className="panel">
          <header className="panel-head">
            <div>
              <h2 className="panel-title">
                {canSeePrices ? "Pricing truth" : "Supplier"}
              </h2>
            </div>
            {canWarehouse ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => {
                  setEditingCosts((v) => {
                    if (!v) {
                      openedPart.current = {
                        name: nameInput,
                        sku: skuInput,
                        category: categoryInput,
                        reorderAt: Math.max(0, Math.floor(Number(reorderInput) || 0)),
                        supplierId,
                        supplierSku,
                        barcode: barcode.trim(),
                        costCents: moneyToCents(costInput),
                        priceCents: moneyToCents(priceInput),
                      };
                    }
                    return !v;
                  });
                }}
              >
                {editingCosts ? "Close" : "Edit"}
              </button>
            ) : null}
          </header>
          {!editingCosts ? (
            <dl className="inventory-cost-dl">
              <div>
                <dt>Name</dt>
                <dd>{item.name}</dd>
              </div>
              <div>
                <dt>SKU</dt>
                <dd className="inventory-mono">{item.sku}</dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{item.category || "—"}</dd>
              </div>
              <div>
                <dt>Supplier</dt>
                <dd>{supplier?.name ?? "—"}</dd>
              </div>
              <div>
                <dt>Account</dt>
                <dd>{supplier?.accountCode || "—"}</dd>
              </div>
              <div>
                <dt>Supplier SKU</dt>
                <dd className="inventory-mono">{item.supplierSku || "—"}</dd>
              </div>
              <div>
                <dt>Barcode</dt>
                <dd className="inventory-mono">{item.barcode || "—"}</dd>
              </div>
              {canSeePrices ? (
                <>
                  <div>
                    <dt>Book cost</dt>
                    <dd>{formatMoney(item.costCents)}</dd>
                  </div>
                  <div>
                    <dt>Last receive cost</dt>
                    <dd>
                      {lastCost == null ? "—" : formatMoney(lastCost)}
                      {item.lastReceivedAt ? (
                        <span className="field-hint">
                          {" "}
                          ·{" "}
                          {new Date(item.lastReceivedAt).toLocaleString("en-US", {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                </>
              ) : null}
              <div>
                <dt>Reorder at</dt>
                <dd>{item.reorderAt || "—"}</dd>
              </div>
            </dl>
          ) : (
            <div className="inventory-cost-edit">
              <label className="field">
                <span className="field-label">Name</span>
                <input
                  className="field-control"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">SKU</span>
                <input
                  className="field-control"
                  value={skuInput}
                  onChange={(e) => setSkuInput(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Category</span>
                <input
                  className="field-control"
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Low-stock level</span>
                <input
                  className="field-control"
                  inputMode="numeric"
                  value={reorderInput}
                  onChange={(e) => setReorderInput(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Supplier</span>
                <select
                  className="field-control"
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                >
                  <option value="">— None —</option>
                  {state.suppliers
                    .filter((s) => s.active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Supplier SKU</span>
                <input
                  className="field-control"
                  value={supplierSku}
                  onChange={(e) => setSupplierSku(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Barcode</span>
                <input
                  className="field-control"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="UPC / EAN / Code128…"
                  autoComplete="off"
                />
              </label>
              <label className="field">
                <span className="field-label">Cost (USD)</span>
                <input
                  className="field-control"
                  inputMode="decimal"
                  value={costInput}
                  onChange={(e) => onCostChange(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Sell (USD)</span>
                <input
                  className="field-control"
                  inputMode="decimal"
                  value={priceInput}
                  onChange={(e) => {
                    setPriceManual(true);
                    setPriceInput(e.target.value);
                  }}
                />
                {settings.partsMarkupEnabled ? (
                  <span className="field-hint">
                    {rateCardSuggestion
                      ? priceManual
                        ? `Rate card suggests ${formatMoney(rateCardSuggestion.priceCents)} (+${rateCardSuggestion.tier.markupPercent}%) — `
                        : `From rate card · +${rateCardSuggestion.tier.markupPercent}% · `
                      : "No matching rate-card tier · "}
                    <button
                      type="button"
                      className="text-link"
                      onClick={applyRateCardSell}
                    >
                      Apply rate card
                    </button>
                    {" · "}
                    <Link href="/profile#parts-markup" className="text-link">
                      Edit card
                    </Link>
                  </span>
                ) : (
                  <span className="field-hint">
                    Rate card off —{" "}
                    <Link href="/profile#parts-markup" className="text-link">
                      enable in Business settings
                    </Link>
                  </span>
                )}
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving}
                onClick={async () => {
                  const costCents = moneyToCents(costInput);
                  const opened = openedPart.current;
                  const reorderAt = Math.max(0, Math.floor(Number(reorderInput) || 0));
                  const partial: Parameters<typeof savePart>[0] = { id: item.id };
                  if (!opened || nameInput !== opened.name) partial.name = nameInput;
                  if (!opened || skuInput !== opened.sku) partial.sku = skuInput;
                  if (!opened || categoryInput !== opened.category) {
                    partial.category = categoryInput;
                  }
                  if (!opened || reorderAt !== opened.reorderAt) partial.reorderAt = reorderAt;
                  if (!opened || supplierId !== opened.supplierId) {
                    partial.supplierId = supplierId || null;
                  }
                  if (!opened || supplierSku !== opened.supplierSku) {
                    partial.supplierSku = supplierSku;
                  }
                  if (!opened || barcode.trim() !== opened.barcode) {
                    partial.barcode = barcode.trim();
                  }
                  if (!opened || costCents !== opened.costCents) {
                    partial.costCents = costCents;
                    partial.lastCostCents = costCents;
                  }
                  setSaving(true);
                  const priceChanged =
                    !opened || moneyToCents(priceInput) !== opened.priceCents;
                  const result = priceChanged
                    ? await savePart(partial, moneyToCents(priceInput))
                    : await savePart(partial);
                  setSaving(false);
                  if (!result.ok) {
                    flash(result.reason);
                    return;
                  }
                  setEditingCosts(false);
                  setPriceManual(false);
                  flash("Supplier cost saved");
                }}
              >
                Save part
              </button>
              {item.active ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    const result = await archiveInventoryItem(item.id);
                    setSaving(false);
                    if (!result.ok) {
                      flash(result.reason);
                      return;
                    }
                    flash("Part archived");
                  }}
                >
                  Archive
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    const result = await restoreInventoryItem(item.id);
                    setSaving(false);
                    if (!result.ok) {
                      flash(result.reason);
                      return;
                    }
                    flash("Part restored");
                  }}
                >
                  Restore
                </button>
              )}
            </div>
          )}

          {canSeePrices && relatedPos.length ? (
            <div className="inventory-related-pos">
              <p className="section-kicker">On purchase orders</p>
              <ul className="inventory-history-list">
                {relatedPos.map((po) => {
                  const line = po.lines.find((l) => l.itemId === itemId)!;
                  return (
                    <li key={po.id}>
                      <div className="inventory-history-main">
                        <strong>{po.poNumber}</strong>
                        <span className={`status-pill status-po-${po.status}`}>
                          {po.status}
                        </span>
                      </div>
                      <p className="field-hint">
                        {line.qtyReceived}/{line.qtyOrdered} ea @{" "}
                        {formatMoney(line.unitCostCents)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="panel">
          <header className="panel-head">
            <div>
              <h2 className="panel-title">By location</h2>
            </div>
          </header>
          <ul className="inventory-balance-list">
            {balances.map(({ loc, qty }) => (
              <li key={loc.id}>
                <div>
                  <strong>{stockLocationLabel(loc)}</strong>
                  <p className="field-hint">
                    {loc.locationType === "warehouse" ? "Warehouse" : "Stock"}
                  </p>
                </div>
                <span className={qty <= 0 ? "is-warn-text" : undefined}>
                  {qty} ea
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel inventory-history-panel">
          <header className="panel-head">
            <div>
              <h2 className="panel-title">Movement history</h2>
            </div>
          </header>
          {!history.length ? (
            <p className="empty-hint">No movements yet for this SKU.</p>
          ) : (
            <ul className="inventory-history-list">
              {history.map((m) => (
                <li key={m.id}>
                  <div className="inventory-history-main">
                    <strong>{movementLabel(m.movementType)}</strong>
                    <span>{m.qty} ea</span>
                  </div>
                  <p className="field-hint">
                    {locName(m.fromLocationId)} → {locName(m.toLocationId)} ·{" "}
                    {m.actorName}
                    {m.note ? ` — ${m.note}` : ""}
                    {m.shortageReason
                      ? ` · override: ${m.shortageReason}`
                      : ""}
                    {m.purchaseOrderId ? " · via PO" : ""}
                    {m.jobId ? (
                      <>
                        {" · "}
                        <Link href={`/jobs/${m.jobId}`}>open job</Link>
                      </>
                    ) : null}
                  </p>
                  <p className="inventory-mono field-hint">
                    {new Date(m.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {sheet === "receive" && wh && canWarehouse ? (
        <InventoryMoveSheet
          mode="receive"
          locations={state.locations}
          items={state.items}
          lockedItemId={item.id}
          defaultToId={wh.id}
          onClose={() => setSheet(null)}
          onSubmit={({ itemId: id, locationId, qty, note }) => {
            const result = receiveStock({
              itemId: id,
              toLocationId: locationId,
              qty,
              note,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setSheet(null);
            flash(`Received ${qty} ea`);
          }}
        />
      ) : null}

      {sheet === "adjust" && canWarehouse ? (
        <InventoryMoveSheet
          mode="adjust"
          locations={state.locations}
          items={state.items}
          lockedItemId={item.id}
          defaultToId={wh?.id}
          onClose={() => setSheet(null)}
          onSubmit={({ itemId: id, locationId, note, delta, shortageReason }) => {
            if (!delta) {
              flash("Delta required");
              return;
            }
            const result = adjustStock({
              itemId: id,
              locationId,
              delta,
              note,
              shortageReason,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setSheet(null);
            flash("Adjustment posted");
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
