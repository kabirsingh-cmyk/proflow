"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  confirmPartsTransferProposal,
  getBackofficeProposals,
  getServerBackofficeProposals,
  rejectPartsTransferProposal,
  subscribeBackofficeProposals,
  syncPartsTransferProposals,
  type BackofficeProposal,
  type PartsTransferPayload,
} from "@/lib/backoffice";
import type { InventoryState } from "@/lib/inventory";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  state: InventoryState;
  onAccepted: (message: string) => void;
  onOpenTransfers: () => void;
};

function pendingTransfers(
  proposals: BackofficeProposal[],
  orgId: string | null,
): BackofficeProposal[] {
  return proposals.filter((p) => {
    if (p.status !== "pending") return false;
    if (p.type !== "parts.transfer_propose") return false;
    if (orgId && p.orgId && p.orgId !== orgId) return false;
    if (!orgId && p.orgId) return false;
    return true;
  });
}

export function InventorySuggestionsPanel({
  state,
  onAccepted,
  onOpenTransfers,
}: Props) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const proposals = useSyncExternalStore(
    subscribeBackofficeProposals,
    getBackofficeProposals,
    getServerBackofficeProposals,
  );
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    void syncPartsTransferProposals(state, { limit: 6 }).then(() =>
      setSyncTick((n) => n + 1),
    );
  }, [state]);

  const visible = useMemo(() => {
    void syncTick;
    return pendingTransfers(proposals, workspace.orgId);
  }, [proposals, workspace.orgId, syncTick]);

  if (!visible.length) return null;

  async function confirm(p: BackofficeProposal) {
    const result = await confirmPartsTransferProposal(p.id);
    if (!result.ok) {
      onAccepted(result.reason);
      return;
    }
    onOpenTransfers();
    const payload = p.payload as Partial<PartsTransferPayload>;
    onAccepted(
      `Confirmed proposal: ${payload.qty ?? "?"} × ${payload.sku ?? "SKU"} → ${payload.truckName ?? "truck"} (transfer requested, not auto-fulfilled)`,
    );
  }

  async function reject(p: BackofficeProposal) {
    const result = await rejectPartsTransferProposal(p.id);
    if (!result.ok) {
      onAccepted(result.reason);
      return;
    }
    onAccepted("Rejected — proposal closed.");
  }

  return (
    <section className="panel inventory-suggest-band" aria-label="Transfer suggestions">
      <header className="panel-head inventory-suggest-head">
        <div>
          <p className="section-kicker">Backoffice Agent · parts</p>
          <h2 className="panel-title">Transfer proposals</h2>
          <p className="field-hint">
            Heuristic restock ideas become pending proposals. Confirm creates a
            transfer request only — nothing moves until someone fulfills. Same
            queue as Exception desk on Insights.
          </p>
        </div>
      </header>
      <ul className="inventory-suggest-list">
        {visible.map((p) => {
          const s = p.payload as Partial<PartsTransferPayload>;
          return (
            <li key={p.id} className="inventory-suggest-row">
              <div className="inventory-suggest-copy">
                <strong>
                  {s.qty ?? "?"} × {s.sku ?? s.itemId}
                </strong>
                <span className="field-hint">
                  {s.itemName} · {s.truckName}
                </span>
                <p className="inventory-suggest-reason">{p.reason}</p>
              </div>
              <div className="inventory-suggest-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-tiny"
                  onClick={() => confirm(p)}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  onClick={() => reject(p)}
                >
                  Reject
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
