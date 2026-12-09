"use client";

import {
  ensurePendingProposal,
  getBackofficeProposalById,
  listPendingProposals,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  PartsTransferPayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  requestTransfer,
  type InventoryState,
} from "@/lib/inventory";
import { suggestTransfers } from "@/lib/inventory-suggestions";

export function transferFingerprint(payload: PartsTransferPayload): string {
  return [
    "parts.transfer_propose",
    payload.fromLocationId,
    payload.toLocationId,
    payload.itemId,
    String(payload.qty),
  ].join(":");
}

/**
 * Sync heuristic warehouse→truck suggestions into pending Proposals.
 * Idempotent by fingerprint; emits Flow created only for new rows.
 */
export function syncPartsTransferProposals(
  state: InventoryState,
  opts?: { limit?: number },
): BackofficeProposal[] {
  const suggestions = suggestTransfers(state, { limit: opts?.limit ?? 6 });
  const out: BackofficeProposal[] = [];

  for (const s of suggestions) {
    const payload: PartsTransferPayload = {
      itemId: s.itemId,
      fromLocationId: s.fromLocationId,
      toLocationId: s.toLocationId,
      qty: s.qty,
      sku: s.sku,
      itemName: s.itemName,
      truckName: s.truckName,
      warehouseQty: s.warehouseQty,
      truckQty: s.truckQty,
    };
    const { proposal, created } = ensurePendingProposal({
      skill: "parts",
      type: "parts.transfer_propose",
      fingerprint: transferFingerprint(payload),
      payload,
      reason: s.reason,
      confidence: s.truckQty === 0 ? 0.85 : 0.7,
      entityType: "inventory_transfer",
      entityId: null,
    });
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed transfer: ${payload.qty} × ${payload.sku} → ${payload.truckName}`,
      });
    }
    out.push(proposal);
  }

  return out;
}

export function listPendingPartsTransfers(): BackofficeProposal[] {
  return listPendingProposals({
    skill: "parts",
    type: "parts.transfer_propose",
  });
}

function asTransferPayload(
  proposal: BackofficeProposal,
): PartsTransferPayload | null {
  const p = proposal.payload as Partial<PartsTransferPayload>;
  if (
    !p.itemId ||
    !p.fromLocationId ||
    !p.toLocationId ||
    typeof p.qty !== "number" ||
    p.qty <= 0
  ) {
    return null;
  }
  return {
    itemId: p.itemId,
    fromLocationId: p.fromLocationId,
    toLocationId: p.toLocationId,
    qty: p.qty,
    sku: typeof p.sku === "string" ? p.sku : p.itemId,
    itemName: typeof p.itemName === "string" ? p.itemName : "",
    truckName: typeof p.truckName === "string" ? p.truckName : "",
    warehouseQty: typeof p.warehouseQty === "number" ? p.warehouseQty : 0,
    truckQty: typeof p.truckQty === "number" ? p.truckQty : 0,
  };
}

/**
 * Confirm parts.transfer_propose → requestTransfer (requested only, not fulfilled).
 */
export function confirmPartsTransferProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): { ok: true; proposal: BackofficeProposal; transferId?: string } | {
  ok: false;
  reason: string;
} {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "parts.transfer_propose") {
    return { ok: false, reason: "Not a parts transfer proposal" };
  }
  const payload = asTransferPayload(proposal);
  if (!payload) return { ok: false, reason: "Invalid transfer payload" };

  const result = requestTransfer({
    fromLocationId: payload.fromLocationId,
    toLocationId: payload.toLocationId,
    lines: [{ itemId: payload.itemId, qty: payload.qty }],
    note: `Backoffice confirm — ${proposal.reason}`,
    requestedByName: opts?.decidedBy ?? "Office (Backoffice Agent)",
  });
  if (!result.ok) return { ok: false, reason: result.reason };

  const transferId = result.state.transfers[0]?.id;
  const updated = setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!updated) return { ok: false, reason: "Could not update proposal" };

  if (transferId) {
    const withEntity =
      patchBackofficeProposal(proposalId, {
        entityType: "inventory_transfer",
        entityId: transferId,
      }) ?? { ...updated, entityType: "inventory_transfer", entityId: transferId };
    flowEmitBackofficeProposal({
      kind: "backoffice.proposal.confirmed",
      proposal: withEntity,
      summary: `Confirmed transfer: ${payload.qty} × ${payload.sku} → ${payload.truckName}`,
    });
    return { ok: true, proposal: withEntity, transferId };
  }

  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: updated,
    summary: `Confirmed transfer: ${payload.qty} × ${payload.sku} → ${payload.truckName}`,
  });
  return { ok: true, proposal: updated, transferId };
}

export function rejectPartsTransferProposal(
  proposalId: string,
  opts?: { decidedBy?: string; note?: string },
): { ok: true; proposal: BackofficeProposal } | { ok: false; reason: string } {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  const updated = setProposalStatus(proposalId, "rejected", {
    decidedBy: opts?.decidedBy ?? "Office",
    note: opts?.note,
  });
  if (!updated) return { ok: false, reason: "Could not update proposal" };

  const payload = asTransferPayload(updated);
  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.rejected",
    proposal: updated,
    summary: payload
      ? `Rejected transfer: ${payload.qty} × ${payload.sku} → ${payload.truckName}`
      : `Rejected proposal ${updated.type}`,
  });
  return { ok: true, proposal: updated };
}
