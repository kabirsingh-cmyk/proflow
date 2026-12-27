"use client";

/**
 * expense.categorize_propose — link receipt to job + category.
 * expense.job_cost_gap_flag — Exception only (no Confirm money write).
 */

import {
  buildExpenseCategorizeCandidate,
  buildJobCostGapCandidate,
  suggestExpenseCategory,
  suggestJobForExpense,
  type ExpenseJobCandidate,
} from "@/lib/backoffice/expense-build";
import {
  ensurePendingProposal,
  getBackofficeStoreMode,
  getBackofficeProposalById,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  ExpenseCategorizePayload,
} from "@/lib/backoffice/types";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  ensureExpensesHydrated,
  getExpensesSnapshot,
  listActiveExpenses,
  updateExpense,
  type Expense,
} from "@/lib/expenses";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  getInvoicesSnapshot,
  invoiceSubtotalCents,
} from "@/lib/invoices";
import { getScheduleSnapshot, type Job } from "@/lib/schedule";
import {
  computeJobCosting,
  ensureTimesheetsHydrated,
} from "@/lib/timesheets";
export type ExpenseConfirmResult =
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string };

function asCategorizePayload(
  raw: Record<string, unknown>,
): ExpenseCategorizePayload | null {
  const expenseId = typeof raw.expenseId === "string" ? raw.expenseId : "";
  if (!expenseId) return null;
  const proposedCategory =
    typeof raw.proposedCategory === "string" ? raw.proposedCategory.trim() : "";
  const proposedJobId =
    typeof raw.proposedJobId === "string" && raw.proposedJobId.trim()
      ? raw.proposedJobId.trim()
      : raw.proposedJobId === null
        ? null
        : null;
  return {
    title: typeof raw.title === "string" ? raw.title : "Expense categorize",
    expenseId,
    vendor: typeof raw.vendor === "string" ? raw.vendor : "",
    totalCents: typeof raw.totalCents === "number" ? raw.totalCents : 0,
    currency: typeof raw.currency === "string" ? raw.currency : "USD",
    currentCategory:
      typeof raw.currentCategory === "string" ? raw.currentCategory : "",
    currentJobId:
      typeof raw.currentJobId === "string"
        ? raw.currentJobId
        : raw.currentJobId === null
          ? null
          : null,
    currentJobTitle:
      typeof raw.currentJobTitle === "string"
        ? raw.currentJobTitle
        : raw.currentJobTitle === null
          ? null
          : null,
    proposedCategory,
    proposedJobId,
    proposedJobTitle:
      typeof raw.proposedJobTitle === "string"
        ? raw.proposedJobTitle
        : raw.proposedJobTitle === null
          ? null
          : null,
    proposedCustomerId:
      typeof raw.proposedCustomerId === "string"
        ? raw.proposedCustomerId
        : raw.proposedCustomerId === null
          ? null
          : null,
    proposedCustomerName:
      typeof raw.proposedCustomerName === "string"
        ? raw.proposedCustomerName
        : raw.proposedCustomerName === null
          ? null
          : null,
    matchReason:
      typeof raw.matchReason === "string"
        ? raw.matchReason
        : raw.matchReason === null
          ? null
          : null,
  };
}

function jobToCandidate(job: Job, customerName: string | null): ExpenseJobCandidate {
  return {
    id: job.id,
    title: job.title,
    service: job.service || null,
    notes: job.notes || null,
    internalNotes: job.internalNotes || null,
    status: job.status,
    customerId: job.customerId || null,
    customerName,
    date: job.date || null,
  };
}

function customerNameFor(customerId: string | null | undefined): string | null {
  if (!customerId) return null;
  const c = getCustomersSnapshot().customers.find((x) => x.id === customerId);
  if (!c) return null;
  return (
    c.companyName?.trim() ||
    `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() ||
    null
  );
}

function buildCategorizeFromExpense(
  expense: Expense,
  jobs: ExpenseJobCandidate[],
): ReturnType<typeof buildExpenseCategorizeCandidate> {
  const proposedCategory =
    suggestExpenseCategory({
      vendor: expense.vendor,
      notes: expense.notes,
      lineHints: expense.lineHints,
      currentCategory: expense.category,
    }) || (expense.category.trim() ? null : "Other");

  let proposedJobId = expense.jobId;
  let proposedJobTitle: string | null = null;
  let proposedCustomerId: string | null = null;
  let proposedCustomerName: string | null = null;
  let matchReason: string | null = null;

  if (expense.jobId) {
    const linked = jobs.find((j) => j.id === expense.jobId);
    proposedJobTitle = linked?.title ?? null;
    proposedCustomerId = linked?.customerId ?? null;
    proposedCustomerName = linked?.customerName ?? null;
  } else if (!expense.isShopCost) {
    const match = suggestJobForExpense({
      vendor: expense.vendor,
      notes: expense.notes,
      lineHints: expense.lineHints,
      jobs,
    });
    if (match) {
      proposedJobId = match.job.id;
      proposedJobTitle = match.job.title;
      proposedCustomerId = match.job.customerId;
      proposedCustomerName = match.job.customerName;
      matchReason = match.reason;
    }
  }

  const currentJob = expense.jobId
    ? jobs.find((j) => j.id === expense.jobId)
    : null;

  return buildExpenseCategorizeCandidate({
    expenseId: expense.id,
    vendor: expense.vendor,
    totalCents: expense.totalCents,
    currency: expense.currency,
    notes: expense.notes,
    lineHints: expense.lineHints,
    currentCategory: expense.category,
    currentJobId: expense.jobId,
    currentJobTitle: currentJob?.title ?? null,
    proposedCategory:
      proposedCategory ||
      (expense.category.trim() ? expense.category.trim() : null),
    proposedJobId,
    proposedJobTitle,
    proposedCustomerId,
    proposedCustomerName,
    matchReason,
  });
}

/**
 * Browser heuristics → pending categorize proposals (demo + offline).
 * Remote orgs rely on cron / Ask AI; this still fills the desk when hydrated.
 */
export async function syncExpenseCategorizeProposals(opts?: {
  limit?: number;
}): Promise<BackofficeProposal[]> {
  if (getBackofficeStoreMode() === "remote") {
    await ensureExpensesHydrated();
  }
  const expenses = listActiveExpenses().filter((e) => e.status === "saved");
  const { jobs } = getScheduleSnapshot();
  const jobCandidates = jobs
    .filter((j) => j.kind === "job")
    .map((j) => jobToCandidate(j, customerNameFor(j.customerId)));

  const out: BackofficeProposal[] = [];
  const limit = opts?.limit ?? 8;
  for (const expense of expenses) {
    if (out.length >= limit) break;
    const built = buildCategorizeFromExpense(expense, jobCandidates);
    if (!built) continue;
    const result = await ensurePendingProposal({
      skill: "expense",
      type: "expense.categorize_propose",
      fingerprint: built.fingerprint,
      payload: built.payload,
      reason: built.reasonHint,
      confidence: built.confidence,
      entityType: "expense",
      entityId: expense.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed expense categorize: ${built.payload.vendor}`,
      });
    }
    out.push(proposal);
  }
  return out;
}

/**
 * Browser heuristics → pending job-cost gap flags (Exception only).
 */
export async function syncExpenseJobCostGapProposals(opts?: {
  limit?: number;
}): Promise<BackofficeProposal[]> {
  if (getBackofficeStoreMode() === "remote") {
    await ensureExpensesHydrated();
    await ensureTimesheetsHydrated();
  }
  const { jobs } = getScheduleSnapshot();
  const invoices = getInvoicesSnapshot().invoices;
  const limit = opts?.limit ?? 8;
  const out: BackofficeProposal[] = [];

  for (const job of jobs) {
    if (out.length >= limit) break;
    if (job.kind !== "job" || job.status === "cancelled") continue;
    const costing = computeJobCosting(job.id);
    if (costing.expensesCostCents <= 0) continue;

    const invoice = invoices.find(
      (inv) => inv.jobId === job.id && inv.status !== "void",
    );
    let billableCents = 0;
    let billableSource: "invoice" | "job_price" | "quote" = "job_price";
    if (invoice) {
      billableCents = invoiceSubtotalCents(invoice);
      billableSource = "invoice";
    } else if (job.priceCents && job.priceCents > 0) {
      billableCents = job.priceCents;
      billableSource = "job_price";
    } else {
      continue;
    }

    const built = buildJobCostGapCandidate({
      jobId: job.id,
      jobTitle: job.title,
      customerId: job.customerId,
      customerName: customerNameFor(job.customerId) || "Customer",
      billableCents,
      billableSource,
      expensesCostCents: costing.expensesCostCents,
      laborCostCents: costing.laborCostCents,
      partsCostCents: costing.partsCostCents,
      invoiceId: invoice?.id ?? null,
      invoiceNumber: invoice?.number ?? null,
    });
    if (!built) continue;

    const result = await ensurePendingProposal({
      skill: "expense",
      type: "expense.job_cost_gap_flag",
      fingerprint: built.fingerprint,
      payload: built.payload,
      reason: built.reasonHint,
      confidence: built.confidence,
      entityType: "job",
      entityId: job.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Flagged job-cost gap: ${built.payload.jobTitle}`,
      });
    }
    out.push(proposal);
  }
  return out;
}

/**
 * Confirm → patch expense jobId + category. Never voids or QBO-pushes.
 */
export async function confirmExpenseCategorizeProposal(
  proposalId: string,
  opts?: {
    decidedBy?: string;
    proposedCategory?: string;
    proposedJobId?: string | null;
  },
): Promise<ExpenseConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "expense.categorize_propose") {
    return { ok: false, reason: "Not an expense categorize proposal" };
  }

  const payload = asCategorizePayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid categorize payload" };

  const category =
    typeof opts?.proposedCategory === "string" && opts.proposedCategory.trim()
      ? opts.proposedCategory.trim()
      : payload.proposedCategory.trim();
  const jobId =
    opts && "proposedJobId" in opts
      ? opts.proposedJobId?.trim() || null
      : payload.proposedJobId;

  if (!category && !jobId) {
    return { ok: false, reason: "Set a category or job before Confirm" };
  }

  await ensureExpensesHydrated();
  const expense = getExpensesSnapshot().expenses.find(
    (e) => e.id === payload.expenseId,
  );
  if (!expense) return { ok: false, reason: "Expense not found" };
  if (expense.status === "void") {
    return { ok: false, reason: "Expense is void — dismiss this instead" };
  }

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) return { ok: false, reason: "Already decided by someone else" };

  const patch: Parameters<typeof updateExpense>[1] = {};
  if (category) patch.category = category;
  const jobAlreadySet =
    Boolean(expense.jobId) ||
    expense.isShopCost ||
    expense.jobId !== payload.currentJobId;
  const jobApplied = Boolean(!jobAlreadySet && jobId);
  if (jobApplied) patch.jobId = jobId;

  let saved: Awaited<ReturnType<typeof updateExpense>> = null;
  try {
    saved = await updateExpense(expense.id, patch);
  } catch {
    saved = null;
  }
  if (!saved) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: "Could not update expense" };
  }

  const withEntity =
    (await patchBackofficeProposal(proposalId, {
      entityType: "expense",
      entityId: saved.id,
      payload: {
        ...claimed.payload,
        proposedCategory: category || payload.proposedCategory,
        proposedJobId: saved.jobId,
        proposedJobTitle: jobApplied
          ? payload.proposedJobTitle
          : saved.jobId
            ? payload.currentJobTitle
            : null,
      },
    })) ?? {
      ...claimed,
      entityType: "expense",
      entityId: saved.id,
    };

  const bits: string[] = [];
  if (category) bits.push(`category ${category}`);
  if (jobApplied) {
    bits.push(
      `job ${payload.proposedJobTitle || jobId}`,
    );
  }
  const summary = `Confirmed: ${saved.vendor || "expense"} → ${bits.join(" + ")}`;
  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: withEntity,
    summary,
  });

  return {
    ok: true,
    proposal: withEntity,
    message: `${saved.vendor || "Expense"} updated — ${bits.join(", ")}.`,
  };
}
