"use client";

import {
  getBackofficeProposalById,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  BackofficeProposalType,
} from "@/lib/backoffice/types";
import {
  normalizeFollowUpAutomations,
  renderFollowUpTemplate,
  stageRuleForDays,
} from "@/lib/automations";
import { getCustomersSnapshot, type Customer } from "@/lib/customers";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import {
  appendInvoiceActivity,
  createOrOpenInvoiceForJob,
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  invoiceBalanceCents,
  invoiceTotalCents,
  isoDateDiffDays,
  todayIsoDate,
  upsertInvoice,
  type Invoice,
} from "@/lib/invoices";
import { emitNotify, type EmitNotifyResult } from "@/lib/notify/bus";
import {
  renderInvoiceFollowup,
  renderQuoteFollowup,
  renderTimesheetNudge,
} from "@/lib/notify/templates";
import {
  appendActivity,
  formatQuoteNumber,
  getQuotesSnapshot,
  quoteHasTiers,
  quoteTotalCents,
  upsertQuote,
  type Quote,
} from "@/lib/quotes";
import { getSettingsSnapshot } from "@/lib/settings";
import { getTeamSnapshot } from "@/lib/team";
import {
  ensureTimesheetsHydrated,
  getTimesheetsSnapshot,
} from "@/lib/timesheets";

/** Greeting name for Automations templates — never company name. */
function customerFirstNameForTemplate(customer: Customer | null): string {
  const first = customer?.firstName?.trim();
  return first || "there";
}

function payloadStage(payload: Record<string, unknown>): number | null {
  return typeof payload.stage === "number" && Number.isFinite(payload.stage)
    ? Math.round(payload.stage)
    : null;
}

/**
 * Fill Settings → Automations templates at Confirm from live invoice/quote.
 * AI / office subjectDraft+messageDraft still win when both are set.
 */
function automationCopyFromSettings(opts: {
  kind: "invoice" | "quote";
  stage: number | null;
  vars: Record<string, string | number | null | undefined>;
}): { subject: string; body: string } | null {
  if (opts.stage == null) return null;
  const settings = getSettingsSnapshot();
  const rules = normalizeFollowUpAutomations(
    opts.kind === "invoice"
      ? settings.invoiceFollowupAutomations
      : settings.quoteFollowupAutomations,
    opts.kind,
  );
  const rule = stageRuleForDays(rules, opts.stage);
  if (!rule) return null;
  const subject = renderFollowUpTemplate(rule.subjectTemplate, opts.vars).trim();
  const body = renderFollowUpTemplate(rule.bodyTemplate, opts.vars).trim();
  if (!subject || !body) return null;
  return { subject, body };
}

function invoiceAutomationVars(
  invoice: Invoice,
  customer: Customer | null,
  daysPastDue: number,
): Record<string, string | number | null | undefined> {
  return {
    customerFirstName: customerFirstNameForTemplate(customer),
    businessName: getSettingsSnapshot().businessName?.trim() || "Jobsflow",
    invoiceNumber: formatInvoiceNumber(invoice.number),
    amount: formatMoney(invoiceBalanceCents(invoice)),
    // US customer-facing date (not raw YYYY-MM-DD).
    dueDate: formatInvoiceDate(invoice.dueDate),
    daysOverdue: daysPastDue,
  };
}

function quoteAutomationVars(
  quote: Quote,
  customer: Customer | null,
  sentOn: string | undefined,
  daysSinceSent: number,
): Record<string, string | number | null | undefined> {
  return {
    customerFirstName: customerFirstNameForTemplate(customer),
    businessName: getSettingsSnapshot().businessName?.trim() || "Jobsflow",
    quoteNumber: formatQuoteNumber(quote.number),
    title: quote.title.trim() || "your project",
    amount: formatMoney(quoteTotalCents(quote, "required")),
    sentOn: sentOn ?? "",
    daysSinceSent,
  };
}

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
      // Awaited create_invoice RPC: a failure means nothing was saved, and a
      // job someone else already invoiced comes back with created=false.
      const result = await createOrOpenInvoiceForJob(jobId);
      if (!result.ok) {
        return { ok: false, reason: result.reason ?? "Could not draft invoice" };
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
    case "messaging_not_approved":
    case "Customer messages are turned off until your account is approved — contact support.":
      return "Customer messages are turned off until your account is approved — contact support.";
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
      if (invoice.remindersPausedAt) {
        return {
          ok: false,
          reason:
            "Reminders are paused on this invoice — resume from the invoice page or dismiss",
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
      const timeZone = getSettingsSnapshot().timezone || "America/Los_Angeles";
      const daysPastDue = Math.max(
        1,
        isoDateDiffDays(invoice.dueDate, todayIsoDate(timeZone)),
      );
      const draftSubject =
        typeof proposal.payload.subjectDraft === "string"
          ? proposal.payload.subjectDraft.trim()
          : "";
      const draftBody =
        typeof proposal.payload.messageDraft === "string"
          ? proposal.payload.messageDraft.trim()
          : "";
      const useDraft = Boolean(draftSubject && draftBody);
      const automation = useDraft
        ? null
        : automationCopyFromSettings({
            kind: "invoice",
            stage: payloadStage(proposal.payload),
            vars: invoiceAutomationVars(invoice, customer, daysPastDue),
          });
      const subject = useDraft
        ? draftSubject
        : automation?.subject || rendered.subject;
      const body = useDraft ? draftBody : automation?.body || rendered.body;
      const useCustom = useDraft || Boolean(automation);
      const fields = {
        customerFirstName: customerFirstNameForTemplate(customer),
        businessName: getSettingsSnapshot().businessName?.trim() || undefined,
        invoiceNumber: formatInvoiceNumber(invoice.number),
        totalCents: invoiceTotalCents(invoice),
        balanceCents: invoiceBalanceCents(invoice),
        dueDate: formatInvoiceDate(invoice.dueDate),
        daysPastDue,
        ...(useCustom ? { customSubject: subject, customBody: body } : {}),
      };
      const result = await emitNotify({
        kind: "invoice_followup",
        channel: "email",
        to,
        subject,
        body,
        fields,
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

/**
 * invoice.reply_triage → office confirms the proposed next step.
 * pause_reminders sets reminders_paused_at (D9: never automatic).
 * Other actions acknowledge only — never auto-reply / never auto-email.
 */
export function confirmInvoiceReplyTriageProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "invoice.reply_triage",
    opts?.decidedBy,
    async (proposal) => {
      const invoiceId = str(proposal.payload.invoiceId);
      const invoice = invoiceId
        ? getInvoicesSnapshot().invoices.find((i) => i.id === invoiceId)
        : null;
      if (!invoice) return { ok: false, reason: "Invoice not found" };

      const classification = str(proposal.payload.classification) || "other";
      const proposedAction = str(proposal.payload.proposedAction) || "acknowledge";
      const number = formatInvoiceNumber(invoice.number);
      const decidedBy = opts?.decidedBy ?? "Office";

      // Fire-and-forget outcome log (server uses service role).
      void fetch("/api/ai/invoice-reply-triage/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: proposal.id,
          outcome: "accepted",
          organizationId: proposal.orgId,
          aiRunId: proposal.aiRunId ?? null,
          classification,
          proposedAction,
          decidedBy,
        }),
      }).catch(() => undefined);

      if (proposedAction === "pause_reminders") {
        const reasonParts = [
          `Reply triage (${classification})`,
          typeof proposal.payload.summary === "string"
            ? proposal.payload.summary.trim()
            : "",
        ].filter(Boolean);
        const paused = appendInvoiceActivity(
          {
            ...invoice,
            remindersPausedAt: new Date().toISOString(),
            remindersPausedReason: reasonParts.join(" — ").slice(0, 500),
            updatedAt: new Date().toISOString(),
          },
          `Reminders paused — customer reply (${classification})`,
        );
        upsertInvoice(paused);
        return {
          ok: true,
          entityType: "invoice",
          entityId: invoice.id,
          summary: `Paused reminders on ${number}`,
          message: `Reminders paused on ${number}. Chase sweeps will skip it until you resume.`,
        };
      }

      if (proposedAction === "resume_reminders") {
        const resumed = appendInvoiceActivity(
          {
            ...invoice,
            remindersPausedAt: null,
            remindersPausedReason: null,
            updatedAt: new Date().toISOString(),
          },
          "Reminders resumed",
        );
        upsertInvoice(resumed);
        return {
          ok: true,
          entityType: "invoice",
          entityId: invoice.id,
          summary: `Resumed reminders on ${number}`,
          message: `Reminders resumed on ${number}.`,
        };
      }

      // acknowledge / send_copy / flag_call / check_payment — no money write, no email.
      const noted = appendInvoiceActivity(
        {
          ...invoice,
          updatedAt: new Date().toISOString(),
        },
        `Reply triage confirmed (${classification}) — ${proposedAction}`,
      );
      upsertInvoice(noted);
      return {
        ok: true,
        entityType: "invoice",
        entityId: invoice.id,
        summary: `Noted reply on ${number}`,
        message:
          proposedAction === "send_copy"
            ? `Noted — send ${number} copy yourself (nothing emailed).`
            : proposedAction === "flag_call"
              ? `Noted — call the customer about ${number} (reminders unchanged).`
              : `Noted reply on ${number} (no auto-reply; reminders unchanged).`,
      };
    },
  );
}

/**
 * quote.reply_received → office acknowledges the customer reply.
 * Never auto-replies; only notes activity on the quote.
 */
export function confirmQuoteReplyReceivedProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "quote.reply_received",
    opts?.decidedBy,
    async (proposal) => {
      const quoteId = str(proposal.payload.quoteId);
      const quote = quoteId
        ? getQuotesSnapshot().quotes.find((q) => q.id === quoteId)
        : null;
      if (!quote) return { ok: false, reason: "Quote not found" };
      const number = formatQuoteNumber(quote.number);
      const from =
        typeof proposal.payload.fromEmail === "string"
          ? proposal.payload.fromEmail.trim()
          : "";
      const noted = appendActivity(
        {
          ...quote,
          updatedAt: new Date().toISOString(),
        },
        from
          ? `Customer reply noted (${from})`
          : "Customer reply noted",
      );
      upsertQuote(noted);
      return {
        ok: true,
        entityType: "quote",
        entityId: quote.id,
        summary: `Noted reply on ${number}`,
        message: `Noted reply on ${number} (nothing emailed).`,
      };
    },
  );
}

/**
 * inbound.unroutable → office acknowledges an unmatched / unknown reply.
 * No auto-routing; Confirm only clears the Exception card.
 */
export function confirmInboundUnroutableProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<ConfirmResult> {
  return claimAndWrite(
    proposalId,
    "inbound.unroutable",
    opts?.decidedBy,
    async (proposal) => {
      const from =
        typeof proposal.payload.fromEmail === "string"
          ? proposal.payload.fromEmail.trim()
          : "unknown sender";
      const customerId = str(proposal.payload.customerId);
      return {
        ok: true,
        entityType: customerId ? "customer" : "inbound_message",
        entityId:
          customerId ||
          str(proposal.payload.inboundMessageId) ||
          proposal.id,
        summary: `Cleared unroutable reply from ${from}`,
        message: `Cleared unroutable reply from ${from}. Place it on the right record yourself if needed.`,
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
      const timeZone = getSettingsSnapshot().timezone || "America/Los_Angeles";
      const sentOn = quote.sentAt
        ? (() => {
            try {
              return new Intl.DateTimeFormat("en-CA", { timeZone }).format(
                new Date(quote.sentAt),
              );
            } catch {
              return quote.sentAt.slice(0, 10);
            }
          })()
        : undefined;
      const today = todayIsoDate(timeZone);
      const validUntilLapsed =
        quote.validUntil && quote.validUntil < today
          ? quote.validUntil
          : undefined;
      const draftSubject =
        typeof proposal.payload.subjectDraft === "string"
          ? proposal.payload.subjectDraft.trim()
          : "";
      const draftBody =
        typeof proposal.payload.messageDraft === "string"
          ? proposal.payload.messageDraft.trim()
          : "";
      const useDraft = Boolean(draftSubject && draftBody);
      const daysSinceSent =
        typeof proposal.payload.daysSinceSent === "number" &&
        Number.isFinite(proposal.payload.daysSinceSent)
          ? Math.max(0, Math.round(proposal.payload.daysSinceSent))
          : sentOn
            ? Math.max(0, isoDateDiffDays(sentOn, today))
            : 0;
      const automation = useDraft
        ? null
        : automationCopyFromSettings({
            kind: "quote",
            stage: payloadStage(proposal.payload),
            vars: quoteAutomationVars(quote, customer, sentOn, daysSinceSent),
          });
      const subject = useDraft
        ? draftSubject
        : automation?.subject || rendered.subject;
      const body = useDraft ? draftBody : automation?.body || rendered.body;
      const useCustom = useDraft || Boolean(automation);
      const fields = {
        customerFirstName: customerFirstNameForTemplate(customer),
        businessName: getSettingsSnapshot().businessName?.trim() || undefined,
        quoteNumber: formatQuoteNumber(quote.number),
        title: quote.title.trim() || "your project",
        totalCents: quoteTotalCents(quote, "required"),
        totalIsFrom: quoteHasTiers(quote),
        sentOn,
        validUntilLapsed,
        ...(useCustom ? { customSubject: subject, customBody: body } : {}),
      };
      const result = await emitNotify({
        kind: "quote_followup",
        channel: "email",
        to,
        subject,
        body,
        fields,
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
      const fields = {
        memberName: member.fullName,
        businessName: getSettingsSnapshot().businessName?.trim() || undefined,
        periodStart,
        periodEnd,
        entryCount: drafts.length,
        hours,
      };
      const result = await emitNotify({
        kind: "timesheet_nudge",
        channel: "email",
        to,
        subject: rendered.subject,
        body: rendered.body,
        fields,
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
