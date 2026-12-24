"use client";

/**
 * price.margin_drift — material cost vs book sell below target margin.
 * Confirm updates the price book unit price (and links inventory when known).
 */

import {
  getBackofficeProposalById,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  PriceMarginDriftPayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  ensurePriceBookHydrated,
  formatPriceBookMoney,
  getPriceBookItem,
  getPriceBookSnapshot,
  upsertPriceBookItem,
} from "@/lib/price-book";
import { bookItemForPart } from "@/lib/item-pricing";

export type MarginDriftConfirmResult =
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string };

function asPayload(
  raw: Record<string, unknown>,
): PriceMarginDriftPayload | null {
  const priceBookItemId =
    typeof raw.priceBookItemId === "string" ? raw.priceBookItemId : "";
  const proposedUnitCents =
    typeof raw.proposedUnitCents === "number" ? raw.proposedUnitCents : NaN;
  const currentUnitCents =
    typeof raw.currentUnitCents === "number" ? raw.currentUnitCents : NaN;
  const costCents = typeof raw.costCents === "number" ? raw.costCents : NaN;
  if (
    !priceBookItemId ||
    !Number.isFinite(proposedUnitCents) ||
    proposedUnitCents <= 0 ||
    !Number.isFinite(currentUnitCents) ||
    !Number.isFinite(costCents)
  ) {
    return null;
  }
  return {
    title:
      typeof raw.title === "string" ? raw.title : "Margin drift — price bump",
    priceBookItemId,
    priceBookItemName:
      typeof raw.priceBookItemName === "string" ? raw.priceBookItemName : "",
    inventoryItemId:
      typeof raw.inventoryItemId === "string"
        ? raw.inventoryItemId
        : raw.inventoryItemId === null
          ? null
          : null,
    inventorySku: typeof raw.inventorySku === "string" ? raw.inventorySku : "",
    currentUnitCents,
    costCents,
    currentMarginBps:
      typeof raw.currentMarginBps === "number" ? raw.currentMarginBps : 0,
    targetMarginBps:
      typeof raw.targetMarginBps === "number" ? raw.targetMarginBps : 4000,
    proposedUnitCents: Math.round(proposedUnitCents),
    costDeltaPct:
      typeof raw.costDeltaPct === "number"
        ? raw.costDeltaPct
        : raw.costDeltaPct === null
          ? null
          : null,
    costSource:
      raw.costSource === "expense_line" ? "expense_line" : "inventory_last_cost",
    expenseId:
      typeof raw.expenseId === "string"
        ? raw.expenseId
        : raw.expenseId === null
          ? null
          : null,
    expenseLineDescription:
      typeof raw.expenseLineDescription === "string"
        ? raw.expenseLineDescription
        : null,
    matchMethod:
      raw.matchMethod === "sku" || raw.matchMethod === "ai_match"
        ? raw.matchMethod
        : "inventory_link",
  };
}

/**
 * Confirm → raise book unit price to proposed (or edited) cents.
 * Also stamps inventory_item_id when the proposal carried a link.
 */
export async function confirmPriceMarginDriftProposal(
  proposalId: string,
  opts?: { decidedBy?: string; proposedUnitCents?: number },
): Promise<MarginDriftConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "price.margin_drift") {
    return { ok: false, reason: "Not a margin drift proposal" };
  }

  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid margin drift payload" };

  const proposed =
    typeof opts?.proposedUnitCents === "number" &&
    Number.isFinite(opts.proposedUnitCents) &&
    opts.proposedUnitCents > 0
      ? Math.round(opts.proposedUnitCents)
      : payload.proposedUnitCents;

  await ensurePriceBookHydrated();
  const book = getPriceBookSnapshot();
  const item = getPriceBookItem(book, payload.priceBookItemId);
  if (!item || item.archived) {
    return { ok: false, reason: "Price book item not found" };
  }

  // Compare to live book price — never the stale card snapshot (can cut price).
  const liveUnitCents = item.unitCents;
  if (proposed <= liveUnitCents) {
    return {
      ok: false,
      reason: "Proposed price must be higher than the current book price",
    };
  }

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) return { ok: false, reason: "Already decided by someone else" };

  const next = {
    ...item,
    unitCents: proposed,
    // A SKU match can point at a part that already has its own item.
    inventoryItemId:
      item.inventoryItemId ||
      (payload.inventoryItemId &&
      !bookItemForPart(book.items, payload.inventoryItemId)
        ? payload.inventoryItemId
        : null),
    updatedAt: new Date().toISOString(),
  };
  const saved = await upsertPriceBookItem(next);
  if (!saved.ok) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: saved.reason };
  }

  const summary = `Raised “${item.name}” from ${formatPriceBookMoney(liveUnitCents)} to ${formatPriceBookMoney(proposed)} (margin drift)`;
  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: claimed,
    summary,
  });

  return {
    ok: true,
    proposal: claimed,
    message: summary,
  };
}
