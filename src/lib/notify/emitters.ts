import {
  getCustomersSnapshot,
  type Customer,
} from "@/lib/customers";
import {
  getInvoicesSnapshot,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";
import {
  getJob,
  getScheduleSnapshot,
  type Job,
} from "@/lib/schedule";
import { renderTemplate } from "@/lib/notify/templates";
import {
  channelForCustomer,
  emitNotify,
  recipientForCustomer,
  todayBucket,
  type EmitNotifyResult,
} from "@/lib/notify/bus";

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

  return emitNotify({
    kind: "visit_reminder",
    channel,
    to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: job.id,
    customerId: job.customerId,
    dedupeKey: `visit_reminder:${job.id}:${bucket}`,
    meta: { date: job.date, startTime: job.startTime },
    force: opts?.force,
  });
}

/** On-my-way when tech marks En route. */
export async function notifyEnRoute(
  jobId: string,
  opts?: { force?: boolean },
): Promise<EmitNotifyResult | null> {
  const job = getJob(jobId);
  if (!job || job.kind === "stop") return null;

  const customer = customerForJob(job);
  const channel = channelForCustomer(customer);
  const to = recipientForCustomer(customer, channel);
  const rendered = renderTemplate("en_route", {
    job,
    customer,
    channel,
    etaMinutes: job.liveEtaMinutes,
  });

  return emitNotify({
    kind: "en_route",
    channel,
    to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: job.id,
    customerId: job.customerId,
    dedupeKey: `en_route:${job.id}`,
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

  const customer = customerForInvoice(invoice);
  const channel = channelForCustomer(customer);
  const to = recipientForCustomer(customer, channel);
  const rendered = renderTemplate("invoice_due", {
    invoice,
    customer,
    channel,
  });
  const bucket = opts?.dateBucket ?? todayBucket();

  return emitNotify({
    kind: "invoice_due",
    channel,
    to,
    subject: rendered.subject,
    body: rendered.body,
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
export async function scanVisitReminders(
  date = todayIsoDate(),
): Promise<NotifyScanSummary> {
  const { jobs } = getScheduleSnapshot();
  const candidates = jobs.filter(
    (job) =>
      job.kind !== "stop" &&
      job.date === date &&
      (job.status === "scheduled" || job.status === "en_route") &&
      Boolean(job.customerId),
  );

  const results: EmitNotifyResult[] = [];
  let sent = 0;
  let skipped = 0;
  for (const job of candidates) {
    const result = await notifyVisitReminder(job.id, { dateBucket: date });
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
