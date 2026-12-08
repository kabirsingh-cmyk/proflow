/**
 * Insights MVP — trustworthy shop metrics from existing workspace data.
 * No analytics warehouse; period math mirrors timesheet pay weeks.
 */

import {
  formatMoney,
  getInvoicesSnapshot,
  invoiceTotalCents,
  type Invoice,
} from "@/lib/invoices";
import {
  getScheduleSnapshot,
  type Job,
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

export type InsightsSnapshot = {
  period: InsightsPeriod;
  priorPeriod: InsightsPeriod;
  asOf: string;
  jobsCompleted: InsightsMetricNumber;
  invoicedCents: InsightsMetricNumber;
  /** Point-in-time open AR (sent + overdue) — not period-scoped. */
  outstandingArCents: number;
  outstandingArCount: number;
  /** Blended margin % across completed jobs in period with billable > 0. */
  marginPct: InsightsMetricNumber & { jobCount: number; missingCostRate: boolean };
  utilizationPct: InsightsMetricNumber & {
    hoursLogged: number;
    capacityHours: number;
    activeTechs: number;
  };
};

const FIELD_ROLE_IDS: ReadonlySet<BuiltInRoleId> = new Set([
  "crew_chief",
  "crew_standard",
  "crew_limited",
]);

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

function formatPeriodLabel(start: string, end: string, kind: InsightsPeriodKind): string {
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
  return kind === "week" ? weekPeriodContaining(asOf) : monthPeriodContaining(asOf, asOf);
}

/** Prior period of equal length ending the day before current.start. */
export function priorInsightsPeriod(period: InsightsPeriod): InsightsPeriod {
  if (period.kind === "week") {
    const priorEnd = shiftIsoDays(period.start, -1);
    return weekPeriodContaining(priorEnd);
  }
  const startParts = parseDateParts(period.start);
  const prevMonthDate = new Date(Date.UTC(startParts.y, startParts.m - 2, 1));
  const priorStart = formatIsoDate(prevMonthDate);
  const priorLast = formatIsoDate(
    new Date(Date.UTC(startParts.y, startParts.m - 1, 0)),
  );
  // Match MTD length when current month is partial.
  const length = daysInclusive(period.start, period.end);
  const priorEndCandidate = shiftIsoDays(priorStart, length - 1);
  const priorEnd = priorEndCandidate > priorLast ? priorLast : priorEndCandidate;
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

function countJobsCompleted(jobs: Job[], period: InsightsPeriod): number {
  return jobs.filter(
    (job) => isServiceJob(job) && inPeriod(jobCompletionDate(job), period),
  ).length;
}

function sumInvoicedCents(invoices: Invoice[], period: InsightsPeriod): number {
  return invoices
    .filter(
      (inv) =>
        inv.status !== "void" &&
        inv.issueDate >= period.start &&
        inv.issueDate <= period.end,
    )
    .reduce((sum, inv) => sum + invoiceTotalCents(inv), 0);
}

function outstandingAr(invoices: Invoice[]): { cents: number; count: number } {
  const open = invoices.filter(
    (inv) => inv.status === "sent" || inv.status === "overdue",
  );
  return {
    cents: open.reduce((sum, inv) => sum + invoiceTotalCents(inv), 0),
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
  const pct =
    billable > 0 ? Math.round((margin / billable) * 1000) / 10 : 0;
  return { pct, jobCount: counted, missingCostRate };
}

function isActiveFieldTech(member: TeamMember): boolean {
  return member.status === "active" && FIELD_ROLE_IDS.has(member.roleId);
}

function hoursInPeriod(entries: TimesheetEntry[], period: InsightsPeriod): number {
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
): {
  pct: number;
  hoursLogged: number;
  capacityHours: number;
  activeTechs: number;
} {
  const activeTechs = members.filter(isActiveFieldTech).length;
  const hoursLogged =
    Math.round(hoursInPeriod(entries, period) * 100) / 100;
  const capacity = capacityHours(activeTechs, period);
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

/** Pure compute from current workspace snapshots. */
export function computeInsightsSnapshot(
  kind: InsightsPeriodKind,
  asOf = todayIsoDate(),
): InsightsSnapshot {
  const period = insightsPeriodFor(kind, asOf);
  const priorPeriod = priorInsightsPeriod(period);
  const { jobs } = getScheduleSnapshot();
  const { invoices } = getInvoicesSnapshot();
  const { entries } = getTimesheetsSnapshot();
  const { members } = getTeamSnapshot();

  const jobsNow = countJobsCompleted(jobs, period);
  const jobsPrior = countJobsCompleted(jobs, priorPeriod);
  const invoicedNow = sumInvoicedCents(invoices, period);
  const invoicedPrior = sumInvoicedCents(invoices, priorPeriod);
  const ar = outstandingAr(invoices);
  const marginNow = blendedMargin(jobs, period);
  const marginPrior = blendedMargin(jobs, priorPeriod);
  const utilNow = utilization(entries, members, period);
  const utilPrior = utilization(entries, members, priorPeriod);

  return {
    period,
    priorPeriod,
    asOf,
    jobsCompleted: metricPair(jobsNow, jobsPrior),
    invoicedCents: metricPair(invoicedNow, invoicedPrior),
    outstandingArCents: ar.cents,
    outstandingArCount: ar.count,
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
  };
}

export function formatInsightsMoney(cents: number): string {
  return formatMoney(cents);
}

export function formatDeltaCount(delta: MetricDelta): string {
  const sign = delta.absolute > 0 ? "+" : "";
  const abs =
    Number.isInteger(delta.absolute)
      ? String(delta.absolute)
      : delta.absolute.toFixed(1);
  if (delta.absolute === 0) return "flat vs prior";
  if (delta.pct == null) {
    return `${sign}${abs} vs prior`;
  }
  const pctSign = delta.pct > 0 ? "+" : "";
  return `${sign}${abs} (${pctSign}${delta.pct}%)`;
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
  /** When true, lower is better (e.g. AR) — unused for now but kept for AR later. */
  invert = false,
): "up" | "down" | "flat" {
  const value = invert ? -absolute : absolute;
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "flat";
}
