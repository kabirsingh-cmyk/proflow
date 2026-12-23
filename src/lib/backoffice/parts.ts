"use client";

import {
  ensurePendingProposal,
  getBackofficeStoreMode,
  getBackofficeProposalById,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  PartsTransferPayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  isInventoryHydratedForOrg,
  requestTransfer,
  type InventoryState,
} from "@/lib/inventory";
import { getWorkspaceState } from "@/lib/workspace/store";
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
 * Idempotent by fingerprint via ensurePendingProposal (pending / confirmed /
 * rejected block; so confirm does not re-propose the same transfer).
 * Emits Flow created only for rows this call actually inserted.
 */
export async function syncPartsTransferProposals(
  state: InventoryState,
  opts?: { limit?: number },
): Promise<BackofficeProposal[]> {
  if (getBackofficeStoreMode() === "remote") {
    // Never propose from the pre-hydration demo snapshot: those proposals
    // would land in the org's shared table referencing demo vans/items.
    const orgId = getWorkspaceState().orgId!;
    await ensureInventoryHydrated();
    if (!isInventoryHydratedForOrg(orgId)) return [];
    state = getInventorySnapshot();
  }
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
    const result = await ensurePendingProposal({
      skill: "parts",
      type: "parts.transfer_propose",
      fingerprint: transferFingerprint(payload),
      payload,
      reason: s.reason,
      shortReason: s.shortReason,
      confidence: s.truckQty === 0 ? 0.85 : 0.7,
      entityType: "inventory_transfer",
      entityId: null,
    });
    if (!result) continue;
    let proposal = result.proposal;
    const created = result.created;
    if (!created && proposal.shortReason !== s.shortReason) {
      const patched = await patchBackofficeProposal(proposal.id, {
        shortReason: s.shortReason,
        payload: { ...proposal.payload, shortReason: s.shortReason },
      });
      if (patched) proposal = patched;
    }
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
 * Claims the proposal (pending → confirmed) BEFORE requesting the transfer so
 * two office users can't both turn it into a transfer; reverts on failure.
 */
export async function confirmPartsTransferProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<
  | { ok: true; proposal: BackofficeProposal; transferId?: string }
  | { ok: false; reason: string }
> {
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

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) {
    return { ok: false, reason: "Already decided by someone else" };
  }

  const result = requestTransfer({
    fromLocationId: payload.fromLocationId,
    toLocationId: payload.toLocationId,
    lines: [{ itemId: payload.itemId, qty: payload.qty }],
    note: `Backoffice confirm — ${proposal.reason}`,
    requestedByName: opts?.decidedBy ?? "Office (Backoffice Agent)",
  });
  if (!result.ok) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: result.reason };
  }

  const transferId = result.state.transfers[0]?.id;
  const updated = claimed;

  if (transferId) {
    const withEntity =
      (await patchBackofficeProposal(proposalId, {
        entityType: "inventory_transfer",
        entityId: transferId,
      })) ?? { ...updated, entityType: "inventory_transfer", entityId: transferId };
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

export async function rejectPartsTransferProposal(
  proposalId: string,
  opts?: { decidedBy?: string; note?: string },
): Promise<
  { ok: true; proposal: BackofficeProposal } | { ok: false; reason: string }
> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  const updated = await setProposalStatus(proposalId, "rejected", {
    decidedBy: opts?.decidedBy ?? "Office",
    note: opts?.note,
  });
  if (!updated) return { ok: false, reason: "Already decided by someone else" };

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
