"use client";

/**
 * parts.po_hint_propose — low network stock → draft PO hint.
 * Confirm creates a draft purchase order only (never marks ordered / vendor send).
 */

import {
  ensurePendingProposal,
  getBackofficeStoreMode,
  getBackofficeProposalById,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  PartsPoHintPayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  createPurchaseOrder,
  ensureInventoryHydrated,
  getInventorySnapshot,
  isInventoryHydratedForOrg,
  supplierById,
  warehouseLocation,
  type InventoryState,
} from "@/lib/inventory";
import { suggestPoHints } from "@/lib/inventory-suggestions";
import { getWorkspaceState } from "@/lib/workspace/store";

export function poHintFingerprint(itemId: string): string {
  return `parts.po_hint:${itemId}`;
}

function asPayload(
  raw: Record<string, unknown>,
): PartsPoHintPayload | null {
  const itemId = typeof raw.itemId === "string" ? raw.itemId : "";
  const locationId = typeof raw.locationId === "string" ? raw.locationId : "";
  const qty = typeof raw.qty === "number" ? raw.qty : NaN;
  if (!itemId || !locationId || !Number.isFinite(qty) || qty <= 0) return null;
  return {
    title: typeof raw.title === "string" ? raw.title : "PO / reorder hint",
    itemId,
    sku: typeof raw.sku === "string" ? raw.sku : itemId,
    itemName: typeof raw.itemName === "string" ? raw.itemName : "",
    qty,
    onHand: typeof raw.onHand === "number" ? raw.onHand : 0,
    reorderAt: typeof raw.reorderAt === "number" ? raw.reorderAt : 0,
    supplierId:
      typeof raw.supplierId === "string"
        ? raw.supplierId
        : raw.supplierId === null
          ? null
          : null,
    supplierName:
      typeof raw.supplierName === "string" ? raw.supplierName : "Supplier",
    locationId,
    unitCostCents:
      typeof raw.unitCostCents === "number" ? raw.unitCostCents : 0,
    supplierSku: typeof raw.supplierSku === "string" ? raw.supplierSku : "",
  };
}

export async function syncPartsPoHintProposals(
  state?: InventoryState,
  opts?: { limit?: number },
): Promise<BackofficeProposal[]> {
  let inv = state;
  if (getBackofficeStoreMode() === "remote") {
    const orgId = getWorkspaceState().orgId!;
    await ensureInventoryHydrated();
    if (!isInventoryHydratedForOrg(orgId)) return [];
    inv = getInventorySnapshot();
  } else {
    inv = inv ?? getInventorySnapshot();
  }
  const warehouse = warehouseLocation(inv);
  if (!warehouse) return [];

  const hints = suggestPoHints(inv, { limit: opts?.limit ?? 8 });
  const out: BackofficeProposal[] = [];

  for (const h of hints) {
    const supplier = supplierById(inv, h.supplierId);
    const payload: PartsPoHintPayload = {
      title: `Reorder ${h.sku} — ${h.qty} ea`,
      itemId: h.itemId,
      sku: h.sku,
      itemName: h.itemName,
      qty: h.qty,
      onHand: h.onHand,
      reorderAt: h.reorderAt,
      supplierId: h.supplierId,
      supplierName: supplier?.name || "No supplier",
      locationId: warehouse.id,
      unitCostCents: h.unitCostCents,
      supplierSku: h.supplierSku,
    };
    const result = await ensurePendingProposal({
      skill: "parts",
      type: "parts.po_hint_propose",
      fingerprint: poHintFingerprint(h.itemId),
      payload,
      reason: h.reason,
      confidence: h.onHand <= 0 ? 0.9 : 0.75,
      entityType: "inventory_item",
      entityId: h.itemId,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed PO draft: ${h.qty} × ${h.sku}`,
      });
    }
    out.push(proposal);
  }

  return out;
}

export async function confirmPartsPoHintProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<
  | { ok: true; proposal: BackofficeProposal; message: string; poId?: string }
  | { ok: false; reason: string }
> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "parts.po_hint_propose") {
    return { ok: false, reason: "Not a PO hint proposal" };
  }
  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid PO hint payload" };

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) {
    return { ok: false, reason: "Already decided by someone else" };
  }

  const result = await createPurchaseOrder({
    supplierId: payload.supplierId,
    locationId: payload.locationId,
    lines: [
      {
        itemId: payload.itemId,
        qtyOrdered: payload.qty,
        unitCostCents: payload.unitCostCents,
        supplierSku: payload.supplierSku,
      },
    ],
    note: `Backoffice confirm — ${proposal.reason}`,
    createdByName: opts?.decidedBy ?? "Office (Backoffice Agent)",
    markOrdered: false,
  });
  if (!result.ok) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: result.reason };
  }

  const po = result.state.purchaseOrders[0];
  const withEntity =
    (await patchBackofficeProposal(proposalId, {
      entityType: "purchase_order",
      entityId: po?.id ?? null,
    })) ?? {
      ...claimed,
      entityType: "purchase_order",
      entityId: po?.id ?? null,
    };

  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: withEntity,
    summary: `Confirmed PO draft ${po?.poNumber ?? ""}: ${payload.qty} × ${payload.sku}`,
  });
  return {
    ok: true,
    proposal: withEntity,
    poId: po?.id,
    message: po
      ? `Draft ${po.poNumber} created for ${payload.qty} × ${payload.sku} — review in Inventory → Orders (not sent to vendor).`
      : `Draft PO created for ${payload.qty} × ${payload.sku} — not sent to vendor.`,
  };
}
