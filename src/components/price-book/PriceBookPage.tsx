"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ColdStartPriceBook } from "@/components/price-book/ColdStartPriceBook";
import {
  ensureInventoryHydrated,
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  subscribeInventory,
} from "@/lib/inventory";
import {
  marginBps,
  normalizeTargetMarginBps,
} from "@/lib/margin-drift";
import {
  activePriceBookItems,
  archivePriceBookItem,
  duplicatePriceBookItem,
  ensurePriceBookHydrated,
  formatPriceBookMoney,
  getPriceBookSnapshot,
  getPriceBookSyncError,
  getServerPriceBookSnapshot,
  ITEM_TYPE_LABELS,
  restorePriceBookItem,
  subscribePriceBook,
  type PriceBookItem,
} from "@/lib/price-book";
import { pricesDiffer } from "@/lib/items-page";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";

export function PriceBookPage({ embedded = false }: { embedded?: boolean } = {}) {
  const state = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
  );
  const inventory = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [listTick, setListTick] = useState(0);

  useEffect(() => {
    void ensurePriceBookHydrated();
    void ensureInventoryHydrated();
  }, []);

  const targetBps = normalizeTargetMarginBps(settings.targetMarginBps);
  const costByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of inventory.items) {
      const cost = item.lastCostCents || item.costCents;
      if (cost > 0) map.set(item.id, cost);
    }
    return map;
  }, [inventory.items]);

  const syncError = hydrated ? getPriceBookSyncError() : null;

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }

  const items = useMemo(() => {
    void listTick;
    const base = showArchived
      ? state.items.filter((row) => row.archived)
      : activePriceBookItems(state);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        ITEM_TYPE_LABELS[row.itemType].toLowerCase().includes(q),
    );
  }, [state, query, showArchived, listTick]);

  function onDuplicate(row: PriceBookItem) {
    const copy = duplicatePriceBookItem(row.id);
    if (!copy) return;
    flash(`Duplicated as “${copy.name}”.`);
  }

  function onArchive(row: PriceBookItem) {
    if (
      !window.confirm(
        `Archive “${row.name}”? It stays off new attaches until restored.`,
      )
    ) {
      return;
    }
    archivePriceBookItem(row.id);
    flash("Item archived.");
  }

  function onRestore(row: PriceBookItem) {
    restorePriceBookItem(row.id);
    flash("Item restored.");
  }

  return (
    <div className={embedded ? "price-book-page" : "profile-page settings-page price-book-page"}>
      {toast ? <div className="toast">{toast}</div> : null}

      <header className="page-hero">
        {embedded ? <div /> : (
        <div>
          <h1 className="page-title">Price book</h1>
        </div>
        )}
        <div className="hero-actions">
          <Link href="/price-book/new" className="btn btn-primary">
            New item
          </Link>
        </div>
      </header>

      {syncError ? (
        <p className="module-sync-error" role="status">
          Sync failed — Postgres is source of truth: {syncError}
        </p>
      ) : null}

      <ColdStartPriceBook
        onAccepted={() => {
          setListTick((n) => n + 1);
          flash("Price book updated from AI draft");
        }}
      />

      <section className="panel settings-panel">
        <div className="checklists-toolbar price-book-toolbar">
          <input
            className="field-control checklists-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, category, type…"
            aria-label="Search price book"
          />
          <div
            className="settings-tabs inventory-tabs checklists-tabs"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              className={`settings-tab${!showArchived ? " is-active" : ""}`}
              aria-selected={!showArchived}
              onClick={() => setShowArchived(false)}
            >
              Active
            </button>
            <button
              type="button"
              role="tab"
              className={`settings-tab${showArchived ? " is-active" : ""}`}
              aria-selected={showArchived}
              onClick={() => setShowArchived(true)}
            >
              Archived
            </button>
          </div>
        </div>

        {!hydrated ? (
          <p className="field-hint">Loading catalog…</p>
        ) : items.length === 0 ? (
          <div className="checklists-empty">
            <p className="empty-title">
              {showArchived ? "No archived items" : "No price book items yet"}
            </p>
            <p className="field-hint">
              {showArchived
                ? "Archived items reappear here after you archive from Active."
                : "Use Build my price book above for an AI draft, or create items one at a time."}
            </p>
            {!showArchived ? (
              <Link href="/price-book/new" className="btn btn-primary">
                Create item
              </Link>
            ) : null}
          </div>
        ) : (
          <ul className="checklists-library price-book-library">
            {items.map((row) => (
              <li key={row.id} className="checklists-library-card price-book-card">
                <div className="checklists-library-main">
                  <div className="checklists-library-top">
                    <Link
                      href={`/price-book/${row.id}`}
                      className="checklists-library-name"
                    >
                      {row.name}
                    </Link>
                    {row.isSeed ? (
                      <span className="checklists-seed-chip">Seed</span>
                    ) : null}
                    <span className={`price-book-type-chip type-${row.itemType}`}>
                      {ITEM_TYPE_LABELS[row.itemType]}
                    </span>
                  </div>
                  <p className="checklists-item-meta">
                    {formatPriceBookMoney(row.unitCents)}
                    {(() => {
                      if (!row.inventoryItemId) return null;
                      const stock = inventory.items.find(
                        (item) => item.id === row.inventoryItemId,
                      );
                      if (!stock) return null;
                      const cost = stock.lastCostCents || stock.costCents;
                      const differ = pricesDiffer(row.unitCents, stock.priceCents);
                      return (
                        <span
                          title="Quotes and invoices use the price-book price."
                        >
                          {` · Stock sell ${formatMoney(stock.priceCents)}`}
                          {cost > 0 ? ` · Stock cost ${formatMoney(cost)}` : ""}
                          {differ ? " · Prices differ" : ""}
                        </span>
                      );
                    })()}
                    {(() => {
                      if (!row.inventoryItemId) return null;
                      const cost = costByItemId.get(row.inventoryItemId);
                      if (!cost) return null;
                      const bps = marginBps(row.unitCents, cost);
                      if (bps == null) return null;
                      const below = bps < targetBps;
                      return (
                        <span
                          className={
                            below
                              ? "price-book-margin is-low"
                              : "price-book-margin"
                          }
                        >
                          {` · ${(bps / 100).toFixed(0)}% margin`}
                          {below ? " (below target)" : ""}
                        </span>
                      );
                    })()}
                    {row.category ? ` · ${row.category}` : ""}
                    {row.description ? ` — ${row.description}` : ""}
                  </p>
                </div>
                <div className="checklists-library-actions">
                  <Link
                    href={`/price-book/${row.id}`}
                    className="btn btn-ghost btn-tiny"
                  >
                    Edit
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    onClick={() => onDuplicate(row)}
                  >
                    Duplicate
                  </button>
                  {showArchived ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      onClick={() => onRestore(row)}
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-tiny"
                      onClick={() => onArchive(row)}
                    >
                      Archive
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
