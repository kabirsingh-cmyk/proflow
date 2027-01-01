"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useCan } from "@/components/auth/RoleGate";
import {
  activePriceBookItems,
  ensurePriceBookHydrated,
  formatPriceBookMoney,
  getPriceBookSnapshot,
  getServerPriceBookSnapshot,
  ITEM_TYPE_LABELS,
  reloadPriceBook,
  subscribePriceBook,
  type PriceBookItem,
} from "@/lib/price-book";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  getServerInventorySnapshot,
  subscribeInventory,
} from "@/lib/inventory";
import { bookItemSku } from "@/lib/item-pricing";

type Props = {
  open: boolean;
  onClose: () => void;
  onPick: (item: PriceBookItem) => void;
  title?: string;
};

export function PriceBookPicker({
  open,
  onClose,
  onPick,
  title = "Add from price book",
}: Props) {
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
  const canSeePrices = useCan("nav.priceBook");
  const [query, setQuery] = useState("");
  const [wasOpen, setWasOpen] = useState(false);
  const [readyToPick, setReadyToPick] = useState(false);
  const [pricesMayBeOutOfDate, setPricesMayBeOutOfDate] = useState(false);

  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;

  if (open && !wasOpen) {
    setWasOpen(true);
    setQuery("");
    setReadyToPick(offline);
    setPricesMayBeOutOfDate(offline);
    void ensureInventoryHydrated();
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  useEffect(() => {
    if (!open || offline) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setReadyToPick(true);
      setPricesMayBeOutOfDate(true);
    }, 3000);
    void ensurePriceBookHydrated()
      .then(() => reloadPriceBook())
      .then((ok) => {
        if (cancelled) return;
        window.clearTimeout(timer);
        setReadyToPick(true);
        setPricesMayBeOutOfDate(!ok);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, offline]);

  const items = useMemo(() => {
    const base = activePriceBookItems(state);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        bookItemSku(
          row,
          inventory.items.find((part) => part.id === row.inventoryItemId),
        )
          .toLowerCase()
          .includes(q) ||
        row.description.toLowerCase().includes(q),
    );
  }, [state, query, inventory.items]);

  if (!open) return null;

  return (
    <div
      className="price-book-picker-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="price-book-picker-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="price-book-picker-head">
          <div>
            <h2 className="panel-title">{title}</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        {pricesMayBeOutOfDate && canSeePrices ? (
          <p className="field-hint" role="status">
            Prices may be out of date
          </p>
        ) : null}

        <input
          className="field-control"
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search catalog…"
          aria-label="Search price book"
        />

        {items.length === 0 ? (
          <div className="checklists-empty">
            <p className="field-hint">
              No active items match.{" "}
              <Link href="/price-book/new" className="text-link">
                Create one
              </Link>
            </p>
          </div>
        ) : (
          <ul className="price-book-picker-list">
            {items.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="price-book-picker-row"
                  disabled={!readyToPick}
                  onClick={() => {
                    if (!readyToPick) return;
                    onPick(row);
                    onClose();
                  }}
                >
                  <span className="price-book-picker-row-main">
                    <strong>{row.name}</strong>
                    <span>
                      {ITEM_TYPE_LABELS[row.itemType]}
                      {row.category ? ` · ${row.category}` : ""}
                    </span>
                  </span>
                  <strong className="price-book-picker-price">
                    {formatPriceBookMoney(row.unitCents)}
                  </strong>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
