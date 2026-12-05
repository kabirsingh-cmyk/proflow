import { displayName, type Customer } from "@/lib/customers";
import {
  formatInvoiceNumber,
  invoiceTotalCents,
  type Invoice,
} from "@/lib/invoices";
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

export function renderInvoiceDue(
  invoice: Invoice,
  customer: Customer | null,
  channel: NotifyChannel,
): RenderedTemplate {
  const who = businessName();
  const number = formatInvoiceNumber(invoice.number);
  const total = formatMoney(invoiceTotalCents(invoice));
  const subject = `Invoice ${number} is due ${invoice.dueDate}`;
  if (channel === "sms") {
    return {
      subject,
      body: `Hi ${customerFirst(customer)} — invoice ${number} from ${who} for ${total} is due ${invoice.dueDate}. Reply STOP to opt out.`,
    };
  }
  return {
    subject,
    body: [
      `Hi ${customerFirst(customer)},`,
      "",
      `Friendly reminder: invoice ${number} for ${total} is due on ${invoice.dueDate}.`,
      "",
      `— ${who}`,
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
