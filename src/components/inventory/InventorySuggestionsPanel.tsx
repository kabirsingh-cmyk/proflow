"use client";

import { useMemo, useState } from "react";
import {
  requestTransfer,
  type InventoryState,
} from "@/lib/inventory";
import {
  suggestTransfers,
  type TransferSuggestion,
} from "@/lib/inventory-suggestions";

type Props = {
  state: InventoryState;
  onAccepted: (message: string) => void;
  onOpenTransfers: () => void;
};

export function InventorySuggestionsPanel({
  state,
  onAccepted,
  onOpenTransfers,
}: Props) {
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const suggestions = useMemo(() => suggestTransfers(state, { limit: 6 }), [state]);
  const visible = suggestions.filter((s) => !dismissed.has(s.id));

  if (!visible.length) return null;

  function accept(s: TransferSuggestion) {
    const result = requestTransfer({
      fromLocationId: s.fromLocationId,
      toLocationId: s.toLocationId,
      lines: [{ itemId: s.itemId, qty: s.qty }],
      note: `Accepted suggestion — ${s.reason}`,
      requestedByName: "Ops (suggestion)",
    });
    if (!result.ok) {
      onAccepted(result.reason);
      return;
    }
    setDismissed((prev) => new Set(prev).add(s.id));
    onOpenTransfers();
    onAccepted(
      `Transfer requested: ${s.qty} × ${s.sku} → ${s.truckName} (not auto-fulfilled)`,
    );
  }

  function dismiss(id: string) {
    setDismissed((prev) => new Set(prev).add(id));
  }

  return (
    <section className="panel inventory-suggest-band" aria-label="Transfer suggestions">
      <header className="panel-head inventory-suggest-head">
        <div>
          <p className="section-kicker">Soft AI · optional</p>
          <h2 className="panel-title">Transfer suggestions</h2>
          <p className="field-hint">
            Heuristic restock ideas from warehouse → truck. Accept creates a
            request only — nothing moves until someone fulfills.
          </p>
        </div>
      </header>
      <ul className="inventory-suggest-list">
        {visible.map((s) => (
          <li key={s.id} className="inventory-suggest-row">
            <div className="inventory-suggest-copy">
              <strong>
                {s.qty} × {s.sku}
              </strong>
              <span className="field-hint">
                {s.itemName} · {s.truckName}
              </span>
              <p className="inventory-suggest-reason">{s.reason}</p>
            </div>
            <div className="inventory-suggest-actions">
              <button
                type="button"
                className="btn btn-primary btn-tiny"
                onClick={() => accept(s)}
              >
                Accept
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => dismiss(s.id)}
              >
                Dismiss
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
