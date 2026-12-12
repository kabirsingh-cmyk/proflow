"use client";

import {
  getBackofficeProposalById,
  getBackofficeStoreMode,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  BackofficeProposalType,
} from "@/lib/backoffice/types";
import { getCustomersSnapshot } from "@/lib/customers";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  createOrOpenInvoiceForJob,
  effectiveStatus,
  formatInvoiceNumber,
  getInvoicesSnapshot,
  removeInvoice,
} from "@/lib/invoices";
import { getJob, upsertJob } from "@/lib/schedule";
import { createClient } from "@/lib/supabase/client";
import { getWorkspaceState } from "@/lib/workspace/store";
import { emitNotify, type EmitNotifyResult } from "@/lib/notify/bus";
import {
  renderInvoiceFollowup,
  renderQuoteFollowup,
  renderTimesheetNudge,
} from "@/lib/notify/templates";
import { formatQuoteNumber, getQuotesSnapshot } from "@/lib/quotes";
import { getTeamSnapshot } from "@/lib/team";
import {
  ensureTimesheetsHydrated,
  getTimesheetsSnapshot,
} from "@/lib/timesheets";

export type ConfirmResult =
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string };

type WriteResult =
  | {
      ok: true;
      entityType: string;
      entityId: string;
      summary: string;
      message: string;
    }
  | { ok: false; reason: string };

/**
 * Claim → write → rollback, same contract as confirmPartsTransferProposal:
 * claim pending → confirmed first so two office users can't both act, run
 * the domain write, and put the proposal back to pending if the write fails.
 */
async function claimAndWrite(
  proposalId: string,
  type: BackofficeProposalType,
  decidedBy: string | undefined,
  write: (proposal: BackofficeProposal) => Promise<WriteResult> | WriteResult,
): Promise<ConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== type) {
    return { ok: false, reason: `Not a ${type} proposal` };
  }

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: decidedBy ?? "Office",
  });
  if (!claimed) return { ok: false, reason: "Already decided by someone else" };

  let result: WriteResult;
  try {
    result = await write(claimed);
  } catch (error) {
    result = {
      ok: false,
      reason: error instanceof Error ? error.message : "Confirm failed",
    };
  }
  if (!result.ok) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return { ok: false, reason: result.reason };
  }

  const withEntity =
    (await patchBackofficeProposal(proposalId, {
      entityType: result.entityType,
      entityId: result.entityId,
    })) ?? {
      ...claimed,
      entityType: result.entityType,
      entityId: result.entityId,
    };
  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.confirmed",
    proposal: withEntity,
    summary: result.summary,
  });
  return { ok: true, proposal: withEntity, message: result.message };
}

/**
 * Remote mode: poll for the invoice row (workspace upserts are queued, not
 * awaited). Local/demo mode has nothing to check.
 */
async function invoicePersisted(invoiceId: string): Promise<boolean> {
  if (getBackofficeStoreMode() !== "remote") return true;
  const orgId = getWorkspaceState().orgId;
  if (!orgId) return true;
  const sb = createClient();
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const { data } = await sb
      .from("invoices")
      .select("id")
      .eq("id", invoiceId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (data) return true;
  }
  return false;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * invoice.ready_propose → draft invoice from the job via the app's normal
 * job→invoice path (links job.invoice_id). No customer contact: the office
 * still reviews and sends the draft.
 */
export function confirmInvoiceReadyProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "invoice.ready_propose",
    opts?.decidedBy,
    async (proposal) => {
      const jobId = str(proposal.payload.jobId);
      if (!jobId) return { ok: false, reason: "Proposal has no job" };
      const result = createOrOpenInvoiceForJob(jobId);
      if (!result.ok) {
        return { ok: false, reason: result.reason ?? "Could not draft invoice" };
      }
      if (result.created && !(await invoicePersisted(result.invoice.id))) {
        // Workspace writes are fire-and-forget; undo the local draft + job
        // link so the job doesn't point at an invoice that never saved.
        const job = getJob(jobId);
        if (job?.invoiceId === result.invoice.id) {
          upsertJob({ ...job, invoiceId: null }, { skipFlow: true });
        }
        removeInvoice(result.invoice.id);
        return {
          ok: false,
          reason: `Draft invoice didn't save${getWorkspaceState().error ? `: ${getWorkspaceState().error}` : ""}`,
        };
      }
      const number = formatInvoiceNumber(result.invoice.number);
      const customer = str(proposal.payload.customerName) ?? "customer";
      return {
        ok: true,
        entityType: "invoice",
        entityId: result.invoice.id,
        summary: result.created
          ? `Confirmed: drafted invoice ${number} for ${customer}`
          : `Confirmed: job already had invoice ${number} (${customer})`,
        message: result.created
          ? `Draft invoice ${number} created — review and send it from Invoices.`
          : `Job already had invoice ${number} — linked it, nothing new created.`,
      };
    },
  );
}

function sendFailureReason(result: EmitNotifyResult): string {
  switch (result.reason) {
    case "proflow_messages_off":
      return "Customer messages are off — turn them on in Business settings to send";
    case "missing_from_email":
      return "Resend key is set but RESEND_FROM_EMAIL is missing";
    case "missing_recipient":
      return "No email address on file";
    default:
      return `Email not sent (${result.reason || "provider error"})`;
  }
}

function sentVia(result: EmitNotifyResult): string {
  return result.provider === "resend"
    ? "emailed"
    : "logged via demo mock (no Resend key) — not actually emailed";
}

/**
 * invoice.followup_propose → email a past-due reminder to the customer.
 * Email only (SMS is mock-only); the proposal claim is the dedupe, so the
 * notify bus is called with force.
 */
export function confirmInvoiceFollowupProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "invoice.followup_propose",
    opts?.decidedBy,
    async (proposal) => {
      const invoiceId = str(proposal.payload.invoiceId);
      const invoice = invoiceId
        ? getInvoicesSnapshot().invoices.find((i) => i.id === invoiceId)
        : null;
      if (!invoice) return { ok: false, reason: "Invoice not found" };
      if (invoice.id.startsWith("qb-inv-")) {
        return {
          ok: false,
          reason:
            "Imported from QuickBooks — check it's still unpaid there; dismiss this instead",
        };
      }
      const status = effectiveStatus(invoice);
      if (status !== "overdue") {
        return {
          ok: false,
          reason: `Invoice is ${status}, not overdue — dismiss this instead`,
        };
      }
      const customer =
        getCustomersSnapshot().customers.find(
          (c) => c.id === invoice.customerId,
        ) ?? null;
      const to = customer?.email.trim() ?? "";
      if (!to) return { ok: false, reason: "Customer has no email address" };

      const rendered = renderInvoiceFollowup(invoice, customer);
      const result = await emitNotify({
        kind: "invoice_followup",
        channel: "email",
        to,
        subject: rendered.subject,
        body: rendered.body,
        entityId: invoice.id,
        customerId: invoice.customerId,
        dedupeKey: proposal.fingerprint,
        meta: { proposalId: proposal.id, number: invoice.number },
        force: true,
      });
      if (!result.ok) return { ok: false, reason: sendFailureReason(result) };

      const number = formatInvoiceNumber(invoice.number);
      return {
        ok: true,
        entityType: "invoice",
        entityId: invoice.id,
        summary: `Confirmed: payment reminder for ${number} sent to ${to}`,
        message: `Reminder for ${number} ${sentVia(result)} to ${to}.`,
      };
    },
  );
}

/** quote.followup_propose → email a follow-up on a sent quote with no reply. */
export function confirmQuoteFollowupProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "quote.followup_propose",
    opts?.decidedBy,
    async (proposal) => {
      const quoteId = str(proposal.payload.quoteId);
      const quote = quoteId
        ? getQuotesSnapshot().quotes.find((q) => q.id === quoteId)
        : null;
      if (!quote) return { ok: false, reason: "Quote not found" };
      if (quote.status !== "sent") {
        return {
          ok: false,
          reason: `Quote is ${quote.status} — dismiss this instead`,
        };
      }
      const customer =
        getCustomersSnapshot().customers.find(
          (c) => c.id === quote.customerId,
        ) ?? null;
      const to = customer?.email.trim() ?? "";
      if (!to) return { ok: false, reason: "Customer has no email address" };

      const rendered = renderQuoteFollowup(quote, customer);
      const result = await emitNotify({
        kind: "quote_followup",
        channel: "email",
        to,
        subject: rendered.subject,
        body: rendered.body,
        entityId: quote.id,
        customerId: quote.customerId,
        dedupeKey: proposal.fingerprint,
        meta: { proposalId: proposal.id, number: quote.number },
        force: true,
      });
      if (!result.ok) return { ok: false, reason: sendFailureReason(result) };

      const number = formatQuoteNumber(quote.number);
      return {
        ok: true,
        entityType: "quote",
        entityId: quote.id,
        summary: `Confirmed: quote follow-up for ${number} sent to ${to}`,
        message: `Follow-up for quote ${number} ${sentVia(result)} to ${to}.`,
      };
    },
  );
}

/**
 * timesheet.submit_propose → email the tech a nudge to submit. Never submits
 * on the tech's behalf.
 */
export function confirmTimesheetNudgeProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "timesheet.submit_propose",
    opts?.decidedBy,
    async (proposal) => {
      const p = proposal.payload;
      const memberId = str(p.memberId);
      const periodStart = str(p.periodStart);
      const periodEnd = str(p.periodEnd);
      if (!memberId || !periodStart || !periodEnd) {
        return { ok: false, reason: "Unassigned entries — no tech to nudge" };
      }
      const member = getTeamSnapshot().members.find((m) => m.id === memberId);
      if (!member) return { ok: false, reason: "Team member not found" };
      const to = member.email.trim();
      if (!to) return { ok: false, reason: `${member.fullName} has no email` };

      // Recount from the live store: the payload is a snapshot from the sweep.
      await ensureTimesheetsHydrated();
      const drafts = getTimesheetsSnapshot().entries.filter(
        (e) =>
          e.memberId === memberId &&
          e.status === "draft" &&
          e.workDate >= periodStart &&
          e.workDate <= periodEnd,
      );
      if (!drafts.length) {
        return {
          ok: false,
          reason: "No draft entries left for that week — dismiss this instead",
        };
      }
      const hours =
        Math.round(drafts.reduce((sum, e) => sum + (e.hours || 0), 0) * 100) /
        100;

      const rendered = renderTimesheetNudge({
        memberName: member.fullName,
        periodStart,
        periodEnd,
        entryCount: drafts.length,
        hours,
      });
      const result = await emitNotify({
        kind: "timesheet_nudge",
        channel: "email",
        to,
        subject: rendered.subject,
        body: rendered.body,
        entityId: member.id,
        customerId: null,
        dedupeKey: proposal.fingerprint,
        meta: { proposalId: proposal.id, periodStart },
        force: true,
      });
      if (!result.ok) return { ok: false, reason: sendFailureReason(result) };

      return {
        ok: true,
        entityType: "team_member",
        entityId: member.id,
        summary: `Confirmed: timesheet nudge sent to ${member.fullName} (week of ${periodStart})`,
        message: `Nudge ${sentVia(result)} to ${member.fullName} — they still submit it themselves.`,
      };
    },
  );
}
