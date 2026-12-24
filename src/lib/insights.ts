/**
 * Insights — shop pulse from existing workspace data.
 * No analytics warehouse; period math mirrors timesheet pay weeks.
 */

import {
  displayName,
  getCustomersSnapshot,
} from "@/lib/customers";
import {
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  invoiceBalanceCents,
  invoiceRevenueCents,
  type Invoice,
  type InvoiceStatus,
} from "@/lib/invoices";
import { orgStillToBillCents } from "@/lib/retention";
import {
  getScheduleSnapshot,
  type Job,
  type JobStatus,
} from "@/lib/schedule";
import {
  WEEKLY_OT_THRESHOLD_HOURS,
  computeJobCosting,
  getTimesheetsSnapshot,
  payPeriodContaining,
  todayIsoDate,
  type TimesheetEntry,
} from "@/lib/timesheets";
import {
  getTeamSnapshot,
  memberDisplayName,
  type BuiltInRoleId,
  type TeamMember,
} from "@/lib/team";

export type InsightsPeriodKind = "week" | "month";

export type InsightsPeriod = {
  kind: InsightsPeriodKind;
  /** Inclusive YYYY-MM-DD */
  start: string;
  /** Inclusive YYYY-MM-DD */
  end: string;
  label: string;
};

export type MetricDelta = {
  /** Current − prior (same unit as metric). */
  absolute: number;
  /** Percent change vs prior; null when prior is 0. */
  pct: number | null;
};

export type InsightsMetricNumber = {
  value: number;
  prior: number;
  delta: MetricDelta;
};

export type InsightsSparkPoint = {
  date: string;
  label: string;
  jobsCompleted: number;
  invoicedCents: number;
};

export type InsightsStatusBreakdown = {
  scheduled: number;
  live: number;
  done: number;
  unassigned: number;
  total: number;
};

export type InsightsNamedCount = {
  id: string;
  label: string;
  value: number;
  href: string;
};

export type InsightsArBucket = {
  id: "current" | "d1_7" | "d8_30" | "d31";
  label: string;
  count: number;
  cents: number;
  href: string;
};

export type InsightsAttentionInvoice = {
  id: string;
  numberLabel: string;
  customerName: string;
  status: InvoiceStatus;
  dueDate: string;
  cents: number;
  ageDays: number;
  href: string;
};

export type InsightsAttentionJob = {
  id: string;
  title: string;
  date: string;
  status: JobStatus;
  reason: "unassigned" | "live" | "high_priority";
  href: string;
};

export type InsightsTechUtil = {
  id: string;
  label: string;
  hours: number;
  capacityHours: number;
  pct: number;
  thin: boolean;
  href: string;
};

export type InsightsSnapshot = {
  period: InsightsPeriod;
  priorPeriod: InsightsPeriod;
  asOf: string;
  jobsCompleted: InsightsMetricNumber;
  invoicedCents: InsightsMetricNumber;
  /** Point-in-time open AR (sent + overdue) — not period-scoped. */
  outstandingArCents: number;
  outstandingArCount: number;
  /** Pre-tax retention still to bill: Held minus release billed, never below zero. */
  retentionStillToBillCents: number;
  /** Blended margin % across completed jobs in period with billable > 0. */
  marginPct: InsightsMetricNumber & {
    jobCount: number;
    missingCostRate: boolean;
  };
  utilizationPct: InsightsMetricNumber & {
    hoursLogged: number;
    capacityHours: number;
    activeTechs: number;
  };
  sparkline: InsightsSparkPoint[];
  board: InsightsStatusBreakdown;
  byCrew: InsightsNamedCount[];
  topCustomers: InsightsNamedCount[];
  topServices: InsightsNamedCount[];
  arAging: InsightsArBucket[];
  attentionInvoices: InsightsAttentionInvoice[];
  attentionJobs: InsightsAttentionJob[];
  techUtilization: InsightsTechUtil[];
  drill: {
    jobsCompleted: string;
    invoiced: string;
    ar: string;
    board: string;
    boardDone: string;
    boardLive: string;
    boardScheduled: string;
    unassigned: string;
    timesheets: string;
    margins: string;
    help: string;
  };
};

const FIELD_ROLE_IDS: ReadonlySet<BuiltInRoleId> = new Set([
  "crew_chief",
  "crew_standard",
  "crew_limited",
]);

const THIN_UTIL_PCT = 25;

function parseDateParts(isoDate: string): { y: number; m: number; d: number } {
  const [y, m, d] = isoDate.split("-").map(Number);
  return { y: y || 1970, m: m || 1, d: d || 1 };
}

function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function utcDateFromIso(isoDate: string): Date {
  const { y, m, d } = parseDateParts(isoDate);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatPeriodLabel(
  start: string,
  end: string,
  kind: InsightsPeriodKind,
): string {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    const startLabel = fmt.format(utcDateFromIso(start));
    const endLabel = fmt.format(utcDateFromIso(end));
    if (kind === "month") {
      const monthFmt = new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
      return monthFmt.format(utcDateFromIso(start));
    }
    return `${startLabel} – ${endLabel}`;
  } catch {
    return `${start} – ${end}`;
  }
}

function formatDayLabel(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "narrow",
      month: "numeric",
      day: "numeric",
      timeZone: "UTC",
    }).format(utcDateFromIso(isoDate));
  } catch {
    return isoDate.slice(5);
  }
}

function daysInclusive(start: string, end: string): number {
  const a = utcDateFromIso(start).getTime();
  const b = utcDateFromIso(end).getTime();
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

function shiftIsoDays(isoDate: string, days: number): string {
  const date = utcDateFromIso(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return formatIsoDate(date);
}

function eachDateInclusive(start: string, end: string): string[] {
  const out: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    out.push(cursor);
    cursor = shiftIsoDays(cursor, 1);
  }
  return out;
}

/** Calendar month containing `isoDate`, clipped to as-of when current month. */
export function monthPeriodContaining(
  isoDate: string,
  asOf = todayIsoDate(),
): InsightsPeriod {
  const { y, m } = parseDateParts(isoDate);
  const start = formatIsoDate(new Date(Date.UTC(y, m - 1, 1)));
  const lastDay = formatIsoDate(new Date(Date.UTC(y, m, 0)));
  const end = lastDay > asOf && start <= asOf ? asOf : lastDay;
  return {
    kind: "month",
    start,
    end,
    label: formatPeriodLabel(start, end, "month"),
  };
}

export function weekPeriodContaining(isoDate: string): InsightsPeriod {
  const pay = payPeriodContaining(isoDate);
  return {
    kind: "week",
    start: pay.start,
    end: pay.end,
    label: formatPeriodLabel(pay.start, pay.end, "week"),
  };
}

export function insightsPeriodFor(
  kind: InsightsPeriodKind,
  asOf = todayIsoDate(),
): InsightsPeriod {
  return kind === "week"
    ? weekPeriodContaining(asOf)
    : monthPeriodContaining(asOf, asOf);
}

/** The same days of the week or month before, up to as-of. */
export function priorInsightsPeriod(
  period: InsightsPeriod,
  asOf = todayIsoDate(),
): InsightsPeriod {
  if (period.kind === "week") {
    const start = shiftIsoDays(period.start, -7);
    const end = shiftIsoDays(asOf < period.end ? asOf : period.end, -7);
    return { kind: "week", start, end, label: formatPeriodLabel(start, end, "week") };
  }
  const startParts = parseDateParts(period.start);
  const prevMonthDate = new Date(Date.UTC(startParts.y, startParts.m - 2, 1));
  const priorStart = formatIsoDate(prevMonthDate);
  const priorLast = formatIsoDate(
    new Date(Date.UTC(startParts.y, startParts.m - 1, 0)),
  );
  const length = daysInclusive(period.start, period.end);
  const priorEndCandidate = shiftIsoDays(priorStart, length - 1);
  const priorEnd =
    priorEndCandidate > priorLast ? priorLast : priorEndCandidate;
  return {
    kind: "month",
    start: priorStart,
    end: priorEnd,
    label: formatPeriodLabel(priorStart, priorEnd, "month"),
  };
}

function metricDelta(value: number, prior: number): MetricDelta {
  const absolute = Math.round((value - prior) * 100) / 100;
  if (prior === 0) {
    return { absolute, pct: value === 0 ? 0 : null };
  }
  return {
    absolute,
    pct: Math.round(((value - prior) / Math.abs(prior)) * 1000) / 10,
  };
}

function metricPair(value: number, prior: number): InsightsMetricNumber {
  return { value, prior, delta: metricDelta(value, prior) };
}

function isoDateFromCompletedAt(completedAt: string | null): string | null {
  if (!completedAt) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
    }).format(new Date(completedAt));
  } catch {
    return completedAt.slice(0, 10);
  }
}

function jobCompletionDate(job: Job): string | null {
  if (job.status !== "done") return null;
  if (job.kind === "stop" || job.kind === "assessment") return null;
  return isoDateFromCompletedAt(job.completedAt) ?? job.date ?? null;
}

function inPeriod(isoDate: string | null, period: InsightsPeriod): boolean {
  if (!isoDate) return false;
  return isoDate >= period.start && isoDate <= period.end;
}

function isServiceJob(job: Job): boolean {
  return job.kind !== "stop" && job.kind !== "assessment";
}

function isGhost(status: JobStatus): boolean {
  return status === "cancelled" || status === "rescheduled";
}

function isLive(status: JobStatus): boolean {
  return (
    status === "en_route" || status === "in_progress" || status === "paused"
  );
}

function countJobsCompleted(jobs: Job[], period: InsightsPeriod): number {
  return jobs.filter(
    (job) => isServiceJob(job) && inPeriod(jobCompletionDate(job), period),
  ).length;
}

/** Drafts haven't been billed yet, and void invoices were taken back. */
function isIssued(inv: Invoice): boolean {
  return inv.status !== "draft" && inv.status !== "void";
}

function sumInvoicedCents(invoices: Invoice[], period: InsightsPeriod): number {
  return invoices
    .filter(
      (inv) =>
        isIssued(inv) &&
        inv.issueDate >= period.start &&
        inv.issueDate <= period.end,
    )
    .reduce((sum, inv) => sum + invoiceRevenueCents(inv), 0);
}

function outstandingAr(invoices: Invoice[]): { cents: number; count: number } {
  const open = invoices.filter(
    (inv) => inv.status === "sent" || inv.status === "overdue",
  );
  return {
    cents: open.reduce((sum, inv) => sum + invoiceBalanceCents(inv), 0),
    count: open.length,
  };
}

function completedJobsInPeriod(jobs: Job[], period: InsightsPeriod): Job[] {
  return jobs.filter(
    (job) => isServiceJob(job) && inPeriod(jobCompletionDate(job), period),
  );
}

function blendedMargin(
  jobs: Job[],
  period: InsightsPeriod,
): { pct: number; jobCount: number; missingCostRate: boolean } {
  const completed = completedJobsInPeriod(jobs, period);
  let billable = 0;
  let margin = 0;
  let counted = 0;
  let missingCostRate = false;
  for (const job of completed) {
    const costing = computeJobCosting(job.id);
    if (costing.billableCents <= 0 && costing.totalCostCents <= 0) continue;
    billable += costing.billableCents;
    margin += costing.marginCents;
    counted += 1;
    if (costing.missingCostRate) missingCostRate = true;
  }
  const pct = billable > 0 ? Math.round((margin / billable) * 1000) / 10 : 0;
  return { pct, jobCount: counted, missingCostRate };
}

function isActiveFieldTech(member: TeamMember): boolean {
  return member.status === "active" && FIELD_ROLE_IDS.has(member.roleId);
}

function hoursInPeriod(
  entries: TimesheetEntry[],
  period: InsightsPeriod,
): number {
  return entries
    .filter(
      (entry) =>
        entry.workDate >= period.start && entry.workDate <= period.end,
    )
    .reduce((sum, entry) => sum + (Number(entry.hours) || 0), 0);
}

function capacityHours(activeTechs: number, period: InsightsPeriod): number {
  const days = daysInclusive(period.start, period.end);
  const weeks = days / 7;
  return Math.round(activeTechs * WEEKLY_OT_THRESHOLD_HOURS * weeks * 10) / 10;
}

function utilization(
  entries: TimesheetEntry[],
  members: TeamMember[],
  period: InsightsPeriod,
  capacityPeriod = period,
): {
  pct: number;
  hoursLogged: number;
  capacityHours: number;
  activeTechs: number;
} {
  const activeTechs = members.filter(isActiveFieldTech).length;
  const hoursLogged = Math.round(hoursInPeriod(entries, period) * 100) / 100;
  const capacity = capacityHours(activeTechs, capacityPeriod);
  const pct =
    capacity > 0
      ? Math.round((hoursLogged / capacity) * 1000) / 10
      : hoursLogged > 0
        ? 100
        : 0;
  return {
    pct,
    hoursLogged,
    capacityHours: capacity,
    activeTechs,
  };
}

function buildSparkline(
  jobs: Job[],
  invoices: Invoice[],
  period: InsightsPeriod,
): InsightsSparkPoint[] {
  const completedByDay = new Map<string, number>();
  const invoicedByDay = new Map<string, number>();
  for (const job of jobs) {
    const day = jobCompletionDate(job);
    if (!day || !inPeriod(day, period)) continue;
    completedByDay.set(day, (completedByDay.get(day) ?? 0) + 1);
  }
  for (const inv of invoices) {
    if (!isIssued(inv)) continue;
    if (inv.issueDate < period.start || inv.issueDate > period.end) continue;
    invoicedByDay.set(
      inv.issueDate,
      (invoicedByDay.get(inv.issueDate) ?? 0) + invoiceRevenueCents(inv),
    );
  }
  return eachDateInclusive(period.start, period.end).map((date) => ({
    date,
    label: formatDayLabel(date),
    jobsCompleted: completedByDay.get(date) ?? 0,
    invoicedCents: invoicedByDay.get(date) ?? 0,
  }));
}

function boardBreakdown(
  jobs: Job[],
  period: InsightsPeriod,
): InsightsStatusBreakdown {
  const inBoard = jobs.filter(
    (job) =>
      isServiceJob(job) &&
      !isGhost(job.status) &&
      job.date >= period.start &&
      job.date <= period.end,
  );
  let scheduled = 0;
  let live = 0;
  let done = 0;
  let unassigned = 0;
  for (const job of inBoard) {
    if (job.status === "done") done += 1;
    else if (isLive(job.status)) live += 1;
    else scheduled += 1;
    if (!job.assigneeId && !job.crewId && job.status !== "done") {
      unassigned += 1;
    }
  }
  return {
    scheduled,
    live,
    done,
    unassigned,
    total: inBoard.length,
  };
}

function byCrewHours(
  entries: TimesheetEntry[],
  members: TeamMember[],
  crews: { id: string; name: string; memberIds: string[] }[],
  period: InsightsPeriod,
): InsightsNamedCount[] {
  const memberCrew = new Map<string, string>();
  for (const crew of crews) {
    for (const memberId of crew.memberIds) {
      memberCrew.set(memberId, crew.id);
    }
  }
  const hoursByCrew = new Map<string, number>();
  for (const entry of entries) {
    if (entry.workDate < period.start || entry.workDate > period.end) continue;
    if (!entry.memberId) continue;
    const crewId = memberCrew.get(entry.memberId);
    if (!crewId) continue;
    hoursByCrew.set(
      crewId,
      (hoursByCrew.get(crewId) ?? 0) + (Number(entry.hours) || 0),
    );
  }
  return crews
    .map((crew) => ({
      id: crew.id,
      label: crew.name,
      value: Math.round((hoursByCrew.get(crew.id) ?? 0) * 100) / 100,
      href: `/jobs?view=list&from=${period.start}&to=${period.end}&crew=${encodeURIComponent(crew.id)}`,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
}

function topCustomersInvoiced(
  invoices: Invoice[],
  period: InsightsPeriod,
): InsightsNamedCount[] {
  const { customers } = getCustomersSnapshot();
  const byCustomer = new Map<string, number>();
  for (const inv of invoices) {
    if (!isIssued(inv)) continue;
    if (inv.issueDate < period.start || inv.issueDate > period.end) continue;
    byCustomer.set(
      inv.customerId,
      (byCustomer.get(inv.customerId) ?? 0) + invoiceRevenueCents(inv),
    );
  }
  return Array.from(byCustomer.entries())
    .map(([id, cents]) => {
      const customer = customers.find((c) => c.id === id);
      return {
        id,
        label: customer ? displayName(customer) : id,
        value: cents,
        href: `/invoices?customer=${encodeURIComponent(id)}`,
      };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
}

function topServicesCompleted(
  jobs: Job[],
  period: InsightsPeriod,
): InsightsNamedCount[] {
  const byService = new Map<string, number>();
  for (const job of completedJobsInPeriod(jobs, period)) {
    const key = (job.service || "Service").trim() || "Service";
    byService.set(key, (byService.get(key) ?? 0) + 1);
  }
  return Array.from(byService.entries())
    .map(([label, value]) => ({
      id: label,
      label,
      value,
      href: `/jobs?view=list&from=${period.start}&to=${period.end}&status=done`,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
}

function ageDays(dueDate: string, asOf: string): number {
  return Math.max(0, daysInclusive(dueDate, asOf) - 1);
}

function arAgingBuckets(
  invoices: Invoice[],
  asOf: string,
): InsightsArBucket[] {
  const unpaidHref = "/invoices?status=unpaid";
  const buckets: Record<InsightsArBucket["id"], InsightsArBucket> = {
    current: {
      id: "current",
      label: "Due today / future",
      count: 0,
      cents: 0,
      href: unpaidHref,
    },
    d1_7: {
      id: "d1_7",
      label: "1–7 days past",
      count: 0,
      cents: 0,
      href: "/invoices?status=overdue",
    },
    d8_30: {
      id: "d8_30",
      label: "8–30 days past",
      count: 0,
      cents: 0,
      href: "/invoices?status=overdue",
    },
    d31: {
      id: "d31",
      label: "31+ days past",
      count: 0,
      cents: 0,
      href: "/invoices?status=overdue",
    },
  };
  for (const inv of invoices) {
    if (inv.status !== "sent" && inv.status !== "overdue") continue;
    const cents = invoiceBalanceCents(inv);
    const past = inv.dueDate < asOf;
    const age = past ? ageDays(inv.dueDate, asOf) : 0;
    let id: InsightsArBucket["id"] = "current";
    if (past) {
      if (age >= 31) id = "d31";
      else if (age >= 8) id = "d8_30";
      else if (age >= 1) id = "d1_7";
      else id = "current";
    }
    buckets[id].count += 1;
    buckets[id].cents += cents;
  }
  return [buckets.current, buckets.d1_7, buckets.d8_30, buckets.d31];
}

function attentionInvoices(
  invoices: Invoice[],
  asOf: string,
): InsightsAttentionInvoice[] {
  const { customers } = getCustomersSnapshot();
  const customerById = new Map(customers.map((c) => [c.id, c]));
  return invoices
    .filter((inv) => inv.status === "sent" || inv.status === "overdue")
    .map((inv) => {
      const past = inv.dueDate < asOf;
      const age = past ? ageDays(inv.dueDate, asOf) : 0;
      const customer = customerById.get(inv.customerId);
      const status: InvoiceStatus =
        inv.status === "overdue" || past ? "overdue" : inv.status;
      return {
        id: inv.id,
        numberLabel: formatInvoiceNumber(inv.number),
        customerName: customer ? displayName(customer) : inv.customerId,
        status,
        dueDate: inv.dueDate,
        cents: invoiceBalanceCents(inv),
        ageDays: age,
        href: `/invoices/${encodeURIComponent(inv.id)}`,
      };
    })
    .sort((a, b) => b.ageDays - a.ageDays || b.cents - a.cents)
    .slice(0, 5);
}

function attentionJobs(
  jobs: Job[],
  period: InsightsPeriod,
): InsightsAttentionJob[] {
  const rows: InsightsAttentionJob[] = [];
  for (const job of jobs) {
    if (!isServiceJob(job) || isGhost(job.status)) continue;
    if (job.date < period.start || job.date > period.end) continue;
    const unassigned = !job.assigneeId && !job.crewId && job.status !== "done";
    const live = isLive(job.status);
    const high = job.priority === "high" || job.priority === "urgent";
    if (!unassigned && !live && !(high && job.status === "scheduled")) continue;
    const reason: InsightsAttentionJob["reason"] = unassigned
      ? "unassigned"
      : live
        ? "live"
        : "high_priority";
    rows.push({
      id: job.id,
      title: job.title,
      date: job.date,
      status: job.status,
      reason,
      href: `/jobs/${encodeURIComponent(job.id)}`,
    });
  }
  const rank = { unassigned: 0, live: 1, high_priority: 2 };
  return rows
    .sort(
      (a, b) =>
        rank[a.reason] - rank[b.reason] || a.date.localeCompare(b.date),
    )
    .slice(0, 6);
}

function techUtilizationRows(
  entries: TimesheetEntry[],
  members: TeamMember[],
  period: InsightsPeriod,
): InsightsTechUtil[] {
  const field = members.filter(isActiveFieldTech);
  const days = daysInclusive(period.start, period.end);
  const weeks = days / 7;
  const capEach =
    Math.round(WEEKLY_OT_THRESHOLD_HOURS * weeks * 10) / 10;
  const hoursByMember = new Map<string, number>();
  for (const entry of entries) {
    if (!entry.memberId) continue;
    if (entry.workDate < period.start || entry.workDate > period.end) continue;
    hoursByMember.set(
      entry.memberId,
      (hoursByMember.get(entry.memberId) ?? 0) + (Number(entry.hours) || 0),
    );
  }
  return field
    .map((member) => {
      const hours =
        Math.round((hoursByMember.get(member.id) ?? 0) * 100) / 100;
      const pct =
        capEach > 0 ? Math.round((hours / capEach) * 1000) / 10 : 0;
      return {
        id: member.id,
        label: memberDisplayName(member),
        hours,
        capacityHours: capEach,
        pct,
        thin: pct < THIN_UTIL_PCT,
        href: `/time`,
      };
    })
    .sort((a, b) => a.pct - b.pct || a.label.localeCompare(b.label));
}

/** Pure compute from current workspace snapshots. */
export function computeInsightsSnapshot(
  kind: InsightsPeriodKind,
  asOf = todayIsoDate(),
): InsightsSnapshot {
  const period = insightsPeriodFor(kind, asOf);
  const priorPeriod = priorInsightsPeriod(period, asOf);
  const { jobs } = getScheduleSnapshot();
  const { invoices } = getInvoicesSnapshot();
  const { entries } = getTimesheetsSnapshot();
  const { members, crews } = getTeamSnapshot();

  const jobsNow = countJobsCompleted(jobs, period);
  const jobsPrior = countJobsCompleted(jobs, priorPeriod);
  const invoicedNow = sumInvoicedCents(invoices, period);
  const invoicedPrior = sumInvoicedCents(invoices, priorPeriod);
  const ar = outstandingAr(invoices);
  const marginNow = blendedMargin(jobs, period);
  const marginPrior = blendedMargin(jobs, priorPeriod);
  const utilNow = utilization(entries, members, period);
  // Both weeks are measured against a full week of hours, so the change is fair.
  const utilPrior = utilization(
    entries,
    members,
    priorPeriod,
    kind === "week" ? period : priorPeriod,
  );

  return {
    period,
    priorPeriod,
    asOf,
    jobsCompleted: metricPair(jobsNow, jobsPrior),
    invoicedCents: metricPair(invoicedNow, invoicedPrior),
    outstandingArCents: ar.cents,
    outstandingArCount: ar.count,
    retentionStillToBillCents: orgStillToBillCents(
      invoices,
      jobs.map((job) => job.id),
    ),
    marginPct: {
      ...metricPair(marginNow.pct, marginPrior.pct),
      jobCount: marginNow.jobCount,
      missingCostRate: marginNow.missingCostRate,
    },
    utilizationPct: {
      ...metricPair(utilNow.pct, utilPrior.pct),
      hoursLogged: utilNow.hoursLogged,
      capacityHours: utilNow.capacityHours,
      activeTechs: utilNow.activeTechs,
    },
    sparkline: buildSparkline(jobs, invoices, period),
    board: boardBreakdown(jobs, period),
    byCrew: byCrewHours(entries, members, crews, period),
    topCustomers: topCustomersInvoiced(invoices, period),
    topServices: topServicesCompleted(jobs, period),
    arAging: arAgingBuckets(invoices, asOf),
    attentionInvoices: attentionInvoices(invoices, asOf),
    attentionJobs: attentionJobs(jobs, period),
    techUtilization: techUtilizationRows(entries, members, period),
    drill: {
      jobsCompleted: `/jobs?view=list&from=${period.start}&to=${period.end}&status=done`,
      invoiced: `/invoices?status=unpaid,paid&from=${period.start}&to=${period.end}`,
      ar: `/invoices?status=unpaid`,
      board: `/jobs?view=list&from=${period.start}&to=${period.end}`,
      boardDone: `/jobs?view=list&from=${period.start}&to=${period.end}&status=done`,
      boardLive: `/jobs?view=list&from=${period.start}&to=${period.end}&status=en_route,in_progress,paused`,
      boardScheduled: `/jobs?view=list&from=${period.start}&to=${period.end}&status=scheduled`,
      unassigned: `/jobs?view=list&from=${period.start}&to=${period.end}&unassigned=1`,
      timesheets: `/time`,
      margins: `/?tab=margins`,
      help: `/help/billing/insights`,
    },
  };
}

export function formatInsightsMoney(cents: number): string {
  return formatMoney(cents);
}

export function formatDeltaCount(delta: MetricDelta): string {
  if (delta.absolute === 0) return "flat vs prior";
  const sign = delta.absolute > 0 ? "+" : "−";
  const abs = Number.isInteger(delta.absolute)
    ? String(Math.abs(delta.absolute))
    : Math.abs(delta.absolute).toFixed(1);
  if (delta.pct == null) {
    return `${sign}${abs} vs prior`;
  }
  const pctSign = delta.pct > 0 ? "+" : delta.pct < 0 ? "−" : "";
  const pctAbs = Math.abs(delta.pct);
  return `${sign}${abs} (${pctSign}${pctAbs}%)`;
}

export function formatDeltaMoney(delta: MetricDelta): string {
  if (delta.absolute === 0) return "flat vs prior";
  const sign = delta.absolute > 0 ? "+" : delta.absolute < 0 ? "−" : "";
  const money = formatMoney(Math.abs(delta.absolute));
  if (delta.pct == null) {
    return `${sign}${money} vs prior`;
  }
  const pctSign = delta.pct > 0 ? "+" : "";
  return `${sign}${money} (${pctSign}${delta.pct}%)`;
}

export function formatDeltaPoints(delta: MetricDelta, unit = "pp"): string {
  if (delta.absolute === 0) return "flat vs prior";
  const sign = delta.absolute > 0 ? "+" : "−";
  const abs = Math.abs(delta.absolute).toFixed(1);
  return `${sign}${abs} ${unit} vs prior`;
}

export function deltaTone(
  absolute: number,
  invert = false,
): "up" | "down" | "flat" {
  const value = invert ? -absolute : absolute;
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "flat";
}

/** SVG polyline points for a sparkline (0–100 viewBox). */
export function sparklinePoints(
  values: number[],
  width = 100,
  height = 28,
  pad = 2,
): string {
  if (values.length === 0) return "";
  const max = Math.max(...values, 1);
  const step = values.length === 1 ? 0 : width / (values.length - 1);
  return values
    .map((value, index) => {
      const x = values.length === 1 ? width / 2 : index * step;
      const y =
        height - pad - ((value / max) * (height - pad * 2) || 0);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}
