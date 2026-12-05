"use client";

import { useMemo, useState } from "react";
import type { InventoryItem, InventoryLocation } from "@/lib/inventory";

type Mode = "receive" | "transfer" | "adjust";

type Props = {
  mode: Mode;
  locations: InventoryLocation[];
  items: InventoryItem[];
  defaultFromId?: string;
  defaultToId?: string;
  lockedItemId?: string;
  onClose: () => void;
  onSubmit: (payload: {
    itemId: string;
    locationId: string;
    fromLocationId?: string;
    qty: number;
    note: string;
    delta?: number;
    shortageReason?: string;
  }) => void;
};

export function InventoryMoveSheet({
  mode,
  locations,
  items,
  defaultFromId,
  defaultToId,
  lockedItemId,
  onClose,
  onSubmit,
}: Props) {
  const [query, setQuery] = useState("");
  const [itemId, setItemId] = useState(lockedItemId || items[0]?.id || "");
  const [fromLocationId, setFromLocationId] = useState(defaultFromId || "");
  const [locationId, setLocationId] = useState(
    defaultToId || locations[0]?.id || "",
  );
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [shortageReason, setShortageReason] = useState("");
  const [adjustSign, setAdjustSign] = useState<"add" | "remove">("add");

  const choices = useMemo(() => {
    if (lockedItemId) return items.filter((i) => i.id === lockedItemId);
    const q = query.trim().toLowerCase();
    const active = items.filter((i) => i.active);
    if (!q) return active;
    return active.filter(
      (i) =>
        i.sku.toLowerCase().includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q),
    );
  }, [items, query, lockedItemId]);

  const title =
    mode === "receive"
      ? "Receive stock"
      : mode === "transfer"
        ? "Request transfer"
        : "Adjust stock";

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="visit-complete-modal panel inventory-sheet"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="visit-complete-head">
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            ←
          </button>
          <span>{title}</span>
        </header>
        <h2 className="visit-complete-title">{title}</h2>

        {!lockedItemId ? (
          <label className="field">
            <span className="field-label">Find part (SKU / name)</span>
            <input
              className="field-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search catalog…"
              autoComplete="off"
            />
          </label>
        ) : null}

        <label className="field">
          <span className="field-label">Part</span>
          <select
            className="field-control"
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            disabled={Boolean(lockedItemId)}
          >
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} — {item.name}
              </option>
            ))}
          </select>
        </label>

        {mode === "transfer" ? (
          <label className="field">
            <span className="field-label">From</span>
            <select
              className="field-control"
              value={fromLocationId}
              onChange={(e) => setFromLocationId(e.target.value)}
            >
              {locations
                .filter((l) => l.active)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}

        <label className="field">
          <span className="field-label">
            {mode === "transfer" ? "To" : "Location"}
          </span>
          <select
            className="field-control"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
          >
            {locations
              .filter((l) => l.active)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </select>
        </label>

        {mode === "adjust" ? (
          <label className="field">
            <span className="field-label">Direction</span>
            <select
              className="field-control"
              value={adjustSign}
              onChange={(e) =>
                setAdjustSign(e.target.value === "remove" ? "remove" : "add")
              }
            >
              <option value="add">Add</option>
              <option value="remove">Remove</option>
            </select>
          </label>
        ) : null}

        <label className="field">
          <span className="field-label">Qty (ea)</span>
          <input
            className="field-control"
            type="number"
            min={1}
            step={1}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        <label className="field">
          <span className="field-label">
            Note{mode === "adjust" ? " (required)" : ""}
          </span>
          <textarea
            className="field-control"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              mode === "receive"
                ? "PO / delivery ref…"
                : mode === "transfer"
                  ? "Why this truck needs stock…"
                  : "Damage, found stock, correction…"
            }
          />
        </label>

        {mode === "adjust" && adjustSign === "remove" ? (
          <label className="field">
            <span className="field-label">
              Shortage override reason (if going negative)
            </span>
            <input
              className="field-control"
              value={shortageReason}
              onChange={(e) => setShortageReason(e.target.value)}
            />
          </label>
        ) : null}

        <button
          type="button"
          className="btn btn-primary visit-cta-main"
          onClick={() => {
            if (!itemId || !locationId) return;
            onSubmit({
              itemId,
              locationId,
              fromLocationId: fromLocationId || undefined,
              qty,
              note,
              delta: mode === "adjust"
                ? adjustSign === "add"
                  ? qty
                  : -qty
                : undefined,
              shortageReason: shortageReason || undefined,
            });
          }}
        >
          {mode === "receive"
            ? "Receive"
            : mode === "transfer"
              ? "Request transfer"
              : "Post adjust"}
        </button>
      </div>
    </div>
  );
}
