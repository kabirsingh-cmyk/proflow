import { displayName, type Customer } from "@/lib/customers";
import {
  formatInvoiceDate,
  formatInvoiceNumber,
  invoiceBalanceCents,
  invoiceTotalCents,
  isPartiallyPaid,
  isoDateDiffDays,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";
import {
  formatQuoteNumber,
  quoteHasTiers,
  quoteOptionalServices,
  quoteTotalCents,
  type Quote,
} from "@/lib/quotes";
import { getSettingsSnapshot } from "@/lib/settings";
import type { Job } from "@/lib/schedule";

import type { NotifyChannel, NotifyEventKind } from "@/lib/notify/types";

export type RenderedTemplate = {
  subject: string;
  body: string;
};

function businessName(): string {
  return getSettingsSnapshot().businessName || "Your service team";
}

function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function customerFirst(customer: Customer | null): string {
  if (!customer) return "there";
  const first = customer.firstName.trim();
  if (first) return first;
  return displayName(customer) || "there";
}

function formatVisitWhen(job: Job): string {
  const time = job.startTime?.trim();
  if (time) return `${job.date} at ${time}`;
  return job.date;
}

export function renderVisitReminder(
  job: Job,
  customer: Customer | null,
  channel: NotifyChannel,
): RenderedTemplate {
  const who = businessName();
  const when = formatVisitWhen(job);
  const service = job.service || job.title || "your visit";
  const subject = `Reminder: ${service} on ${job.date}`;
  if (channel === "sms") {
    return {
      subject,
      body: `Hi ${customerFirst(customer)} — reminder from ${who}: ${service} is scheduled for ${when}. Reply STOP to opt out.`,
    };
  }
  return {
    subject,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `This is a reminder that ${who} has ${service} scheduled for ${when}.`,
      job.address ? `Location: ${job.address}` : null,
      "",
      "If you need to reschedule, reply to this email or call us.",
      "",
      `— ${who}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function renderEnRoute(
  job: Job,
  customer: Customer | null,
  channel: NotifyChannel,
  etaMinutes: number | null,
): RenderedTemplate {
  const who = businessName();
  const service = job.service || job.title || "your visit";
  const eta =
    typeof etaMinutes === "number" && Number.isFinite(etaMinutes)
      ? ` ETA ~${Math.max(1, Math.round(etaMinutes))} min.`
      : "";
  const subject = `${who} is on the way`;
  if (channel === "sms") {
    return {
      subject,
      body: `Hi ${customerFirst(customer)} — ${who} is en route for ${service}.${eta} Reply STOP to opt out.`,
    };
  }
  return {
    subject,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `${who} is on the way for ${service}.${eta}`,
      job.address ? `We're headed to: ${job.address}` : null,
      "",
      `— ${who}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

/** Invoice amount for customer messages; part-paid invoices say what's still owed. */
function invoiceAmountText(invoice: Invoice): string {
  const total = formatMoney(invoiceTotalCents(invoice));
  return isPartiallyPaid(invoice)
    ? `${total} (${formatMoney(invoiceBalanceCents(invoice))} still owed)`
    : total;
}

export function renderInvoiceDue(
  invoice: Invoice,
  customer: Customer | null,
  channel: NotifyChannel,
): RenderedTemplate {
  const who = businessName();
  const number = formatInvoiceNumber(invoice.number);
  const total = invoiceAmountText(invoice);
  const due = formatInvoiceDate(invoice.dueDate);
  const subject = `Invoice ${number} is due ${due}`;
  if (channel === "sms") {
    return {
      subject,
      body: `Hi ${customerFirst(customer)} — invoice ${number} from ${who} for ${total} is due ${due}. Reply STOP to opt out.`,
    };
  }
  return {
    subject,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `Friendly reminder: invoice ${number} for ${total} is due on ${due}.`,
      "",
      `— ${who}`,
    ].join("\n"),
  };
}

function settingsTimeZone(): string {
  return getSettingsSnapshot().timezone || "America/Los_Angeles";
}

function isoDateIn(instant: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(
      new Date(instant),
    );
  } catch {
    return instant.slice(0, 10);
  }
}

function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

/** Office send of an invoice — includes portal link when available. */
export function renderInvoiceSent(
  invoice: Invoice,
  customer: Customer | null,
  opts?: { portalUrl?: string | null; payUrl?: string | null; businessName?: string | null },
): RenderedTemplate {
  // The server passes the shop name from the database; the browser falls
  // back to its loaded settings.
  const who = opts?.businessName?.trim() || businessName();
  const number = formatInvoiceNumber(invoice.number);
  const total = invoiceAmountText(invoice);
  const due = formatInvoiceDate(invoice.dueDate);
  const portalUrl = opts?.portalUrl?.trim();
  // QuickBooks' own pay page (card/ACH as the shop set it up in QuickBooks).
  const payUrl = opts?.payUrl?.trim();
  return {
    subject: `Invoice ${number} from ${who}`,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `Here's your invoice ${number} from ${who} for ${total}, due ${due}.`,
      invoice.memo.trim() ? "" : null,
      invoice.memo.trim() ? invoice.memo.trim() : null,
      payUrl ? "" : null,
      payUrl ? "Pay online:" : null,
      payUrl ? payUrl : null,
      "",
      portalUrl
        ? payUrl
          ? "Or view it in your customer portal:"
          : "View and pay in your customer portal:"
        : "Reply to this email or call us if you have questions.",
      portalUrl ? portalUrl : null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

/** Backoffice-confirmed reminder for an invoice already past due (email). */
export function renderInvoiceFollowup(
  invoice: Invoice,
  customer: Customer | null,
): RenderedTemplate {
  const who = businessName();
  const number = formatInvoiceNumber(invoice.number);
  const total = invoiceAmountText(invoice);
  const due = formatInvoiceDate(invoice.dueDate);
  const days = Math.max(
    1,
    isoDateDiffDays(invoice.dueDate, todayIsoDate(settingsTimeZone())),
  );
  return {
    subject: `Reminder: invoice ${number} is past due`,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `This is a reminder that invoice ${number} from ${who} for ${total} was due on ${due} and is now ${days} day${days === 1 ? "" : "s"} past due.`,
      "",
      "If you've already sent payment, thank you — please disregard this note. If you have any questions about the invoice, please give us a call.",
      "",
      `— ${who}`,
    ].join("\n"),
  };
}

/** Office send of a quote — includes portal link when available. */
export function renderQuoteSent(
  quote: Quote,
  customer: Customer | null,
  opts?: { portalUrl?: string | null },
): RenderedTemplate {
  const who = businessName();
  const number = formatQuoteNumber(quote.number);
  const title = quote.title.trim() || "your project";
  // Base price: optional lines are the customer's pick in the portal.
  const total = `${quoteHasTiers(quote) ? "from " : ""}${formatMoney(quoteTotalCents(quote, "required"))}`;
  const hasOptionals = quoteOptionalServices(quote).length > 0;
  const deposit =
    quote.depositCents > 0
      ? ` A deposit of ${formatMoney(quote.depositCents)} is requested to hold the schedule.`
      : "";
  const portalUrl = opts?.portalUrl?.trim();
  return {
    subject: `Your quote ${number} from ${who}`,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `Here's your quote from ${who} for ${title} — ${total}.${deposit}`,
      hasOptionals
        ? "Optional add-ons are listed separately; you can choose them when you review."
        : null,
      quote.customerMessage ? "" : null,
      quote.customerMessage ? quote.customerMessage : null,
      quote.validUntil ? "" : null,
      quote.validUntil ? `Valid through ${quote.validUntil}.` : null,
      "",
      portalUrl
        ? "Review and approve in your customer portal:"
        : "Reply to this email or call us when you're ready to move forward.",
      portalUrl ? portalUrl : null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

/** Field close-out — customer-facing service report (email). */
export function renderServiceReport(
  job: Job,
  customer: Customer | null,
  opts?: {
    portalUrl?: string | null;
    reportNotes?: string | null;
    includeBeforePhotos?: boolean;
  },
): RenderedTemplate {
  const who = businessName();
  const service = (job.service || job.title || "your visit").trim();
  const notes = (opts?.reportNotes ?? job.customerReportNotes ?? "").trim();
  const afterCount = (job.afterPhotos || []).length;
  const beforeCount = (job.beforePhotos || []).length;
  const includeBefore = opts?.includeBeforePhotos === true && beforeCount > 0;
  const portalUrl = opts?.portalUrl?.trim();
  const when = job.date?.trim();
  const photoLines: (string | null)[] = [];
  if (afterCount > 0) {
    photoLines.push(
      `After photos (${afterCount}) are ready for you in the customer portal.`,
    );
  }
  if (includeBefore) {
    photoLines.push(`Before photos (${beforeCount}) are included too.`);
  }
  return {
    subject: `Your service report from ${who}`,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      when
        ? `Here's your service report from ${who} for ${service} on ${when}.`
        : `Here's your service report from ${who} for ${service}.`,
      notes ? "" : null,
      notes || null,
      photoLines.length ? "" : null,
      ...photoLines,
      "",
      portalUrl
        ? "View the full report and photos in your customer portal:"
        : "Reply to this email or call us if you have questions.",
      portalUrl || null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

/** Backoffice-confirmed follow-up on a sent quote with no reply (email). */
export function renderQuoteFollowup(
  quote: Quote,
  customer: Customer | null,
): RenderedTemplate {
  const who = businessName();
  const timeZone = settingsTimeZone();
  const number = formatQuoteNumber(quote.number);
  const title = quote.title.trim() || "your project";
  const total = `${quoteHasTiers(quote) ? "from " : ""}${formatMoney(quoteTotalCents(quote, "required"))}`;
  const sentOn = quote.sentAt ? isoDateIn(quote.sentAt, timeZone) : null;
  const lapsed =
    quote.validUntil && quote.validUntil < todayIsoDate(timeZone)
      ? quote.validUntil
      : null;
  return {
    subject: `Following up on your quote ${number} — ${title}`,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `We're following up on the quote we sent${sentOn ? ` on ${sentOn}` : ""} for ${title} (${total}).`,
      "",
      "Do you have any questions, or would you like to go ahead and get the work scheduled? Give us a call and we'll take it from there.",
      lapsed ? "" : null,
      lapsed
        ? `Note: this quote's pricing was valid through ${lapsed} — we're happy to confirm whether it still stands.`
        : null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

/** Internal nudge to a tech with draft entries in a closed pay week (email). */
export function renderTimesheetNudge(args: {
  memberName: string;
  periodStart: string;
  periodEnd: string;
  entryCount: number;
  hours: number;
}): RenderedTemplate {
  const who = businessName();
  const entries = `${args.entryCount} draft timesheet entr${args.entryCount === 1 ? "y" : "ies"}`;
  return {
    subject: `Please submit your timesheet — week of ${args.periodStart}`,
    body: [
      `Hi ${firstNameOf(args.memberName)},`,
      "",
      `You have ${entries} (${args.hours}h) for ${args.periodStart} – ${args.periodEnd} that haven't been submitted yet.`,
      "",
      "Please review and submit them in JobsFlow so the office can approve payroll.",
      "",
      `— ${who} office`,
    ].join("\n"),
  };
}

export function renderTemplate(
  kind: NotifyEventKind,
  args: {
    job?: Job | null;
    invoice?: Invoice | null;
    customer: Customer | null;
    channel: NotifyChannel;
    etaMinutes?: number | null;
  },
): RenderedTemplate {
  if (kind === "visit_reminder") {
    if (!args.job) throw new Error("visit_reminder requires job");
    return renderVisitReminder(args.job, args.customer, args.channel);
  }
  if (kind === "en_route") {
    if (!args.job) throw new Error("en_route requires job");
    return renderEnRoute(
      args.job,
      args.customer,
      args.channel,
      args.etaMinutes ?? null,
    );
  }
  if (!args.invoice) throw new Error("invoice_due requires invoice");
  return renderInvoiceDue(args.invoice, args.customer, args.channel);
}
