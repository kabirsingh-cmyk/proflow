"use client";

/**
 * parts.job_pick_propose — keyword part picks for upcoming jobs.
 * Confirm appends/creates a draft parts request (never auto-submits).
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
  PartsJobPickLine,
  PartsJobPickPayload,
} from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  isInventoryHydratedForOrg,
} from "@/lib/inventory";
import { suggestPartsForJob } from "@/lib/inventory-suggestions";
import {
  appendPartsRequestLines,
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  linesForRequest,
  requestForJob,
} from "@/lib/parts-requests";
import { getScheduleSnapshot, type Job } from "@/lib/schedule";
import { getWorkspaceState } from "@/lib/workspace/store";

export function jobPickContentRevision(
  job: Pick<Job, "title" | "service" | "notes" | "internalNotes" | "diagnoseNotes">,
  itemIds: string[],
): string {
  const blob = [
    job.title || "",
    job.service || "",
    job.notes || "",
    job.internalNotes || "",
    job.diagnoseNotes || "",
    ...[...itemIds].sort(),
  ].join("|");
  let hash = 0;
  for (let i = 0; i < blob.length; i++) {
    hash = (hash * 31 + blob.charCodeAt(i)) | 0;
  }
  return `r${(hash >>> 0).toString(36)}`;
}

export function jobPickFingerprint(
  jobId: string,
  contentRevision: string,
): string {
  return `parts.job_pick:${jobId}:${contentRevision}`;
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
): PartsJobPickPayload | null {
  const jobId = typeof raw.jobId === "string" ? raw.jobId : "";
  const contentRevision =
    typeof raw.contentRevision === "string" ? raw.contentRevision : "";
  const linesRaw = Array.isArray(raw.lines) ? raw.lines : [];
  const lines: PartsJobPickLine[] = [];
  for (const row of linesRaw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const itemId = typeof r.itemId === "string" ? r.itemId : "";
    const qty = typeof r.qty === "number" ? r.qty : 1;
    if (!itemId || qty <= 0) continue;
    lines.push({
      itemId,
      sku: typeof r.sku === "string" ? r.sku : itemId,
      itemName: typeof r.itemName === "string" ? r.itemName : "",
      qty,
      reason: typeof r.reason === "string" ? r.reason : "",
    });
  }
  if (!jobId || !contentRevision || !lines.length) return null;
  return {
    title: typeof raw.title === "string" ? raw.title : "Job part pick",
    jobId,
    jobTitle: typeof raw.jobTitle === "string" ? raw.jobTitle : "Job",
    customerId: typeof raw.customerId === "string" ? raw.customerId : "",
    customerName:
      typeof raw.customerName === "string" ? raw.customerName : "Customer",
    scheduledDate:
      typeof raw.scheduledDate === "string" ? raw.scheduledDate : "",
    contentRevision,
    lines,
    problemNotes:
      typeof raw.problemNotes === "string" ? raw.problemNotes : "",
  };
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Upcoming jobs (today → +2 days) with keyword part suggestions not already
 * on the WO parts request.
 */
export async function syncPartsJobPickProposals(opts?: {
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
  const today = todayIso();
  const until = addDaysIso(today, 2);
  const jobs = getScheduleSnapshot().jobs.filter((j) => {
    if (j.kind !== "job") return false;
    if (j.status === "cancelled" || j.status === "done") return false;
    if (!j.date || j.date < today || j.date > until) return false;
    return true;
  });

  const out: BackofficeProposal[] = [];
  const limit = opts?.limit ?? 8;
  let count = 0;

  for (const job of jobs) {
    if (count >= limit) break;
    const suggestions = suggestPartsForJob(inv, {
      title: job.title,
      service: job.service,
      notes: job.notes,
      internalNotes: `${job.internalNotes || ""} ${job.diagnoseNotes || ""}`,
      limit: 5,
    });
    if (!suggestions.length) continue;

    const request = requestForJob(parts, job.id);
    if (
      request &&
      (request.status === "ready" ||
        request.status === "fulfilled_on_return" ||
        request.status === "cancelled")
    ) {
      continue;
    }
    const existingIds = new Set(
      request
        ? linesForRequest(parts, request.id)
            .filter((l) => l.status !== "cancelled" && l.itemId)
            .map((l) => l.itemId!)
        : [],
    );
    const lines: PartsJobPickLine[] = suggestions
      .filter((s) => !existingIds.has(s.itemId))
      .map((s) => ({
        itemId: s.itemId,
        sku: s.sku,
        itemName: s.itemName,
        qty: s.qty,
        reason: s.reason,
      }));
    if (!lines.length) continue;

    const contentRevision = jobPickContentRevision(
      job,
      lines.map((l) => l.itemId),
    );
    const fingerprint = jobPickFingerprint(job.id, contentRevision);
    const customerName = customerLabel(job.customerId);
    const jobTitle = job.title || job.service || "Job";
    const skus = lines.map((l) => l.sku).join(", ");
    const payload: PartsJobPickPayload = {
      title: `Stage parts — ${customerName}`,
      jobId: job.id,
      jobTitle,
      customerId: job.customerId ?? "",
      customerName,
      scheduledDate: job.date,
      contentRevision,
      lines,
      problemNotes:
        (job.diagnoseNotes || job.notes || "").trim() ||
        `Suggested from job text for ${jobTitle}`,
    };

    for (const prior of listPendingProposals({
      type: "parts.job_pick_propose",
    })) {
      const priorJob =
        typeof prior.payload.jobId === "string" ? prior.payload.jobId : "";
      if (priorJob === job.id && prior.fingerprint !== fingerprint) {
        await setProposalStatus(prior.id, "superseded", {
          decidedBy: "Backoffice Agent",
          note: "Job text / picks changed — newer pick replaces this.",
        });
      }
    }

    const result = await ensurePendingProposal({
      skill: "parts",
      type: "parts.job_pick_propose",
      fingerprint,
      payload,
      reason: `${jobTitle} (${job.date}): suggest ${skus}`,
      confidence: 0.7,
      entityType: "job",
      entityId: job.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed job part pick for ${job.id}: ${skus}`,
      });
    }
    out.push(proposal);
    count += 1;
  }

  return out;
}

export async function confirmPartsJobPickProposal(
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
  if (proposal.type !== "parts.job_pick_propose") {
    return { ok: false, reason: "Not a job part pick proposal" };
  }
  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid job pick payload" };

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) {
    return { ok: false, reason: "Already decided by someone else" };
  }

  const result = appendPartsRequestLines({
    jobId: payload.jobId,
    lines: payload.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
    problemNotes: payload.problemNotes,
    requestedByName: opts?.decidedBy ?? "Office (Backoffice Agent)",
    requestedByRole: "office",
  });
  if (!result.ok) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: result.reason };
  }

  const requestId = result.request?.id ?? null;
  const withEntity =
    (await patchBackofficeProposal(proposalId, {
      entityType: "parts_request",
      entityId: requestId,
    })) ?? {
      ...claimed,
      entityType: "parts_request",
      entityId: requestId,
    };

  const skus = payload.lines.map((l) => l.sku).join(", ");
  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: withEntity,
    summary: `Confirmed job part pick for ${payload.jobId}: ${skus}`,
  });
  return {
    ok: true,
    proposal: withEntity,
    message: `Attached ${payload.lines.length} part(s) (${skus}) to a draft parts request — review/submit from the job or Parts queue.`,
  };
}
