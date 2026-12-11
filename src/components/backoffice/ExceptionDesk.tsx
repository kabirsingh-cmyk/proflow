"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  BACKOFFICE_PROPOSAL_TYPE_LABELS,
  confirmPartsTransferProposal,
  getBackofficeProposals,
  getBackofficeStoreMode,
  getServerBackofficeProposals,
  rejectBackofficeProposal,
  rejectPartsTransferProposal,
  subscribeBackofficeProposals,
  syncPartsTransferProposals,
  type BackofficeProposal,
  type PartsTransferPayload,
} from "@/lib/backoffice";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  getServerInventorySnapshot,
  subscribeInventory,
} from "@/lib/inventory";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  /** Compact strip for Insights; full list elsewhere. */
  compact?: boolean;
  onDecided?: (message: string) => void;
};

function transferCopy(p: BackofficeProposal): {
  title: string;
  detail: string;
} {
  const payload = p.payload as Partial<PartsTransferPayload>;
  const qty = typeof payload.qty === "number" ? payload.qty : "?";
  const sku = payload.sku ?? payload.itemId ?? "SKU";
  const truck = payload.truckName ?? "truck";
  return {
    title: `${qty} × ${sku} → ${truck}`,
    detail: p.reason,
  };
}

function rowCopy(p: BackofficeProposal): { title: string; detail: string } {
  if (p.type === "parts.transfer_propose") return transferCopy(p);
  const title = p.payload.title;
  return {
    title:
      typeof title === "string"
        ? title
        : (BACKOFFICE_PROPOSAL_TYPE_LABELS[p.type] ?? p.type),
    detail: p.reason,
  };
}

/** Types with a confirm path today; the rest can only be rejected (dismissed). */
function canConfirm(p: BackofficeProposal): boolean {
  return p.type === "parts.transfer_propose";
}

function pendingForOrg(
  proposals: BackofficeProposal[],
  orgId: string | null,
): BackofficeProposal[] {
  return proposals
    .filter((p) => {
      if (p.status !== "pending") return false;
      if (orgId && p.orgId && p.orgId !== orgId) return false;
      if (!orgId && p.orgId) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function ExceptionDesk({ compact = false, onDecided }: Props) {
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
  const inventory = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    void ensureInventoryHydrated().then(() => {
      void syncPartsTransferProposals(getInventorySnapshot(), { limit: 6 });
    });
  }, [workspace.orgId]);

  useEffect(() => {
    void syncPartsTransferProposals(inventory, { limit: 6 });
  }, [inventory]);

  const pending = useMemo(
    () => pendingForOrg(proposals, workspace.orgId),
    [proposals, workspace.orgId],
  );

  const rows = compact ? pending.slice(0, 5) : pending;

  function flash(message: string) {
    onDecided?.(message);
  }

  async function confirm(p: BackofficeProposal) {
    setBusyId(p.id);
    try {
      if (p.type === "parts.transfer_propose") {
        const result = await confirmPartsTransferProposal(p.id);
        if (!result.ok) {
          flash(result.reason);
          return;
        }
        flash("Confirmed — transfer requested (not fulfilled). See Transfers.");
        return;
      }
      flash("Confirm path for this proposal type ships in a later slice.");
    } finally {
      setBusyId(null);
    }
  }

  async function reject(p: BackofficeProposal) {
    setBusyId(p.id);
    try {
      if (p.type === "parts.transfer_propose") {
        const result = await rejectPartsTransferProposal(p.id);
        if (!result.ok) {
          flash(result.reason);
          return;
        }
        flash("Rejected — proposal closed.");
        return;
      }
      const result = await rejectBackofficeProposal(p.id);
      if (!result.ok) {
        flash(result.reason);
        return;
      }
      flash("Dismissed — the agent won't propose this again.");
    } finally {
      setBusyId(null);
    }
  }

  if (!rows.length) {
    if (compact) {
      return (
        <section
          className="panel exception-desk exception-desk-empty"
          aria-label="Exception desk"
        >
          <header className="panel-head">
            <div>
              <p className="section-kicker">Backoffice Agent</p>
              <h2 className="panel-title">Exception desk</h2>
              <p className="field-hint">
                No exceptions — Backoffice Agent clear.{" "}
                <Link href="/inventory" className="text-link">
                  Inventory suggestions
                </Link>{" "}
                ·{" "}
                <Link href="/activity" className="text-link">
                  Activity
                </Link>
              </p>
            </div>
          </header>
        </section>
      );
    }
    return null;
  }

  return (
    <section
      className={`panel exception-desk${compact ? " exception-desk-compact" : ""}`}
      aria-label="Exception desk"
    >
      <header className="panel-head exception-desk-head">
        <div>
          <p className="section-kicker">
            Backoffice Agent · propose→confirm
            {getBackofficeStoreMode() === "local"
              ? " · demo (this browser only)"
              : null}
          </p>
          <h2 className="panel-title">Exception desk</h2>
          <p className="field-hint">
            {pending.length} pending · Confirm runs the domain write; nothing
            money/stock mutates until you approve.
          </p>
        </div>
        {compact && pending.length > rows.length ? (
          <Link href="/insights#exception-desk" className="text-link">
            View all
          </Link>
        ) : (
          <Link
            href="/activity?kind=backoffice.proposal.created"
            className="text-link"
          >
            Activity
          </Link>
        )}
      </header>
      <ul className="exception-desk-list" id="exception-desk">
        {rows.map((p) => {
          const copy = rowCopy(p);
          return (
            <li key={p.id} className="exception-desk-row">
              <div className="exception-desk-copy">
                <span className="exception-desk-type">
                  {BACKOFFICE_PROPOSAL_TYPE_LABELS[p.type]}
                </span>
                <strong>{copy.title}</strong>
                <p className="exception-desk-reason">{copy.detail}</p>
              </div>
              <div className="exception-desk-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-tiny"
                  disabled={busyId === p.id || !canConfirm(p)}
                  title={
                    canConfirm(p)
                      ? undefined
                      : "Confirm for this proposal type ships in the next slice"
                  }
                  onClick={() => confirm(p)}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  disabled={busyId === p.id}
                  onClick={() => reject(p)}
                >
                  {canConfirm(p) ? "Reject" : "Dismiss"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
