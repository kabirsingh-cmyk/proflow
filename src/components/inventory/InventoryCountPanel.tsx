"use client";

import { useSyncExternalStore } from "react";
import {
  getInventorySnapshot,
  getServerInventorySnapshot,
  postCount,
  subscribeInventory,
  updateCountLine,
} from "@/lib/inventory";

type Props = {
  countId: string;
  onClose: () => void;
  onPosted: () => void;
};

export function InventoryCountPanel({ countId, onClose, onPosted }: Props) {
  const state = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const count = state.counts.find((c) => c.id === countId);
  const location = count
    ? state.locations.find((l) => l.id === count.locationId)
    : null;

  if (!count) {
    return (
      <div className="visit-modal-backdrop" role="presentation" onClick={onClose}>
        <div className="visit-complete-modal panel" role="dialog">
          <p>Count not found.</p>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const varianceTotal = count.lines.reduce(
    (sum, line) => sum + Math.abs(line.countedQty - line.systemQty),
    0,
  );

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="visit-complete-modal panel inventory-sheet inventory-count-sheet"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="visit-complete-head">
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            ←
          </button>
          <span>Cycle count</span>
        </header>
        <h2 className="visit-complete-title">{location?.name ?? "Location"}</h2>
        <p className="field-hint">
          Enter physical counts. Posting writes variance movements — it does not
          silently overwrite qty.
        </p>

        <div className="inventory-table-wrap">
          <table className="inventory-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>System</th>
                <th>Counted</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              {count.lines.map((line) => {
                const item = state.items.find((i) => i.id === line.itemId);
                const delta = line.countedQty - line.systemQty;
                return (
                  <tr key={line.itemId}>
                    <td>
                      <strong>{item?.sku}</strong>
                      <div className="field-hint">{item?.name}</div>
                    </td>
                    <td>{line.systemQty}</td>
                    <td>
                      <input
                        className="field-control inventory-qty-input"
                        type="number"
                        min={0}
                        step={1}
                        value={line.countedQty}
                        disabled={count.status !== "draft"}
                        onChange={(e) => {
                          updateCountLine(
                            countId,
                            line.itemId,
                            Math.max(0, Number(e.target.value) || 0),
                          );
                        }}
                      />
                    </td>
                    <td className={delta !== 0 ? "is-warn-text" : undefined}>
                      {delta > 0 ? `+${delta}` : delta}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="field-hint">
          Absolute variance units: {varianceTotal}
          {count.status === "posted" ? " · already posted" : ""}
        </p>

        {count.status === "draft" ? (
          <button
            type="button"
            className="btn btn-primary visit-cta-main"
            onClick={() => {
              const result = postCount(countId);
              if (!result.ok) return;
              onPosted();
            }}
          >
            Post count & write variances
          </button>
        ) : (
          <button type="button" className="btn btn-ghost visit-cta-main" onClick={onClose}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}
