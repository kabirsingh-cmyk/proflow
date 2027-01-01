/**
 * The numbers behind Dashboard's Today tab and the invoiced / collected chart.
 * Every "Needs you now" count uses the same rule as the list its link opens.
 */

import type { Customer } from "./customers";
import {
  arSummary,
  effectiveStatus as invoiceStatus,
  invoiceTotalCents,
  isoDateDiffDays,
  laterVisitNeedsInvoice,
  readyToInvoiceSummary,
  type Invoice,
} from "./invoices";
import { liveInvoiceForJob } from "./invoice-job-reuse";
import type { InvoicePayment } from "./payments";
import {
  effectiveStatus as quoteStatus,
  quoteTotalCents,
  type Quote,
} from "./quotes";
import { shopDateFromIso } from "./request-intake";
import { isSystemRetentionLine, orgStillToBillCents } from "./retention";
import {
  compareJobs,
  isAnytimeJob,
  isGhostStatus,
  isOverdue,
  scheduleTimeZone,
  type Job,
} from "./schedule";
import { agreementCoversVisit } from "./service-agreements";
import { payPeriodContaining } from "./timesheets";

export const QUIET_QUOTE_DAYS = 7;

export type NeedsRow = {
  id:
    | "overdue-invoices"
    | "uninvoiced-jobs"
    | "draft-invoices"
    | "quiet-quotes"
    | "new-requests"
    | "no-tech"
    | "past-visits"
    | "suggestions";
  count: number;
  title: string;
  detail: string;
  cents: number | null;
  href: string;
};

/** Finished, billable, and no live invoice. Visits an agreement covers are already paid for. */
export function jobsNeedingInvoice(jobs: Job[], invoices: Invoice[]): Job[] {
  const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const byJob = new Map<string, Invoice[]>();
  for (const invoice of invoices) {
    if (!invoice.jobId) continue;
    byJob.set(invoice.jobId, [...(byJob.get(invoice.jobId) ?? []), invoice]);
  }
  return jobs.filter((job) => {
    if (job.kind !== "job" || job.status !== "done" || !job.customerId) return false;
    const linked = job.invoiceId ? byId.get(job.invoiceId) : undefined;
    const own = byJob.get(job.id) ?? [];
    const related = linked ? [linked, ...own] : own;
    return (
      (!liveInvoiceForJob(related, job) || laterVisitNeedsInvoice(job, related)) &&
      !agreementCoversVisit(job)
    );
  });
}

/** Sent a week or more ago, still open, no answer. */
export function quoteIsQuiet(quote: Quote, today: string): boolean {
  if (quoteStatus(quote, today) !== "sent" || !quote.sentAt) return false;
  return (
    isoDateDiffDays(shopDateFromIso(quote.sentAt, scheduleTimeZone()), today) >=
    QUIET_QUOTE_DAYS
  );
}

function ago(date: string, today: string): string {
  const days = isoDateDiffDays(date, today);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

function earliest(dates: string[]): string {
  return dates.reduce((first, date) => (date < first ? date : first));
}

function plural(count: number, one: string, many = `${one}s`): string {
  return count === 1 ? one : many;
}

export function needsYouNow(input: {
  jobs: Job[];
  invoices: Invoice[];
  customers: Customer[];
  quotes: Quote[];
  /** Created dates (YYYY-MM-DD) of requests whose status is New. */
  newRequestDates: string[];
  suggestionCount: number;
  today: string;
}): NeedsRow[] {
  const { jobs, invoices, customers, quotes, newRequestDates, today } = input;
  const rows: NeedsRow[] = [];

  const overdue = invoices.filter((item) => invoiceStatus(item, today) === "overdue");
  if (overdue.length) {
    const days = isoDateDiffDays(earliest(overdue.map((item) => item.dueDate)), today);
    rows.push({
      id: "overdue-invoices",
      count: overdue.length,
      title: `Overdue ${plural(overdue.length, "invoice")}`,
      detail: `Oldest is ${days} ${plural(days, "day")} late`,
      cents: arSummary(invoices, today).overdueCents,
      href: "/invoices?status=overdue",
    });
  }

  const uninvoiced = jobsNeedingInvoice(jobs, invoices);
  if (uninvoiced.length) {
    const cents = uninvoiced.reduce((sum, job) => sum + (job.priceCents ?? 0), 0);
    const unpriced = uninvoiced.filter((job) => !job.priceCents).length;
    const oldest = earliest(uninvoiced.map((job) => job.date));
    rows.push({
      id: "uninvoiced-jobs",
      count: uninvoiced.length,
      title: `Finished ${plural(uninvoiced.length, "job")} not invoiced`,
      detail: `Oldest was ${ago(oldest, today)}${
        unpriced ? ` · ${unpriced} with no price set` : ""
      }`,
      cents: cents || null,
      href: "/jobs?view=list&uninvoiced=1",
    });
  }

  const drafts = readyToInvoiceSummary(invoices, customers, today);
  if (drafts.draftCount) {
    rows.push({
      id: "draft-invoices",
      count: drafts.draftCount,
      title: `Draft ${plural(drafts.draftCount, "invoice")} to send`,
      detail: `For ${drafts.customerCount} ${plural(drafts.customerCount, "customer")}`,
      cents: drafts.totalCents,
      href: "/invoices/batch",
    });
  }

  const quiet = quotes.filter((quote) => quoteIsQuiet(quote, today));
  if (quiet.length) {
    rows.push({
      id: "quiet-quotes",
      count: quiet.length,
      title: `${plural(quiet.length, "Quote")} with no reply`,
      detail: `Sent ${QUIET_QUOTE_DAYS} or more days ago`,
      cents: quiet.reduce((sum, quote) => sum + quoteTotalCents(quote), 0),
      href: "/sales?type=quotes&layout=list&status=sent&quiet=1",
    });
  }

  if (newRequestDates.length) {
    rows.push({
      id: "new-requests",
      count: newRequestDates.length,
      title: `New ${plural(newRequestDates.length, "request")}`,
      detail: `Oldest came in ${ago(earliest(newRequestDates), today)}`,
      cents: null,
      href: "/requests?status=new",
    });
  }

  const noTech = jobs.filter(
    (job) =>
      job.kind === "job" &&
      job.status === "scheduled" &&
      job.date >= today &&
      !job.crewId &&
      !job.assigneeId,
  );
  if (noTech.length) {
    const todayCount = noTech.filter((job) => job.date === today).length;
    rows.push({
      id: "no-tech",
      count: noTech.length,
      title: `${plural(noTech.length, "Visit")} with no tech`,
      detail: todayCount ? `${todayCount} today` : "None today",
      cents: null,
      href: `/jobs?view=list&status=scheduled&unassigned=1&from=${today}`,
    });
  }

  const past = jobs.filter((job) => job.kind === "job" && isOverdue(job, today));
  if (past.length) {
    rows.push({
      id: "past-visits",
      count: past.length,
      title: `Past ${plural(past.length, "visit")} not closed out`,
      detail: `Oldest was ${ago(earliest(past.map((job) => job.date)), today)}`,
      cents: null,
      href: "/jobs?view=list&status=overdue",
    });
  }

  if (input.suggestionCount) {
    rows.push({
      id: "suggestions",
      count: input.suggestionCount,
      title: `${plural(input.suggestionCount, "Suggestion")} to approve`,
      detail: "In the Exception desk, on Insights",
      cents: null,
      href: "/?tab=insights#exception-desk",
    });
  }

  return rows;
}

export function moneyNow(input: {
  invoices: Invoice[];
  payments: InvoicePayment[];
  jobs: Job[];
  today: string;
}) {
  const { invoices, payments, jobs, today } = input;
  const { unpaidCents, overdueCents } = arSummary(invoices, today);
  const statuses = invoices.map((item) => invoiceStatus(item, today));
  const overdueCount = statuses.filter((status) => status === "overdue").length;
  const weekStart = payPeriodContaining(today).start;
  // Only these can hold or release retention, so a big shop doesn't check every job.
  const withRetention = invoices.filter(
    (item) => item.isRetentionRelease || item.lineItems.some(isSystemRetentionLine),
  );
  const retentionJobIds = new Set(withRetention.map((item) => item.jobId));
  const collected = payments.filter(
    (payment) => payment.receivedOn >= weekStart && payment.receivedOn <= today,
  );
  return {
    owedCents: unpaidCents,
    owedCount: overdueCount + statuses.filter((status) => status === "sent").length,
    overdueCents,
    overdueCount,
    collectedCents: collected.reduce((sum, payment) => sum + payment.amountCents, 0),
    collectedCount: collected.length,
    retentionCents: orgStillToBillCents(
      withRetention,
      jobs.filter((job) => retentionJobIds.has(job.id)).map((job) => job.id),
    ),
  };
}

/** Still marked Scheduled after its start time. Anytime visits are never late. */
export function stopIsLate(job: Job, today: string, nowMinutes: number): boolean {
  if (job.status !== "scheduled" || job.date !== today) return false;
  if (!job.startTime || isAnytimeJob(job)) return false;
  const [hours, minutes] = job.startTime.split(":").map(Number);
  return hours * 60 + minutes < nowMinutes;
}

export type StopGroup = {
  id: string;
  name: string;
  stops: Job[];
  doneCount: number;
};

/** Today's stops by tech, or by crew when only a crew is set. No tech first, then anyone running late. */
export function stopsByTech(
  jobs: Job[],
  names: { members: Map<string, string>; crews: Map<string, string> },
  today: string,
  nowMinutes: number,
): StopGroup[] {
  const groups = new Map<string, StopGroup>();
  for (const job of jobs
    .filter((item) => item.date === today && !isGhostStatus(item.status))
    .sort(compareJobs)) {
    const id = job.assigneeId ?? job.crewId ?? "";
    const group = groups.get(id) ?? {
      id,
      name: job.assigneeId
        ? (names.members.get(job.assigneeId) ?? "Former team member")
        : job.crewId
          ? (names.crews.get(job.crewId) ?? "Former crew")
          : "No tech assigned",
      stops: [],
      doneCount: 0,
    };
    group.stops.push(job);
    if (job.status === "done") group.doneCount += 1;
    groups.set(id, group);
  }
  const rank = (group: StopGroup) =>
    group.id === ""
      ? 0
      : group.stops.some((job) => stopIsLate(job, today, nowMinutes))
        ? 1
        : 2;
  return [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}

export type MonthMoney = {
  /** YYYY-MM */
  month: string;
  invoicedCents: number;
  collectedCents: number;
};

/** The last full months, oldest first. This month is left out because it isn't finished. */
export function invoicedAndCollectedByMonth(
  invoices: Invoice[],
  payments: InvoicePayment[],
  today: string,
  monthCount = 6,
): MonthMoney[] {
  const [year, month] = today.split("-").map(Number);
  const months = Array.from({ length: monthCount }, (_, index) => ({
    month: new Date(Date.UTC(year, month - 1 - monthCount + index, 1))
      .toISOString()
      .slice(0, 7),
    invoicedCents: 0,
    collectedCents: 0,
  }));
  const byMonth = new Map(months.map((row) => [row.month, row]));
  for (const invoice of invoices) {
    if (invoice.status === "draft" || invoice.status === "void") continue;
    const row = byMonth.get(invoice.issueDate.slice(0, 7));
    if (row) row.invoicedCents += invoiceTotalCents(invoice);
  }
  for (const payment of payments) {
    const row = byMonth.get(payment.receivedOn.slice(0, 7));
    if (row) row.collectedCents += payment.amountCents;
  }
  return months;
}
