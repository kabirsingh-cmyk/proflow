"use client";

import { useMemo, useState } from "react";
import {
  formatMoney,
  purchaseOrderOpenQty,
  supplierById,
  type InventoryItem,
  type InventoryPurchaseOrder,
  type InventoryState,
  type PoReceiveLineInput,
} from "@/lib/inventory";
import { centsToInput, moneyToCents, qtyFromInput } from "@/lib/inventory-input";

type LineDraft = {
  itemId: string;
  qty: number;
  unitCostCents: number;
  qtyText: string;
  costText: string;
  supplierSku: string;
};

type Props = {
  state: InventoryState;
  po: InventoryPurchaseOrder;
  onClose: () => void;
  onSubmit: (lines: PoReceiveLineInput[]) => void;
};

export function InventoryPoReceiveSheet({
  state,
  po,
  onClose,
  onSubmit,
}: Props) {
  const supplier = supplierById(state, po.supplierId);
  const open = purchaseOrderOpenQty(po);
  const [drafts, setDrafts] = useState<LineDraft[]>(() =>
    po.lines
      .filter((l) => l.qtyReceived < l.qtyOrdered)
      .map((l) => ({
        itemId: l.itemId,
        qty: l.qtyOrdered - l.qtyReceived,
        unitCostCents: l.unitCostCents,
        qtyText: String(l.qtyOrdered - l.qtyReceived),
        costText: centsToInput(l.unitCostCents),
        supplierSku: l.supplierSku,
      })),
  );

  const itemById = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of state.items) map.set(item.id, item);
    return map;
  }, [state.items]);

  const receiveTotal = drafts.reduce(
    (sum, d) => sum + (d.qty > 0 ? d.qty * d.unitCostCents : 0),
    0,
  );

  function updateDraft(itemId: string, patch: Partial<LineDraft>) {
    setDrafts((prev) =>
      prev.map((d) => (d.itemId === itemId ? { ...d, ...patch } : d)),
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
          <span>Receive {po.poNumber}</span>
        </header>
        <h2 className="visit-complete-title">Receive against PO</h2>
        <p className="page-summary inventory-po-receive-lede">
          {supplier?.name ?? "No supplier"} · {open.remaining} ea remaining of{" "}
          {open.ordered}.
        </p>

        <div className="inventory-po-lines inventory-po-receive-lines">
          <div className="inventory-po-line-head inventory-po-receive-head" aria-hidden>
            <span>Part</span>
            <span>Remain</span>
            <span>Recv</span>
            <span>Unit cost</span>
            <span>Ext</span>
          </div>
          {drafts.map((draft) => {
            const line = po.lines.find((l) => l.itemId === draft.itemId)!;
            const item = itemById.get(draft.itemId);
            const remaining = line.qtyOrdered - line.qtyReceived;
            const prior = item?.lastCostCents || item?.costCents || 0;
            const delta = draft.unitCostCents - prior;
            return (
              <div key={draft.itemId} className="inventory-po-line inventory-po-receive-line">
                <div>
                  <strong className="inventory-sku-link">
                    {item?.sku ?? draft.itemId}
                  </strong>
                  <p className="field-hint">{item?.name}</p>
                  <input
                    className="field-control inventory-po-supp-sku"
                    value={draft.supplierSku}
                    onChange={(e) =>
                      updateDraft(draft.itemId, { supplierSku: e.target.value })
                    }
                    placeholder="Supplier SKU"
                    aria-label="Supplier SKU"
                  />
                  {prior > 0 ? (
                    <p
                      className={`field-hint${
                        delta !== 0 ? " inventory-cost-delta" : ""
                      }`}
                    >
                      Prior last cost {formatMoney(prior)}
                      {delta !== 0
                        ? ` → ${delta > 0 ? "+" : ""}${formatMoney(delta)}`
                        : ""}
                    </p>
                  ) : null}
                </div>
                <span className="inventory-mono">{remaining}</span>
                <input
                  className="field-control inventory-qty-input"
                  type="number"
                  min={0}
                  max={remaining}
                  step={1}
                  value={draft.qtyText}
                  onChange={(e) =>
                    updateDraft(draft.itemId, { qtyText: e.target.value })
                  }
                  onBlur={() => {
                    const qty = qtyFromInput(draft.qtyText, {
                      min: 0,
                      max: remaining,
                      empty: 0,
                    });
                    updateDraft(draft.itemId, { qty, qtyText: String(qty) });
                  }}
                  aria-label="Qty to receive"
                />
                <input
                  className="field-control inventory-cost-input"
                  inputMode="decimal"
                  value={draft.costText}
                  onChange={(e) =>
                    updateDraft(draft.itemId, { costText: e.target.value })
                  }
                  onBlur={() => {
                    const unitCostCents = moneyToCents(draft.costText);
                    updateDraft(draft.itemId, {
                      unitCostCents,
                      costText: centsToInput(unitCostCents),
                    });
                  }}
                  aria-label="Unit cost"
                />
                <span className="inventory-mono">
                  {formatMoney(
                    draft.qty > 0 ? draft.qty * draft.unitCostCents : 0,
                  )}
                </span>
              </div>
            );
          })}
        </div>

        <div className="inventory-po-footer">
          <p className="field-hint">
            Partial receives stay on the PO as <strong>partial</strong> until
            every line is filled.
          </p>
          <div className="inventory-po-submit-col">
            <p className="inventory-po-total">
              <span className="field-label">This receive</span>
              <strong>{formatMoney(receiveTotal)}</strong>
            </p>
            <button
              type="button"
              className="btn btn-primary visit-cta-main"
              onClick={() => {
                onSubmit(
                  drafts
                    .map((d) => ({
                      ...d,
                      qty: qtyFromInput(d.qtyText, {
                        min: 0,
                        max: (po.lines.find((l) => l.itemId === d.itemId)
                          ?.qtyOrdered ?? 0) -
                          (po.lines.find((l) => l.itemId === d.itemId)
                            ?.qtyReceived ?? 0),
                        empty: 0,
                      }),
                      unitCostCents: moneyToCents(d.costText),
                    }))
                    .filter((d) => d.qty > 0)
                    .map((d) => ({
                      itemId: d.itemId,
                      qty: d.qty,
                      unitCostCents: d.unitCostCents,
                      supplierSku: d.supplierSku,
                    })),
                );
              }}
            >
              Post receive
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
