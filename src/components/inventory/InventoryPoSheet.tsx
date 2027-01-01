"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  saveSupplier,
  searchItems,
  subscribeInventory,
  type InventoryItem,
  type InventoryLocation,
  type InventorySupplier,
} from "@/lib/inventory";
import { centsToInput, moneyToCents, qtyFromInput } from "@/lib/inventory-input";
import { SkuScanField } from "@/components/inventory/SkuScanField";

type DraftLine = {
  key: string;
  itemId: string;
  qtyOrdered: number;
  unitCostCents: number;
  qtyText: string;
  costText: string;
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
  const [newSupplier, setNewSupplier] = useState("");
  const [supplierSaving, setSupplierSaving] = useState(false);
  const [supplierError, setSupplierError] = useState("");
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
          qtyText: String(Math.max(1, item.reorderAt || 1)),
          costText: centsToInput(item.lastCostCents || item.costCents || 0),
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
            <span className="field-label">Add supplier</span>
            <input
              className="field-control"
              value={newSupplier}
              onChange={(e) => setNewSupplier(e.target.value)}
              placeholder="Supplier name"
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            disabled={supplierSaving || !newSupplier.trim()}
            onClick={() => {
              if (supplierSaving) return;
              setSupplierSaving(true);
              setSupplierError("");
              void saveSupplier({ name: newSupplier }).then((result) => {
                setSupplierSaving(false);
                if (!result.ok) {
                  setSupplierError(result.reason);
                  return;
                }
                setSupplierId(result.supplier.id);
                setNewSupplier("");
              });
            }}
          >
            Save supplier
          </button>
          {supplierError ? <p className="field-hint">{supplierError}</p> : null}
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
                    value={line.qtyText}
                    onChange={(e) =>
                      updateLine(line.key, { qtyText: e.target.value })
                    }
                    onBlur={() => {
                      const qtyOrdered = qtyFromInput(line.qtyText, {
                        min: 1,
                        empty: 1,
                      });
                      updateLine(line.key, {
                        qtyOrdered,
                        qtyText: String(qtyOrdered),
                      });
                    }}
                    aria-label="Qty ordered"
                  />
                  <input
                    className="field-control inventory-cost-input"
                    inputMode="decimal"
                    value={line.costText}
                    onChange={(e) =>
                      updateLine(line.key, { costText: e.target.value })
                    }
                    onBlur={() => {
                      const unitCostCents = moneyToCents(line.costText);
                      updateLine(line.key, {
                        unitCostCents,
                        costText: centsToInput(unitCostCents),
                      });
                    }}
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
                    qtyOrdered: qtyFromInput(l.qtyText, { min: 1, empty: 1 }),
                    unitCostCents: moneyToCents(l.costText),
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
