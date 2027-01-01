"use client";

/**
 * quote.from_assessment_propose — completed assessment → draft quote on Confirm.
 * No quote exists until the office confirms (propose→confirm).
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
  QuoteFromAssessmentPayload,
  QuoteLinesAdd,
} from "@/lib/backoffice/types";
import {
  assessmentQuoteContentRevision,
  assessmentQuoteFingerprint,
  buildAssessmentQuoteAdds,
} from "@/lib/backoffice/assessment-quote-build";
export {
  assessmentQuoteContentRevision,
  assessmentQuoteFingerprint,
  buildAssessmentQuoteAdds,
};
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  getAssessmentsSnapshot,
  upsertAssessment,
} from "@/lib/assessments";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  ensurePriceBookHydrated,
  getPriceBookSnapshot,
  reloadPriceBookWithin,
} from "@/lib/price-book";
import {
  appendActivity,
  createServiceId,
  emptyQuote,
  formatQuoteNumber,
  getQuotesSnapshot,
  savedQuoteNumber,
  upsertQuote,
  type QuoteService,
} from "@/lib/quotes";

export type AssessmentQuoteConfirmResult =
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

function asPayload(
  raw: Record<string, unknown>,
): QuoteFromAssessmentPayload | null {
  const assessmentId =
    typeof raw.assessmentId === "string" ? raw.assessmentId : "";
  const customerId = typeof raw.customerId === "string" ? raw.customerId : "";
  const siteId = typeof raw.siteId === "string" ? raw.siteId : "";
  const assessmentUpdatedAtAtPropose =
    typeof raw.assessmentUpdatedAtAtPropose === "string"
      ? raw.assessmentUpdatedAtAtPropose
      : "";
  const contentRevision =
    typeof raw.contentRevision === "string" ? raw.contentRevision : "";
  if (
    !assessmentId ||
    !customerId ||
    !siteId ||
    !assessmentUpdatedAtAtPropose ||
    !contentRevision
  ) {
    return null;
  }
  return {
    title: typeof raw.title === "string" ? raw.title : "Quote from assessment",
    assessmentId,
    customerId,
    customerName:
      typeof raw.customerName === "string" ? raw.customerName : "Customer",
    siteId,
    method:
      raw.method === "photos" || raw.method === "onsite" ? raw.method : null,
    notesSnapshot:
      typeof raw.notesSnapshot === "string" ? raw.notesSnapshot : "",
    assessmentUpdatedAtAtPropose,
    contentRevision,
    adds: Array.isArray(raw.adds) ? (raw.adds as QuoteLinesAdd[]) : [],
  };
}

/**
 * Browser sync — completed assessments without a linked quote.
 */
export async function syncAssessmentQuoteProposals(): Promise<
  BackofficeProposal[]
> {
  if (getBackofficeStoreMode() === "remote") {
    await ensurePriceBookHydrated();
  }

  const book = getPriceBookSnapshot().items;
  const out: BackofficeProposal[] = [];
  const assessments = getAssessmentsSnapshot().assessments.filter(
    (a) =>
      a.status === "completed" &&
      Boolean(a.customerId) &&
      Boolean(a.siteId) &&
      !a.quoteId,
  );

  for (const assessment of assessments) {
    const adds = buildAssessmentQuoteAdds(assessment, book);
    if (!adds.length) continue;

    const revision = assessmentQuoteContentRevision(
      assessment.notes,
      assessment.photoQuestion,
    );
    const fingerprint = assessmentQuoteFingerprint(assessment.id, revision);
    const customerName = customerLabel(assessment.customerId);
    const payload: QuoteFromAssessmentPayload = {
      title: `Quote from assessment — ${customerName}`,
      assessmentId: assessment.id,
      customerId: assessment.customerId,
      customerName,
      siteId: assessment.siteId,
      method: assessment.method,
      notesSnapshot: assessment.notes.trim() || assessment.photoQuestion.trim(),
      assessmentUpdatedAtAtPropose: assessment.updatedAt,
      contentRevision: revision,
      adds,
    };

    for (const prior of listPendingProposals({
      type: "quote.from_assessment_propose",
    })) {
      const priorId =
        typeof prior.payload.assessmentId === "string"
          ? prior.payload.assessmentId
          : "";
      if (priorId === assessment.id && prior.fingerprint !== fingerprint) {
        await setProposalStatus(prior.id, "superseded", {
          decidedBy: "Backoffice Agent",
          note: "Assessment notes changed — newer quote suggestion replaces this.",
        });
      }
    }

    const result = await ensurePendingProposal({
      skill: "quote",
      type: "quote.from_assessment_propose",
      fingerprint,
      payload,
      reason:
        `Completed assessment for ${customerName}: propose draft quote with ${adds.length} price-book line(s).` +
        (payload.notesSnapshot
          ? ` Notes: ${payload.notesSnapshot.slice(0, 140)}`
          : ""),
      confidence: 0.7,
      entityType: "assessment",
      entityId: assessment.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed draft quote from assessment ${assessment.id}`,
      });
    }
    out.push(proposal);
  }

  return out;
}

/**
 * Confirm: create draft quote + book lines, link assessment.quoteId.
 * Never sends the quote.
 */
export async function confirmAssessmentQuoteProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<AssessmentQuoteConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "quote.from_assessment_propose") {
    return { ok: false, reason: "Not a quote.from_assessment_propose" };
  }

  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid assessment quote payload" };
  if (!payload.adds.length) {
    return { ok: false, reason: "No suggested lines on this proposal" };
  }
  if (payload.adds.some((a) => a.needsPricing)) {
    return {
      ok: false,
      reason: "Unpriced lines still need a price before Confirm",
    };
  }

  const assessment = getAssessmentsSnapshot().assessments.find(
    (a) => a.id === payload.assessmentId,
  );
  if (!assessment) return { ok: false, reason: "Assessment not found" };
  if (assessment.status !== "completed") {
    return {
      ok: false,
      reason: `Assessment is ${assessment.status} — only completed assessments can become quotes`,
    };
  }
  if (assessment.updatedAt !== payload.assessmentUpdatedAtAtPropose) {
    return {
      ok: false,
      reason:
        "Assessment changed since this suggestion — dismiss and wait for a fresh proposal",
    };
  }
  if (assessment.quoteId) {
    const existing = getQuotesSnapshot().quotes.find(
      (q) => q.id === assessment.quoteId,
    );
    if (existing) {
      return {
        ok: false,
        reason: `Assessment already linked to quote ${formatQuoteNumber(existing.number)}`,
      };
    }
  }

  if (!(await reloadPriceBookWithin(3000))) {
    return { ok: false, reason: "Couldn't check current prices. Try again." };
  }
  const bookById = new Map(
    getPriceBookSnapshot().items.map((b) => [b.id, b] as const),
  );

  const deltas: string[] = [];
  const services: QuoteService[] = [];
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
    const quote = emptyQuote({
      customerId: payload.customerId,
      siteId: payload.siteId,
      status: "draft",
      title: `Assessment follow-up — ${payload.customerName}`,
      services,
      privateNotes: `Created from assessment ${payload.assessmentId} via Exception desk.`,
      customerMessage:
        "Thanks for letting us assess the property. Here’s a draft quote for the recommended work.",
    });
    const withActivity = appendActivity(
      quote,
      `Drafted from assessment (${payload.adds.length} price-book line(s))`,
    );
    upsertQuote(withActivity);

    upsertAssessment({
      ...assessment,
      quoteId: withActivity.id,
      updatedAt: new Date().toISOString(),
    });

    const number = formatQuoteNumber(await savedQuoteNumber(withActivity));
    const deltaNote = deltas.length
      ? ` Price book moved since suggest: ${deltas.join("; ")}.`
      : "";
    const message = `Created draft ${number} from assessment with ${services.length} line(s).${deltaNote}`;

    flowEmitBackofficeProposal({
      kind: "backoffice.proposal.confirmed",
      proposal: {
        ...claimed,
        entityType: "quote",
        entityId: withActivity.id,
      },
      summary: `Confirmed: draft ${number} from assessment`,
    });

    await patchBackofficeProposal(proposalId, {
      entityType: "quote",
      entityId: withActivity.id,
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
