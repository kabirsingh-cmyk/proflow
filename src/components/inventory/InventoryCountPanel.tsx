"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  bumpCountItem,
  countDraftUnsaved,
  getInventorySnapshot,
  getServerInventorySnapshot,
  isInventoryHydratedForOrg,
  postCount,
  stockLocationLabel,
  subscribeInventory,
  updateCountLine,
  zeroCountLines,
} from "@/lib/inventory";
import { SkuScanField } from "@/components/inventory/SkuScanField";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  countId: string;
  onClose: () => void;
  onPosted: () => void;
};

export function InventoryCountPanel({ countId, onClose, onPosted }: Props) {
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
  const [scanQuery, setScanQuery] = useState("");
  const [scanHint, setScanHint] = useState<string | null>(null);
  const count = state.counts.find((c) => c.id === countId);
  const location = count
    ? state.locations.find((l) => l.id === count.locationId)
    : null;

  const varianceLines = useMemo(() => {
    if (!count) return [];
    return count.lines.filter((l) => l.countedQty !== l.systemQty);
  }, [count]);

  const varianceTotal = useMemo(() => {
    if (!count) return 0;
    return count.lines.reduce(
      (sum, line) => sum + Math.abs(line.countedQty - line.systemQty),
      0,
    );
  }, [count]);

  const touched = useMemo(() => {
    if (!count) return 0;
    return count.lines.filter((l) => l.countedQty !== l.systemQty).length;
  }, [count]);

  const catalogReady =
    workspace.ready &&
    (!workspace.orgId || isInventoryHydratedForOrg(workspace.orgId) || Boolean(count));

  if (!catalogReady) {
    return (
      <div className="visit-modal-backdrop" role="presentation" onClick={onClose}>
        <div className="visit-complete-modal panel" role="dialog">
          <p>Loading count…</p>
        </div>
      </div>
    );
  }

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

  function applyBump(
    result: ReturnType<typeof bumpCountItem>,
  ) {
    if (!result.ok) {
      setScanHint(result.reason);
      return;
    }
    const item = state.items.find((i) => i.id === result.itemId);
    setScanHint(
      `Bumped ${item?.sku ?? "SKU"} → counted ${result.countedQty} ea`,
    );
    setScanQuery("");
  }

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
        <h2 className="visit-complete-title">{location ? stockLocationLabel(location) : "Location"}</h2>
        <p className="field-hint">
          Scan or type counted qty. Posting writes variance movements — it does
          not silently overwrite qty.
        </p>
        {count.status === "draft" && countDraftUnsaved(countId) ? (
          <p className="field-hint" role="status">
            Count not saved yet
          </p>
        ) : null}

        {count.status === "draft" ? (
          <div className="inventory-count-scan">
            <div className="inventory-count-scan-toolbar">
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => {
                  const result = zeroCountLines(countId);
                  setScanHint(
                    result.ok
                      ? "Counted set to 0 — scan each unit to rebuild"
                      : result.reason,
                  );
                }}
              >
                Zero counted (scan mode)
              </button>
            </div>
            <SkuScanField
              label="Scan to bump counted qty"
              value={scanQuery}
              onChange={(v) => {
                setScanQuery(v);
                setScanHint(null);
              }}
              state={state}
              placeholder="e.g. BC-HVAC-TH-WIFI"
              hint="USB wedge Enter or camera Scan adds +1. Use Zero counted first for a full recount."
              onResolved={(hit) => applyBump(bumpCountItem(countId, hit.id))}
            />
            {scanHint ? (
              <p className="inventory-count-scan-hint" role="status">
                {scanHint}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="inventory-count-progress">
          <span>
            {count.lines.length} lines · {touched} with variance ·{" "}
            {varianceTotal} abs units
          </span>
        </div>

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
                  <tr
                    key={line.itemId}
                    className={delta !== 0 ? "is-warn-row" : undefined}
                  >
                    <td>
                      <strong>{item?.sku}</strong>
                      <div className="field-hint">{item?.name}</div>
                      {item?.barcode ? (
                        <div className="field-hint inventory-mono">
                          {item.barcode}
                        </div>
                      ) : null}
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

        {varianceLines.length && count.status === "draft" ? (
          <section className="inventory-count-variance" aria-label="Variance review">
            <p className="section-kicker">Variance review</p>
            <ul className="inventory-count-variance-list">
              {varianceLines.map((line) => {
                const item = state.items.find((i) => i.id === line.itemId);
                const delta = line.countedQty - line.systemQty;
                return (
                  <li key={`var-${line.itemId}`}>
                    <strong>{item?.sku}</strong>
                    {" · "}
                    {line.systemQty} → {line.countedQty}
                    <span className="is-warn-text">
                      {" "}
                      ({delta > 0 ? `+${delta}` : delta})
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <p className="field-hint">
          Absolute variance units: {varianceTotal}
          {count.status === "posted" ? " · already posted" : ""}
        </p>

        {count.status === "draft" ? (
          <button
            type="button"
            className="btn btn-primary visit-cta-main"
            onClick={() => {
              void postCount(countId).then((result) => {
                if (!result.ok) return;
                onPosted();
              });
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
