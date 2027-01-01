"use client";

/**
 * quote.lines_propose — suggest adds + keyed updates against the auto-drafted
 * parts quote. Diffs existing quote.services so Confirm never double-counts.
 */

import {
  ensurePendingProposal,
  getBackofficeStoreMode,
  getBackofficeProposalById,
  listPendingProposals,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  QuoteLinesAdd,
  QuoteLinesProposePayload,
  QuoteLinesUpdate,
} from "@/lib/backoffice/types";
import {
  buildQuoteLinesChanges,
  quoteLinesContentRevision,
  quoteLinesFingerprint,
} from "@/lib/backoffice/quote-lines-build";
export { quoteLinesFingerprint, quoteLinesContentRevision };
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
} from "@/lib/parts-requests";
import {
  ensurePriceBookHydrated,
  getPriceBookSnapshot,
  reloadPriceBookWithin,
} from "@/lib/price-book";
import {
  appendActivity,
  createServiceId,
  formatQuoteNumber,
  getQuotesSnapshot,
  upsertQuote,
} from "@/lib/quotes";
import { getCustomersSnapshot } from "@/lib/customers";

export type QuoteLinesConfirmResult =
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string };

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format((cents || 0) / 100);
}

function customerLabel(customerId: string): string {
  const c = getCustomersSnapshot().customers.find((x) => x.id === customerId);
  if (!c) return "Customer";
  return (
    c.companyName?.trim() ||
    `${c.firstName} ${c.lastName}`.trim() ||
    "Customer"
  );
}

export function payloadNeedsPricing(
  payload: QuoteLinesProposePayload | Record<string, unknown>,
): boolean {
  const adds = Array.isArray(payload.adds) ? payload.adds : [];
  const updates = Array.isArray(payload.updates) ? payload.updates : [];
  return (
    adds.some((a) => Boolean((a as QuoteLinesAdd).needsPricing)) ||
    updates.some((u) => Boolean((u as QuoteLinesUpdate).needsPricing))
  );
}

/**
 * Browser heuristic sync — same fingerprints as the worker sweep.
 */
export async function syncQuoteLinesProposals(): Promise<BackofficeProposal[]> {
  if (getBackofficeStoreMode() === "remote") {
    await Promise.all([
      ensurePartsRequestsHydrated(),
      ensurePriceBookHydrated(),
    ]);
  }

  const parts = getPartsRequestsSnapshot();
  const quotes = getQuotesSnapshot().quotes;
  const book = getPriceBookSnapshot().items;
  const invNames = new Map<string, string>();
  // Inventory names optional — free-text / sku still match.
  try {
    const { getInventorySnapshot } = await import("@/lib/inventory");
    for (const item of getInventorySnapshot().items) {
      invNames.set(item.id, item.name);
    }
  } catch {
    /* ignore */
  }

  const out: BackofficeProposal[] = [];
  const requests = parts.requests.filter(
    (r) =>
      (r.status === "submitted" || r.status === "in_shop" || r.status === "ready") &&
      Boolean(r.quoteId),
  );

  for (const request of requests) {
    const quote = quotes.find((q) => q.id === request.quoteId);
    if (!quote || quote.status !== "draft") continue;
    const lines = parts.lines.filter((l) => l.requestId === request.id);
    const built = buildQuoteLinesChanges({
      quoteNumber: quote.number,
      problemNotes: request.problemNotes,
      services: quote.services.map((s) => ({
        id: s.id,
        name: s.name,
        quantity: s.quantity,
        unitCents: s.unitCents,
        priceBookItemId: s.priceBookItemId,
        itemType: s.itemType,
      })),
      lines: lines.map((l) => ({
        id: l.id,
        itemId: l.itemId,
        freeTextName: l.freeTextName,
        skuSnapshot: l.skuSnapshot,
        qty: l.qty,
        status: l.status,
      })),
      book: book.map((b) => ({
        id: b.id,
        name: b.name,
        description: b.description,
        unitCents: b.unitCents,
        itemType: b.itemType,
        archived: b.archived,
      })),
      itemNameById: invNames,
    });
    if (!built) continue;

    const lineInputs = lines.map((l) => ({
      itemId: l.itemId,
      freeTextName: l.freeTextName,
      skuSnapshot: l.skuSnapshot,
      qty: l.qty,
      status: l.status,
    }));
    const revision = quoteLinesContentRevision(
      request.problemNotes,
      lineInputs,
    );
    const customerName = customerLabel(quote.customerId);
    const payload: QuoteLinesProposePayload = {
      title: `Quote lines — ${formatQuoteNumber(quote.number)} · ${customerName}`,
      quoteId: quote.id,
      quoteNumber: quote.number,
      partsRequestId: request.id,
      jobId: request.jobId,
      customerId: quote.customerId,
      customerName,
      quoteUpdatedAtAtPropose: quote.updatedAt,
      contentRevision: revision,
      adds: built.adds,
      updates: built.updates,
    };

    const fingerprint = quoteLinesFingerprint(quote.id, request.id, revision);

    // Supersede older pending revisions for this quote+request (browser path;
    // worker reconcile does the same for source=agent).
    for (const prior of listPendingProposals({ type: "quote.lines_propose" })) {
      const priorReq =
        typeof prior.payload.partsRequestId === "string"
          ? prior.payload.partsRequestId
          : "";
      const priorQuote =
        typeof prior.payload.quoteId === "string" ? prior.payload.quoteId : "";
      if (
        priorQuote === quote.id &&
        priorReq === request.id &&
        prior.fingerprint !== fingerprint
      ) {
        await setProposalStatus(prior.id, "superseded", {
          decidedBy: "Backoffice Agent",
          note: "Parts request content changed — newer line suggestion replaces this.",
        });
      }
    }

    const result = await ensurePendingProposal({
      skill: "quote",
      type: "quote.lines_propose",
      fingerprint,
      payload,
      reason: built.reason,
      confidence: payloadNeedsPricing(payload) ? 0.55 : 0.75,
      entityType: "quote",
      entityId: quote.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed quote line changes for ${formatQuoteNumber(quote.number)}`,
      });
    }
    out.push(proposal);
  }

  return out;
}

function asPayload(
  raw: Record<string, unknown>,
): QuoteLinesProposePayload | null {
  const quoteId = typeof raw.quoteId === "string" ? raw.quoteId : "";
  const partsRequestId =
    typeof raw.partsRequestId === "string" ? raw.partsRequestId : "";
  const quoteUpdatedAtAtPropose =
    typeof raw.quoteUpdatedAtAtPropose === "string"
      ? raw.quoteUpdatedAtAtPropose
      : "";
  if (!quoteId || !partsRequestId || !quoteUpdatedAtAtPropose) return null;
  return {
    title: typeof raw.title === "string" ? raw.title : "Quote lines",
    quoteId,
    quoteNumber:
      typeof raw.quoteNumber === "number" ? raw.quoteNumber : 0,
    partsRequestId,
    jobId: typeof raw.jobId === "string" ? raw.jobId : "",
    customerId: typeof raw.customerId === "string" ? raw.customerId : "",
    customerName:
      typeof raw.customerName === "string" ? raw.customerName : "Customer",
    quoteUpdatedAtAtPropose,
    adds: Array.isArray(raw.adds) ? (raw.adds as QuoteLinesAdd[]) : [],
    updates: Array.isArray(raw.updates)
      ? (raw.updates as QuoteLinesUpdate[])
      : [],
  };
}

/**
 * Confirm: draft + stale check; re-read book prices; apply updates then adds.
 */
export async function confirmQuoteLinesProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<QuoteLinesConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "quote.lines_propose") {
    return { ok: false, reason: "Not a quote.lines_propose proposal" };
  }

  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid quote lines payload" };
  if (payloadNeedsPricing(payload)) {
    return {
      ok: false,
      reason:
        "Unpriced lines still need a price or price-book link before Confirm",
    };
  }

  const quote = getQuotesSnapshot().quotes.find((q) => q.id === payload.quoteId);
  if (!quote) return { ok: false, reason: "Quote not found" };
  if (quote.status !== "draft") {
    return {
      ok: false,
      reason: `Quote is ${quote.status} — only draft quotes can receive line changes`,
    };
  }
  if (quote.updatedAt !== payload.quoteUpdatedAtAtPropose) {
    return {
      ok: false,
      reason:
        "Quote changed since this suggestion — dismiss and wait for a fresh proposal",
    };
  }

  if (!(await reloadPriceBookWithin(3000))) {
    return { ok: false, reason: "Couldn't check current prices. Try again." };
  }
  const book = getPriceBookSnapshot().items;
  const bookById = new Map(book.map((b) => [b.id, b]));

  const deltas: string[] = [];
  const services = quote.services.map((s) => ({ ...s }));

  for (const upd of payload.updates) {
    const idx = services.findIndex((s) => s.id === upd.serviceId);
    if (idx < 0) {
      return {
        ok: false,
        reason: `Quote line ${upd.serviceId} is gone — dismiss this proposal`,
      };
    }
    let unitCents = upd.unitCentsSnapshot;
    let name = upd.name;
    let itemType = upd.itemType;
    let priceBookItemId = upd.priceBookItemId;
    if (upd.priceBookItemId) {
      const live = bookById.get(upd.priceBookItemId);
      if (!live || live.archived) {
        return {
          ok: false,
          reason: `Price-book item for “${upd.name}” is missing — dismiss or reprice`,
        };
      }
      if (live.unitCents !== upd.unitCentsSnapshot) {
        deltas.push(
          `${live.name}: ${money(upd.unitCentsSnapshot)} → ${money(live.unitCents)}`,
        );
      }
      unitCents = live.unitCents;
      name = live.name;
      itemType = live.itemType;
      priceBookItemId = live.id;
    }
    services[idx] = {
      ...services[idx]!,
      name,
      unitCents,
      priceBookItemId,
      itemType,
      quantity: upd.quantity,
    };
  }

  for (const add of payload.adds) {
    let unitCents = add.unitCentsSnapshot;
    let name = add.name;
    let description = add.description;
    let itemType = add.itemType;
    let priceBookItemId = add.priceBookItemId;
    if (add.priceBookItemId) {
      const live = bookById.get(add.priceBookItemId);
      if (!live || live.archived) {
        return {
          ok: false,
          reason: `Price-book item for “${add.name}” is missing — dismiss or reprice`,
        };
      }
      if (live.unitCents !== add.unitCentsSnapshot) {
        deltas.push(
          `${live.name}: ${money(add.unitCentsSnapshot)} → ${money(live.unitCents)}`,
        );
      }
      unitCents = live.unitCents;
      name = live.name;
      description = live.description || description;
      itemType = live.itemType;
      priceBookItemId = live.id;
    }
    services.push({
      id: createServiceId(),
      name,
      description,
      quantity: add.quantity,
      unitCents,
      scheduleNote: "",
      priceBookItemId,
      itemType,
      optional: false,
    });
  }

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) return { ok: false, reason: "Already decided by someone else" };

  try {
    const next = appendActivity(
      { ...quote, services, updatedAt: new Date().toISOString() },
      `Office confirmed Backoffice quote line changes (${payload.updates.length} update(s), ${payload.adds.length} add(s))`,
    );
    upsertQuote(next);

    const number = formatQuoteNumber(quote.number);
    const deltaNote = deltas.length
      ? ` Price book moved since suggest: ${deltas.join("; ")}.`
      : "";
    const message = `Updated draft ${number} — ${payload.updates.length} line(s) patched, ${payload.adds.length} added.${deltaNote}`;

    flowEmitBackofficeProposal({
      kind: "backoffice.proposal.confirmed",
      proposal: { ...claimed, entityType: "quote", entityId: quote.id },
      summary: `Confirmed quote lines for ${number}`,
    });

    await patchBackofficeProposal(proposalId, {
      entityType: "quote",
      entityId: quote.id,
    });

    return { ok: true, proposal: claimed, message };
  } catch (error) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Confirm failed",
    };
  }
}

/** Patch needsPricing rows on a pending proposal (desk pricing affordance). */
export async function priceQuoteLinesProposal(
  proposalId: string,
  patch: {
    updates?: Array<{
      serviceId: string;
      unitCents?: number;
      priceBookItemId?: string | null;
      needsPricing?: boolean;
      name?: string;
    }>;
    adds?: Array<{
      index: number;
      unitCents?: number;
      priceBookItemId?: string | null;
      needsPricing?: boolean;
      name?: string;
    }>;
  },
): Promise<{ ok: true; proposal: BackofficeProposal } | { ok: false; reason: string }> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal || proposal.status !== "pending") {
    return { ok: false, reason: "Proposal not found or already decided" };
  }
  if (proposal.type !== "quote.lines_propose") {
    return { ok: false, reason: "Not a quote.lines_propose proposal" };
  }
  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid payload" };

  await ensurePriceBookHydrated();
  const bookById = new Map(
    getPriceBookSnapshot().items.map((b) => [b.id, b] as const),
  );

  const updates = payload.updates.map((u) => ({ ...u }));
  for (const p of patch.updates ?? []) {
    const u = updates.find((x) => x.serviceId === p.serviceId);
    if (!u) continue;
    if (typeof p.unitCents === "number" && p.unitCents >= 0) {
      u.unitCentsSnapshot = Math.round(p.unitCents);
      if (u.unitCentsSnapshot > 0) u.needsPricing = false;
    }
    if (p.priceBookItemId !== undefined) {
      u.priceBookItemId = p.priceBookItemId;
      if (p.priceBookItemId) {
        const live = bookById.get(p.priceBookItemId);
        if (live) {
          u.unitCentsSnapshot = live.unitCents;
          u.name = live.name;
          u.itemType = live.itemType;
          u.needsPricing = false;
        }
      }
    }
    if (typeof p.needsPricing === "boolean") u.needsPricing = p.needsPricing;
    if (typeof p.name === "string" && p.name.trim()) u.name = p.name.trim();
  }

  const adds = payload.adds.map((a) => ({ ...a }));
  for (const p of patch.adds ?? []) {
    const a = adds[p.index];
    if (!a) continue;
    if (typeof p.unitCents === "number" && p.unitCents >= 0) {
      a.unitCentsSnapshot = Math.round(p.unitCents);
      if (a.unitCentsSnapshot > 0) a.needsPricing = false;
    }
    if (p.priceBookItemId !== undefined) {
      a.priceBookItemId = p.priceBookItemId;
      if (p.priceBookItemId) {
        const live = bookById.get(p.priceBookItemId);
        if (live) {
          a.unitCentsSnapshot = live.unitCents;
          a.name = live.name;
          a.itemType = live.itemType;
          a.needsPricing = false;
        }
      }
    }
    if (typeof p.needsPricing === "boolean") a.needsPricing = p.needsPricing;
    if (typeof p.name === "string" && p.name.trim()) a.name = p.name.trim();
  }

  const nextPayload: QuoteLinesProposePayload = {
    ...payload,
    updates,
    adds,
  };
  const next = await patchBackofficeProposal(proposalId, {
    payload: nextPayload,
    confidence: payloadNeedsPricing(nextPayload) ? 0.55 : 0.8,
  });
  if (!next) return { ok: false, reason: "Could not update proposal" };
  return { ok: true, proposal: next };
}
