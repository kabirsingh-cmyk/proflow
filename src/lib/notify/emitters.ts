import {
  getCustomersSnapshot,
  type Customer,
} from "@/lib/customers";
import {
  getInvoicesSnapshot,
  invoiceBalanceCents,
  invoiceTotalCents,
  formatInvoiceNumber,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";
import {
  getJob,
  getScheduleSnapshot,
  type Job,
} from "@/lib/schedule";
import { getSettingsSnapshot } from "@/lib/settings";
import { renderTemplate } from "@/lib/notify/templates";
import {
  channelForCustomer,
  emitNotify,
  recipientForCustomer,
  todayBucket,
  type EmitNotifyResult,
} from "@/lib/notify/bus";

function customerFirstName(customer: Customer | null): string | undefined {
  if (!customer) return undefined;
  const first = customer.firstName.trim();
  if (first) return first;
  return undefined;
}

function shopBusinessName(): string | undefined {
  return getSettingsSnapshot().businessName?.trim() || undefined;
}

function findCustomer(customerId: string | null): Customer | null {
  if (!customerId) return null;
  return (
    getCustomersSnapshot().customers.find((c) => c.id === customerId) ?? null
  );
}

function findInvoice(invoiceId: string): Invoice | null {
  return (
    getInvoicesSnapshot().invoices.find((item) => item.id === invoiceId) ??
    null
  );
}

function customerForJob(job: Job): Customer | null {
  return findCustomer(job.customerId);
}

function customerForInvoice(invoice: Invoice): Customer | null {
  return findCustomer(invoice.customerId);
}

/** Morning-of / day-of visit reminder for a scheduled job. */
export async function notifyVisitReminder(
  jobId: string,
  opts?: { force?: boolean; dateBucket?: string },
): Promise<EmitNotifyResult | null> {
  const job = getJob(jobId);
  if (!job || job.kind === "stop") return null;
  if (job.status !== "scheduled" && job.status !== "en_route") return null;

  const customer = customerForJob(job);
  const channel = channelForCustomer(customer);
  const to = recipientForCustomer(customer, channel);
  const rendered = renderTemplate("visit_reminder", { job, customer, channel });
  const bucket = opts?.dateBucket ?? todayBucket();
  const fields = {
    customerFirstName: customerFirstName(customer),
    businessName: shopBusinessName(),
    service: job.service || job.title || "your visit",
    date: job.date,
    startTime: job.startTime || undefined,
    address: job.address || undefined,
  };

  return emitNotify({
    kind: "visit_reminder",
    channel,
    to,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    entityId: job.id,
    customerId: job.customerId,
    dedupeKey: `visit_reminder:${job.id}:${bucket}`,
    meta: { date: job.date, startTime: job.startTime },
    force: opts?.force,
  });
}

/** On-my-way when tech marks En route. */
const enRouteInFlight = new Set<string>();

export async function notifyEnRoute(
  jobId: string,
  opts?: { force?: boolean },
): Promise<EmitNotifyResult | null> {
  const job = getJob(jobId);
  if (!job || job.kind === "stop") return null;
  const dedupeKey = `en_route:${job.id}:v${job.currentVisitIndex || 1}:${todayBucket()}`;
  if (!opts?.force && enRouteInFlight.has(dedupeKey)) {
    return { ok: false, provider: "mock", skipped: true, reason: "already_sent", entry: null };
  }
  enRouteInFlight.add(dedupeKey);
  try {
    return await sendEnRoute(job, dedupeKey, opts);
  } finally {
    enRouteInFlight.delete(dedupeKey);
  }
}

function sendEnRoute(
  job: Job,
  dedupeKey: string,
  opts?: { force?: boolean },
): Promise<EmitNotifyResult> {

  const customer = customerForJob(job);
  const channel = channelForCustomer(customer);
  const to = recipientForCustomer(customer, channel);
  const rendered = renderTemplate("en_route", {
    job,
    customer,
    channel,
    etaMinutes: job.liveEtaMinutes,
  });
  const fields = {
    variant: "standard" as const,
    customerFirstName: customerFirstName(customer),
    businessName: shopBusinessName(),
    service: job.service || job.title || "your visit",
    address: job.address || undefined,
    etaMinutes: job.liveEtaMinutes ?? null,
  };

  return emitNotify({
    kind: "en_route",
    channel,
    to,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    entityId: job.id,
    customerId: job.customerId,
    dedupeKey,
    meta: {
      liveEtaMinutes: job.liveEtaMinutes,
      liveEtaStatus: job.liveEtaStatus,
    },
    force: opts?.force,
  });
}

/** Due / overdue invoice nudge. */
export async function notifyInvoiceDue(
  invoiceId: string,
  opts?: { force?: boolean; dateBucket?: string },
): Promise<EmitNotifyResult | null> {
  const invoice = findInvoice(invoiceId);
  if (!invoice) return null;
  if (invoice.status === "draft" || invoice.status === "paid" || invoice.status === "void") {
    return null;
  }
  // Manual pause (dispute / paid claim) — never chase while paused.
  if (invoice.remindersPausedAt) {
    return null;
  }

  const customer = customerForInvoice(invoice);
  const channel = channelForCustomer(customer);
  const to = recipientForCustomer(customer, channel);
  const rendered = renderTemplate("invoice_due", {
    invoice,
    customer,
    channel,
  });
  const bucket = opts?.dateBucket ?? todayBucket();
  const fields = {
    customerFirstName: customerFirstName(customer),
    businessName: shopBusinessName(),
    invoiceNumber: formatInvoiceNumber(invoice.number),
    totalCents: invoiceTotalCents(invoice),
    balanceCents: invoiceBalanceCents(invoice),
    dueDate: invoice.dueDate,
  };

  return emitNotify({
    kind: "invoice_due",
    channel,
    to,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    entityId: invoice.id,
    customerId: invoice.customerId,
    dedupeKey: `invoice_due:${invoice.id}:${bucket}`,
    meta: { dueDate: invoice.dueDate, number: invoice.number },
    force: opts?.force,
  });
}

export type NotifyScanSummary = {
  scanned: number;
  sent: number;
  skipped: number;
  results: EmitNotifyResult[];
};

/** Day-of reminders for scheduled visits on `date` (default: today LA). */
function addCalendarDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export async function scanVisitReminders(
  date = todayIsoDate(),
): Promise<NotifyScanSummary> {
  const settings = getSettingsSnapshot();
  const daysBefore = Math.max(
    0,
    Math.min(14, Math.round(settings.visitReminderDaysBefore || 0)),
  );
  // Automations: 0 = morning-of; N = remind for visits N days ahead.
  const targetVisitDate = addCalendarDays(date, daysBefore);
  const { jobs } = getScheduleSnapshot();
  const candidates = jobs.filter(
    (job) =>
      job.kind !== "stop" &&
      job.date === targetVisitDate &&
      (job.status === "scheduled" || job.status === "en_route") &&
      Boolean(job.customerId),
  );

  const results: EmitNotifyResult[] = [];
  let sent = 0;
  let skipped = 0;
  for (const job of candidates) {
    // Days-before 0 keeps the legacy dedupe key (`date`) so morning-of
    // reminders aren't re-sent after Automations ships.
    const dateBucket =
      daysBefore === 0 ? date : `${date}:v${targetVisitDate}`;
    const result = await notifyVisitReminder(job.id, { dateBucket });
    if (!result) continue;
    results.push(result);
    if (result.ok && !result.skipped) sent += 1;
    else skipped += 1;
  }
  return { scanned: candidates.length, sent, skipped, results };
}

/** Invoices due on or before `date` that are still unpaid. */
export async function scanInvoiceDue(
  date = todayIsoDate(),
): Promise<NotifyScanSummary> {
  const { invoices } = getInvoicesSnapshot();
  const candidates = invoices.filter((invoice) => {
    if (invoice.status === "draft" || invoice.status === "paid" || invoice.status === "void") {
      return false;
    }
    if (invoice.remindersPausedAt) return false;
    return invoice.dueDate <= date;
  });

  const results: EmitNotifyResult[] = [];
  let sent = 0;
  let skipped = 0;
  for (const invoice of candidates) {
    const result = await notifyInvoiceDue(invoice.id, { dateBucket: date });
    if (!result) continue;
    results.push(result);
    if (result.ok && !result.skipped) sent += 1;
    else skipped += 1;
  }
  return { scanned: candidates.length, sent, skipped, results };
}
