"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  searchItems,
  subscribeInventory,
  type InventoryItem,
  type InventoryLocation,
  type InventorySupplier,
} from "@/lib/inventory";
import { SkuScanField } from "@/components/inventory/SkuScanField";

type DraftLine = {
  key: string;
  itemId: string;
  qtyOrdered: number;
  unitCostCents: number;
  supplierSku: string;
};

type Props = {
  suppliers: InventorySupplier[];
  items: InventoryItem[];
  warehouse: InventoryLocation;
  defaultSupplierId?: string | null;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    supplierId: string | null;
    locationId: string;
    lines: {
      itemId: string;
      qtyOrdered: number;
      unitCostCents: number;
      supplierSku: string;
    }[];
    note: string;
    expectedAt: string | null;
    markOrdered: boolean;
  }) => void;
};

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

export function InventoryPoSheet({
  suppliers,
  items,
  warehouse,
  defaultSupplierId,
  saving = false,
  onClose,
  onSubmit,
}: Props) {
  const inventoryState = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const activeSuppliers = suppliers.filter((s) => s.active);
  const [supplierId, setSupplierId] = useState(
    defaultSupplierId || activeSuppliers[0]?.id || "",
  );
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [expectedAt, setExpectedAt] = useState("");
  const [markOrdered, setMarkOrdered] = useState(true);
  const [lines, setLines] = useState<DraftLine[]>([]);

  const scopedState = useMemo(
    () => ({ ...inventoryState, items }),
    [inventoryState, items],
  );

  const choices = useMemo(() => {
    const q = query.trim();
    const active = items.filter((i) => i.active);
    if (!q) return active.slice(0, 12);
    const allowed = new Set(items.map((i) => i.id));
    return searchItems(scopedState, q)
      .filter((i) => allowed.has(i.id))
      .slice(0, 12);
  }, [items, query, scopedState]);

  const totalCents = lines.reduce(
    (sum, l) => sum + l.qtyOrdered * l.unitCostCents,
    0,
  );

  function addItem(item: InventoryItem) {
    setLines((prev) => {
      if (prev.some((l) => l.itemId === item.id)) return prev;
      return [
        ...prev,
        {
          key: `${item.id}-${prev.length}`,
          itemId: item.id,
          qtyOrdered: Math.max(1, item.reorderAt || 1),
          unitCostCents: item.lastCostCents || item.costCents || 0,
          supplierSku: item.supplierSku || "",
        },
      ];
    });
    setQuery("");
  }

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    );
  }

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="visit-complete-modal panel inventory-sheet inventory-po-sheet"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="visit-complete-head">
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            ←
          </button>
          <span>New purchase order</span>
        </header>
        <h2 className="visit-complete-title">Build PO</h2>
        <p className="field-hint">
          Multi-line order into {warehouse.name}. Scan or search to add lines;
          enter supplier unit costs by hand — no live price API.
        </p>

        <div className="inventory-po-meta">
          <label className="field">
            <span className="field-label">Supplier</span>
            <select
              className="field-control"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              <option value="">— Unassigned —</option>
              {activeSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.accountCode ? ` · ${s.accountCode}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Expected</span>
            <input
              className="field-control"
              type="date"
              value={expectedAt}
              onChange={(e) => setExpectedAt(e.target.value)}
            />
          </label>
        </div>

        <SkuScanField
          label="Add part (SKU / barcode / supplier SKU)"
          value={query}
          onChange={setQuery}
          state={scopedState}
          placeholder="Scan or search catalog…"
          hint="USB wedge Enter adds the line when the code is unique."
          onResolved={(hit) => addItem(hit)}
        />
        {query.trim() ? (
          <ul className="inventory-po-search">
            {choices.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => addItem(item)}>
                  <strong className="inventory-sku-link">{item.sku}</strong>
                  <span>{item.name}</span>
                  <span className="field-hint">
                    last {formatMoney(item.lastCostCents || item.costCents)}
                    {item.supplierSku ? ` · ${item.supplierSku}` : ""}
                  </span>
                </button>
              </li>
            ))}
            {!choices.length ? (
              <li className="field-hint">No catalog match.</li>
            ) : null}
          </ul>
        ) : null}

        <div className="inventory-po-lines">
          <div className="inventory-po-line-head" aria-hidden>
            <span>Part</span>
            <span>Qty</span>
            <span>Unit cost</span>
            <span>Ext</span>
            <span />
          </div>
          {!lines.length ? (
            <p className="empty-hint">Add lines from search — denser than a SKU grid.</p>
          ) : (
            lines.map((line) => {
              const item = items.find((i) => i.id === line.itemId);
              return (
                <div key={line.key} className="inventory-po-line">
                  <div>
                    <strong className="inventory-sku-link">
                      {item?.sku ?? line.itemId}
                    </strong>
                    <p className="field-hint">{item?.name}</p>
                    <input
                      className="field-control inventory-po-supp-sku"
                      value={line.supplierSku}
                      onChange={(e) =>
                        updateLine(line.key, { supplierSku: e.target.value })
                      }
                      placeholder="Supplier SKU"
                      aria-label="Supplier SKU"
                    />
                  </div>
                  <input
                    className="field-control inventory-qty-input"
                    type="number"
                    min={1}
                    step={1}
                    value={line.qtyOrdered}
                    onChange={(e) =>
                      updateLine(line.key, {
                        qtyOrdered: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    aria-label="Qty ordered"
                  />
                  <input
                    className="field-control inventory-cost-input"
                    inputMode="decimal"
                    value={centsToInput(line.unitCostCents)}
                    onChange={(e) =>
                      updateLine(line.key, {
                        unitCostCents: moneyToCents(e.target.value),
                      })
                    }
                    aria-label="Unit cost"
                  />
                  <span className="inventory-mono">
                    {formatMoney(line.qtyOrdered * line.unitCostCents)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    onClick={() =>
                      setLines((prev) => prev.filter((l) => l.key !== line.key))
                    }
                  >
                    Remove
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="inventory-po-footer">
          <label className="field inventory-po-note">
            <span className="field-label">Note</span>
            <textarea
              className="field-control"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Will-call, branch, packing slip ref…"
            />
          </label>
          <div className="inventory-po-submit-col">
            <p className="inventory-po-total">
              <span className="field-label">PO total</span>
              <strong>{formatMoney(totalCents)}</strong>
            </p>
            <label className="inventory-po-check">
              <input
                type="checkbox"
                checked={markOrdered}
                onChange={(e) => setMarkOrdered(e.target.checked)}
              />
              Mark ordered (ready to receive)
            </label>
            <button
              type="button"
              className="btn btn-primary visit-cta-main"
              disabled={!lines.length || saving}
              onClick={() => {
                if (saving) return;
                onSubmit({
                  supplierId: supplierId || null,
                  locationId: warehouse.id,
                  lines: lines.map((l) => ({
                    itemId: l.itemId,
                    qtyOrdered: l.qtyOrdered,
                    unitCostCents: l.unitCostCents,
                    supplierSku: l.supplierSku,
                  })),
                  note,
                  expectedAt: expectedAt
                    ? new Date(`${expectedAt}T17:00:00`).toISOString()
                    : null,
                  markOrdered,
                });
              }}
            >
              Create PO
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
