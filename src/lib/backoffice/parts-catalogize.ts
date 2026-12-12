"use client";

/**
 * parts.catalogize_propose — free-text unmatched part → SKU + quote price + order stub.
 * Office sets sell before Confirm; never scrapes the web; never marks PO ordered.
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
  PartsCatalogizeOrderMode,
  PartsCatalogizePayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  createPurchaseOrder,
  ensureInventoryHydrated,
  getInventorySnapshot,
  isInventoryHydratedForOrg,
  upsertItem,
  warehouseLocation,
} from "@/lib/inventory";
import {
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  linkPartsRequestLineToItem,
  linesForRequest,
  markLineOrderFromPartner,
} from "@/lib/parts-requests";
import {
  getQuotesSnapshot,
  upsertQuote,
} from "@/lib/quotes";
import { getJob } from "@/lib/schedule";
import { getWorkspaceState } from "@/lib/workspace/store";

export type CatalogizeConfirmResult =
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string };

export function catalogizeContentRevision(
  freeTextName: string,
  qty: number,
): string {
  const blob = `${freeTextName.trim()}|${qty}`;
  let hash = 0;
  for (let i = 0; i < blob.length; i++) {
    hash = (hash * 31 + blob.charCodeAt(i)) | 0;
  }
  return `r${(hash >>> 0).toString(36)}`;
}

export function catalogizeFingerprint(
  partsRequestId: string,
  lineId: string,
  contentRevision: string,
): string {
  return `parts.catalogize:${partsRequestId}:${lineId}:${contentRevision}`;
}

export function catalogizeNeedsPricing(
  payload: PartsCatalogizePayload | Record<string, unknown>,
): boolean {
  if (typeof payload.needsPricing === "boolean") return payload.needsPricing;
  const price =
    typeof payload.priceCents === "number" ? payload.priceCents : 0;
  return price <= 0;
}

function customerLabel(customerId: string | null): string {
  if (!customerId) return "Customer";
  const c = getCustomersSnapshot().customers.find((x) => x.id === customerId);
  if (!c) return "Customer";
  return (
    c.companyName?.trim() ||
    `${c.firstName} ${c.lastName}`.trim() ||
    "Customer"
  );
}

/** Uppercase alphanumeric SKU from free text; append -2/-3 on collision. */
export function proposeSkuFromFreeText(
  freeText: string,
  existingSkus: Set<string>,
): string {
  let base = freeText
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!base) base = "PART";
  if (!existingSkus.has(base.toLowerCase())) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base.slice(0, 28)}-${n}`;
    if (!existingSkus.has(candidate.toLowerCase())) return candidate;
  }
  return `${base}-${Date.now().toString(36).toUpperCase()}`;
}

function asPayload(
  raw: Record<string, unknown>,
): PartsCatalogizePayload | null {
  const partsRequestId =
    typeof raw.partsRequestId === "string" ? raw.partsRequestId : "";
  const lineId = typeof raw.lineId === "string" ? raw.lineId : "";
  const jobId = typeof raw.jobId === "string" ? raw.jobId : "";
  const freeTextName =
    typeof raw.freeTextName === "string" ? raw.freeTextName : "";
  const sku = typeof raw.sku === "string" ? raw.sku : "";
  const name = typeof raw.name === "string" ? raw.name : "";
  const qty = typeof raw.qty === "number" ? raw.qty : NaN;
  const contentRevision =
    typeof raw.contentRevision === "string" ? raw.contentRevision : "";
  const orderMode = raw.orderMode;
  if (
    !partsRequestId ||
    !lineId ||
    !jobId ||
    !freeTextName ||
    !sku ||
    !name ||
    !contentRevision ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    (orderMode !== "partner" &&
      orderMode !== "po_draft" &&
      orderMode !== "none")
  ) {
    return null;
  }
  const priceCents = typeof raw.priceCents === "number" ? raw.priceCents : 0;
  return {
    title: typeof raw.title === "string" ? raw.title : "Catalogize unknown part",
    partsRequestId,
    lineId,
    jobId,
    jobTitle: typeof raw.jobTitle === "string" ? raw.jobTitle : "Job",
    customerId: typeof raw.customerId === "string" ? raw.customerId : "",
    customerName:
      typeof raw.customerName === "string" ? raw.customerName : "Customer",
    freeTextName,
    qty,
    contentRevision,
    sku,
    name,
    category: typeof raw.category === "string" ? raw.category : "",
    supplierId:
      typeof raw.supplierId === "string"
        ? raw.supplierId
        : raw.supplierId === null
          ? null
          : null,
    supplierName:
      typeof raw.supplierName === "string" ? raw.supplierName : "",
    supplierSku: typeof raw.supplierSku === "string" ? raw.supplierSku : "",
    costCents: typeof raw.costCents === "number" ? raw.costCents : 0,
    priceCents,
    costUnknown: Boolean(raw.costUnknown),
    reorderAt: typeof raw.reorderAt === "number" ? raw.reorderAt : 0,
    quoteId: typeof raw.quoteId === "string" ? raw.quoteId : null,
    quoteServiceId:
      typeof raw.quoteServiceId === "string" ? raw.quoteServiceId : null,
    quoteUpdatedAtAtPropose:
      typeof raw.quoteUpdatedAtAtPropose === "string"
        ? raw.quoteUpdatedAtAtPropose
        : null,
    orderMode: orderMode as PartsCatalogizeOrderMode,
    partnerName: typeof raw.partnerName === "string" ? raw.partnerName : "",
    partnerNote: typeof raw.partnerNote === "string" ? raw.partnerNote : "",
    poLocationId:
      typeof raw.poLocationId === "string" ? raw.poLocationId : null,
    needsPricing: priceCents <= 0,
  };
}

function findQuoteServiceId(
  quoteId: string | null,
  freeTextName: string,
): { serviceId: string | null; updatedAt: string | null } {
  if (!quoteId) return { serviceId: null, updatedAt: null };
  const quote = getQuotesSnapshot().quotes.find((q) => q.id === quoteId);
  if (!quote || quote.status !== "draft") {
    return { serviceId: null, updatedAt: quote?.updatedAt ?? null };
  }
  const needle = freeTextName.trim().toLowerCase();
  const match =
    quote.services.find((s) => {
      const blob = `${s.name} ${s.description}`.toLowerCase();
      return (
        blob.includes(needle) ||
        blob.includes("unmatched") ||
        blob.includes("confirm price")
      );
    }) ?? null;
  return {
    serviceId: match?.id ?? null,
    updatedAt: quote.updatedAt,
  };
}

/**
 * Browser sync — free-text unmatched lines on open parts requests.
 */
export async function syncPartsCatalogizeProposals(opts?: {
  limit?: number;
}): Promise<BackofficeProposal[]> {
  if (getBackofficeStoreMode() === "remote") {
    const orgId = getWorkspaceState().orgId!;
    await Promise.all([
      ensureInventoryHydrated(),
      ensurePartsRequestsHydrated(),
    ]);
    if (!isInventoryHydratedForOrg(orgId)) return [];
  }

  const inv = getInventorySnapshot();
  const parts = getPartsRequestsSnapshot();
  const warehouse = warehouseLocation(inv);
  const existingSkus = new Set(
    inv.items.map((i) => i.sku.trim().toLowerCase()).filter(Boolean),
  );
  const existingNames = new Set(
    inv.items.map((i) => i.name.trim().toLowerCase()).filter(Boolean),
  );

  const out: BackofficeProposal[] = [];
  const limit = opts?.limit ?? 8;

  for (const request of parts.requests) {
    if (out.length >= limit) break;
    if (
      request.status !== "submitted" &&
      request.status !== "in_shop" &&
      request.status !== "ready"
    ) {
      continue;
    }
    const job = getJob(request.jobId);
    if (!job || job.kind !== "job") continue;

    for (const line of linesForRequest(parts, request.id)) {
      if (out.length >= limit) break;
      if (line.itemId) continue;
      const freeText = (line.freeTextName || "").trim();
      if (!freeText) continue;
      if (line.status === "cancelled" || line.status === "consumed") continue;

      const lower = freeText.toLowerCase();
      if (existingSkus.has(lower) || existingNames.has(lower)) continue;

      const contentRevision = catalogizeContentRevision(freeText, line.qty);
      const fingerprint = catalogizeFingerprint(
        request.id,
        line.id,
        contentRevision,
      );
      const sku = proposeSkuFromFreeText(freeText, existingSkus);
      const customerName = customerLabel(job.customerId);
      const jobTitle = job.title || job.service || "Job";
      const quoteMatch = findQuoteServiceId(request.quoteId, freeText);

      const payload: PartsCatalogizePayload = {
        title: `Catalogize ${freeText} — ${customerName}`,
        partsRequestId: request.id,
        lineId: line.id,
        jobId: job.id,
        jobTitle,
        customerId: job.customerId ?? "",
        customerName,
        freeTextName: freeText,
        qty: line.qty,
        contentRevision,
        sku,
        name: freeText,
        category: "",
        supplierId: null,
        supplierName: "",
        supplierSku: "",
        costCents: 0,
        priceCents: 0,
        costUnknown: true,
        reorderAt: 0,
        quoteId: request.quoteId,
        quoteServiceId: quoteMatch.serviceId,
        quoteUpdatedAtAtPropose: quoteMatch.updatedAt,
        orderMode: "partner",
        partnerName: "",
        partnerNote: `Backoffice catalogize — ${freeText}`,
        poLocationId: warehouse?.id ?? null,
        needsPricing: true,
      };

      for (const prior of listPendingProposals({
        type: "parts.catalogize_propose",
      })) {
        const priorLine =
          typeof prior.payload.lineId === "string" ? prior.payload.lineId : "";
        if (priorLine === line.id && prior.fingerprint !== fingerprint) {
          await setProposalStatus(prior.id, "superseded", {
            decidedBy: "Backoffice Agent",
            note: "Free-text line changed — newer catalogize replaces this.",
          });
        }
      }

      const result = await ensurePendingProposal({
        skill: "parts",
        type: "parts.catalogize_propose",
        fingerprint,
        payload,
        reason: `${jobTitle}: unmatched “${freeText}” — create SKU, set sell price, order stub.`,
        confidence: 0.65,
        entityType: "parts_request",
        entityId: request.id,
      });
      if (!result) continue;
      const { proposal, created } = result;
      if (created) {
        flowEmitBackofficeProposal({
          kind: "backoffice.proposal.created",
          proposal,
          summary: `Proposed catalogize for “${freeText}” on request ${request.id}`,
        });
      }
      out.push(proposal);
    }
  }

  return out;
}

/**
 * Desk edit: set sell/cost/SKU/partner/orderMode on a pending proposal.
 */
export async function patchPartsCatalogizeProposal(
  proposalId: string,
  patch: {
    sku?: string;
    name?: string;
    category?: string;
    supplierId?: string | null;
    supplierName?: string;
    supplierSku?: string;
    costCents?: number;
    priceCents?: number;
    costUnknown?: boolean;
    reorderAt?: number;
    orderMode?: PartsCatalogizeOrderMode;
    partnerName?: string;
    partnerNote?: string;
  },
): Promise<
  { ok: true; proposal: BackofficeProposal } | { ok: false; reason: string }
> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal || proposal.status !== "pending") {
    return { ok: false, reason: "Proposal not found or already decided" };
  }
  if (proposal.type !== "parts.catalogize_propose") {
    return { ok: false, reason: "Not a catalogize proposal" };
  }
  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid payload" };

  const next: PartsCatalogizePayload = {
    ...payload,
    sku:
      typeof patch.sku === "string" && patch.sku.trim()
        ? patch.sku.trim()
        : payload.sku,
    name:
      typeof patch.name === "string" && patch.name.trim()
        ? patch.name.trim()
        : payload.name,
    category:
      typeof patch.category === "string" ? patch.category : payload.category,
    supplierId:
      patch.supplierId !== undefined ? patch.supplierId : payload.supplierId,
    supplierName:
      typeof patch.supplierName === "string"
        ? patch.supplierName
        : payload.supplierName,
    supplierSku:
      typeof patch.supplierSku === "string"
        ? patch.supplierSku
        : payload.supplierSku,
    costCents:
      typeof patch.costCents === "number" && patch.costCents >= 0
        ? Math.round(patch.costCents)
        : payload.costCents,
    priceCents:
      typeof patch.priceCents === "number" && patch.priceCents >= 0
        ? Math.round(patch.priceCents)
        : payload.priceCents,
    costUnknown:
      typeof patch.costUnknown === "boolean"
        ? patch.costUnknown
        : payload.costUnknown,
    reorderAt:
      typeof patch.reorderAt === "number" && patch.reorderAt >= 0
        ? patch.reorderAt
        : payload.reorderAt,
    orderMode: patch.orderMode ?? payload.orderMode,
    partnerName:
      typeof patch.partnerName === "string"
        ? patch.partnerName
        : payload.partnerName,
    partnerNote:
      typeof patch.partnerNote === "string"
        ? patch.partnerNote
        : payload.partnerNote,
  };
  next.needsPricing = next.priceCents <= 0;

  const updated = await patchBackofficeProposal(proposalId, {
    payload: next,
    confidence: next.needsPricing ? 0.55 : 0.85,
  });
  if (!updated) return { ok: false, reason: "Could not update proposal" };
  return { ok: true, proposal: updated };
}

export async function confirmPartsCatalogizeProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<CatalogizeConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "parts.catalogize_propose") {
    return { ok: false, reason: "Not a catalogize proposal" };
  }
  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid catalogize payload" };
  if (payload.priceCents <= 0) {
    return {
      ok: false,
      reason: "Set a sell price first (Set details)",
    };
  }
  if (payload.costCents < 0) {
    return { ok: false, reason: "Cost cannot be negative" };
  }
  if (payload.orderMode === "partner" && !payload.partnerName.trim()) {
    return {
      ok: false,
      reason: "Partner name required for order stub (or switch order mode)",
    };
  }
  if (payload.orderMode === "po_draft" && !payload.poLocationId) {
    return { ok: false, reason: "No warehouse location for draft PO" };
  }

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) {
    return { ok: false, reason: "Already decided by someone else" };
  }

  const rollback = async () => {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
  };

  try {
    const itemResult = upsertItem({
      sku: payload.sku,
      name: payload.name,
      category: payload.category,
      costCents: payload.costCents,
      priceCents: payload.priceCents,
      supplierId: payload.supplierId,
      supplierSku: payload.supplierSku,
      reorderAt: payload.reorderAt,
      lastCostCents: payload.costCents,
    });
    if (!itemResult.ok) {
      await rollback();
      return { ok: false, reason: itemResult.reason };
    }
    const item = itemResult.state.items.find(
      (i) => i.sku.toLowerCase() === payload.sku.toLowerCase(),
    );
    if (!item) {
      await rollback();
      return { ok: false, reason: "Created item not found after upsert" };
    }

    const link = linkPartsRequestLineToItem({
      requestId: payload.partsRequestId,
      lineId: payload.lineId,
      itemId: item.id,
      unitPriceCents: payload.priceCents,
    });
    if (!link.ok) {
      await rollback();
      return { ok: false, reason: link.reason };
    }

    let quoteNote = "";
    if (payload.quoteId && payload.quoteServiceId) {
      const quote = getQuotesSnapshot().quotes.find(
        (q) => q.id === payload.quoteId,
      );
      if (!quote) {
        quoteNote = " Quote missing — skipped price patch.";
      } else if (quote.status !== "draft") {
        quoteNote = ` Quote is ${quote.status} — skipped price patch.`;
      } else if (
        payload.quoteUpdatedAtAtPropose &&
        quote.updatedAt !== payload.quoteUpdatedAtAtPropose
      ) {
        quoteNote = " Quote changed since propose — skipped price patch.";
      } else {
        const services = quote.services.map((s) =>
          s.id === payload.quoteServiceId
            ? {
                ...s,
                name: `Parts — ${payload.name}`,
                description: `SKU ${payload.sku} · catalogized from free-text`,
                unitCents: payload.priceCents,
                quantity: payload.qty,
                itemType: "material" as const,
              }
            : s,
        );
        upsertQuote({
          ...quote,
          services,
          updatedAt: new Date().toISOString(),
        });
        quoteNote = " Quote line priced.";
      }
    } else if (payload.quoteId) {
      quoteNote = " No matching quote line — skipped price patch.";
    }

    // Order stub is best-effort after catalogize+link succeed (avoid orphan SKU on retry).
    let orderNote = "";
    if (payload.orderMode === "partner") {
      const ordered = markLineOrderFromPartner({
        requestId: payload.partsRequestId,
        lineId: payload.lineId,
        partnerName: payload.partnerName.trim(),
        note: payload.partnerNote || undefined,
      });
      orderNote = ordered.ok
        ? ` Partner order stub: ${payload.partnerName.trim()}.`
        : ` Partner order skipped (${ordered.reason}).`;
    } else if (payload.orderMode === "po_draft" && payload.poLocationId) {
      const po = createPurchaseOrder({
        supplierId: payload.supplierId,
        locationId: payload.poLocationId,
        lines: [
          {
            itemId: item.id,
            qtyOrdered: payload.qty,
            unitCostCents: payload.costCents,
            supplierSku: payload.supplierSku,
          },
        ],
        note: `Backoffice catalogize — ${payload.freeTextName}`,
        createdByName: opts?.decidedBy ?? "Office (Backoffice Agent)",
        markOrdered: false,
      });
      if (po.ok) {
        const poNumber = po.state.purchaseOrders[0]?.poNumber ?? "draft PO";
        orderNote = ` Draft ${poNumber} created (not sent).`;
      } else {
        orderNote = ` Draft PO skipped (${po.reason}).`;
      }
    }

    const withEntity =
      (await patchBackofficeProposal(proposalId, {
        entityType: "inventory_item",
        entityId: item.id,
      })) ?? {
        ...claimed,
        entityType: "inventory_item",
        entityId: item.id,
      };

    flowEmitBackofficeProposal({
      kind: "backoffice.proposal.confirmed",
      proposal: withEntity,
      summary: `Catalogized ${payload.sku} from “${payload.freeTextName}”`,
    });

    return {
      ok: true,
      proposal: withEntity,
      message: `Created ${payload.sku} @ $${(payload.priceCents / 100).toFixed(2)} and linked the parts line.${quoteNote}${orderNote}`,
    };
  } catch (error) {
    await rollback();
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Confirm failed",
    };
  }
}
