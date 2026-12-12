"use client";

/**
 * parts.return_visit_unlock_propose — parts ready + quote approved → unlock WO.
 * Confirm recomputes ready and sets work_order_phase to parts_ready.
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
  PartsReturnVisitUnlockPayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  isInventoryHydratedForOrg,
} from "@/lib/inventory";
import {
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  linesForRequest,
  recomputePartsReady,
  requestPartsReady,
  returnVisitGate,
} from "@/lib/parts-requests";
import { getQuotesSnapshot } from "@/lib/quotes";
import {
  getJob,
  getScheduleSnapshot,
  setWorkOrderPhase,
} from "@/lib/schedule";
import { getWorkspaceState } from "@/lib/workspace/store";

export function returnVisitUnlockFingerprint(requestId: string): string {
  return `parts.return_visit_unlock:${requestId}`;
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

function asPayload(
  raw: Record<string, unknown>,
): PartsReturnVisitUnlockPayload | null {
  const jobId = typeof raw.jobId === "string" ? raw.jobId : "";
  const partsRequestId =
    typeof raw.partsRequestId === "string" ? raw.partsRequestId : "";
  const quoteId = typeof raw.quoteId === "string" ? raw.quoteId : "";
  if (!jobId || !partsRequestId || !quoteId) return null;
  return {
    title: typeof raw.title === "string" ? raw.title : "Return-visit unlock",
    jobId,
    jobTitle: typeof raw.jobTitle === "string" ? raw.jobTitle : "Job",
    customerId: typeof raw.customerId === "string" ? raw.customerId : "",
    customerName:
      typeof raw.customerName === "string" ? raw.customerName : "Customer",
    partsRequestId,
    quoteId,
    quoteNumber:
      typeof raw.quoteNumber === "number"
        ? raw.quoteNumber
        : raw.quoteNumber === null
          ? null
          : null,
    requestStatusAtPropose:
      typeof raw.requestStatusAtPropose === "string"
        ? raw.requestStatusAtPropose
        : "",
  };
}

/**
 * When visit-1 is parts_needed, quote is accepted, and parts cover (or already
 * ready), propose unlocking return-visit readiness on the WO.
 */
export async function syncPartsReturnVisitUnlockProposals(opts?: {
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
  const quotes = getQuotesSnapshot().quotes;
  const out: BackofficeProposal[] = [];
  const limit = opts?.limit ?? 8;

  for (const request of parts.requests) {
    if (out.length >= limit) break;
    if (
      request.status === "cancelled" ||
      request.status === "fulfilled_on_return" ||
      request.status === "draft"
    ) {
      continue;
    }
    if (!request.quoteId) continue;

    const job = getJob(request.jobId) ??
      getScheduleSnapshot().jobs.find((j) => j.id === request.jobId);
    if (!job || job.kind !== "job") continue;
    if (job.status === "cancelled" || job.status === "done") continue;
    if (job.workOrderPhase === "return_scheduled" || job.workOrderPhase === "completed") {
      continue;
    }

    const visit1 =
      (job.visits || []).find((v) => v.index === 1) || (job.visits || [])[0];
    if (!visit1 || visit1.outcome !== "parts_needed") continue;

    const quote = quotes.find((q) => q.id === request.quoteId);
    if (!quote || quote.status !== "accepted") continue;

    const lines = linesForRequest(parts, request.id);
    const techId = job.assigneeId;
    const coverReady =
      request.status === "ready" || requestPartsReady(inv, lines, techId);
    if (!coverReady) continue;

    // Already unlocked and gate is green — nothing for office to confirm.
    if (
      request.status === "ready" &&
      job.workOrderPhase === "parts_ready" &&
      returnVisitGate(job.id).ok
    ) {
      continue;
    }

    const customerName = customerLabel(job.customerId);
    const jobTitle = job.title || job.service || "Job";
    const payload: PartsReturnVisitUnlockPayload = {
      title: `Parts ready — unlock return · ${customerName}`,
      jobId: job.id,
      jobTitle,
      customerId: job.customerId ?? "",
      customerName,
      partsRequestId: request.id,
      quoteId: request.quoteId,
      quoteNumber: quote.number ?? null,
      requestStatusAtPropose: request.status,
    };

    const result = await ensurePendingProposal({
      skill: "parts",
      type: "parts.return_visit_unlock_propose",
      fingerprint: returnVisitUnlockFingerprint(request.id),
      payload,
      reason: `${jobTitle}: parts covered and quote accepted — unlock return-visit scheduling.`,
      confidence: 0.88,
      entityType: "job",
      entityId: job.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed return-visit unlock for job ${job.id}`,
      });
    }
    out.push(proposal);
  }

  return out;
}

export async function confirmPartsReturnVisitUnlockProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string }
> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "parts.return_visit_unlock_propose") {
    return { ok: false, reason: "Not a return-visit unlock proposal" };
  }
  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid unlock payload" };

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) {
    return { ok: false, reason: "Already decided by someone else" };
  }

  const quote = getQuotesSnapshot().quotes.find((q) => q.id === payload.quoteId);
  if (!quote || quote.status !== "accepted") {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return {
      ok: false,
      reason: "Quote is no longer accepted — dismiss this instead",
    };
  }

  const readyResult = recomputePartsReady(payload.partsRequestId);
  if (!readyResult.ok) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: readyResult.reason };
  }

  const request = readyResult.request;
  if (!request || request.status !== "ready") {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return {
      ok: false,
      reason: "Parts are not covered yet — pull/receive lines first",
    };
  }

  setWorkOrderPhase(payload.jobId, "parts_ready");

  const withEntity =
    (await patchBackofficeProposal(proposalId, {
      entityType: "job",
      entityId: payload.jobId,
    })) ?? {
      ...claimed,
      entityType: "job",
      entityId: payload.jobId,
    };

  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: withEntity,
    summary: `Confirmed return-visit unlock for job ${payload.jobId}`,
  });

  const gate = returnVisitGate(payload.jobId);
  return {
    ok: true,
    proposal: withEntity,
    message: gate.ok
      ? `Return visit unlocked for ${payload.customerName} — schedule it from the job.`
      : `Parts marked ready for ${payload.customerName}${gate.reason ? ` (${gate.reason})` : ""}.`,
  };
}
