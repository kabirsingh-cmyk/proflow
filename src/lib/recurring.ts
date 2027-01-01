/**
 * Recurring visit series + visit billing cadence.
 *
 * Series model: the first scheduled job is the anchor (`seriesId === id`).
 * Generated future visits are sibling job rows sharing `seriesId` — not parts
 * WO `visits[]` (diagnose/return loop stays separate).
 */

import { createEntityId } from "@/lib/ids";
import {
  addDaysIso,
  addMonthsIso,
  createJobId,
  deleteJob,
  emptyJob,
  getJob,
  getScheduleSnapshot,
  todayIsoDate,
  upsertJob,
  VISIT_BILLING_MODE_LABELS,
  type Job,
  type RecurrenceKind,
  type VisitBillingMode,
} from "@/lib/schedule";
import { generateBlockReasonForSeries } from "@/lib/service-agreements";

export type { VisitBillingMode };
export { VISIT_BILLING_MODE_LABELS };

export const VISIT_BILLING_MODE_HINTS: Record<VisitBillingMode, string> = {
  per_visit:
    "Completing a visit drafts an invoice from flat/T&M lines (office+ only).",
  manual:
    "Completing marks the visit done — office opens AR from the invoice panel when ready.",
};

/** Default generation horizon when end date is blank (Jobber-ish year). */
export const DEFAULT_SERIES_HORIZON_DAYS = 365;

/** Soft cap so weekly lawn doesn't explode the board in one click. */
export const MAX_SERIES_GENERATED = 52;

export function isRecurringCadence(kind: RecurrenceKind): boolean {
  return kind === "weekly" || kind === "biweekly" || kind === "monthly";
}

export function normalizeVisitBillingMode(raw: unknown): VisitBillingMode {
  return raw === "manual" ? "manual" : "per_visit";
}

export function recurrenceStepDays(kind: RecurrenceKind): number | null {
  switch (kind) {
    case "weekly":
      return 7;
    case "biweekly":
      return 14;
    case "monthly":
      return null; // calendar month — handled specially
    default:
      return null;
  }
}

/**
 * Occurrence dates after (or including) start, stepping by cadence until
 * endDate (inclusive) or max count.
 */
export function listRecurrenceDates(
  startDate: string,
  kind: RecurrenceKind,
  opts?: {
    endDate?: string | null;
    /** Include the start date itself (default false — start is the anchor visit). */
    includeStart?: boolean;
    max?: number;
    horizonDays?: number;
    /** Monthly only: the series' day, when the start date is a shortened one. */
    dayOfMonth?: number;
  },
): string[] {
  if (!isRecurringCadence(kind)) return [];
  const includeStart = Boolean(opts?.includeStart);
  const max = Math.min(
    Math.max(1, opts?.max ?? MAX_SERIES_GENERATED),
    MAX_SERIES_GENERATED,
  );
  const horizonDays = opts?.horizonDays ?? DEFAULT_SERIES_HORIZON_DAYS;
  const horizonEnd = addDaysIso(startDate, horizonDays);
  const endDate =
    opts?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.endDate)
      ? opts.endDate < horizonEnd
        ? opts.endDate
        : horizonEnd
      : horizonEnd;

  const dates: string[] = [];
  if (includeStart && startDate <= endDate) {
    dates.push(startDate);
  }

  let cursor = startDate;
  let guard = 0;
  while (dates.length < max && guard++ < MAX_SERIES_GENERATED + 2) {
    if (kind === "monthly") {
      cursor = addMonthsIso(startDate, guard, opts?.dayOfMonth);
    } else {
      const step = recurrenceStepDays(kind);
      if (!step) break;
      cursor = addDaysIso(cursor, step);
    }
    if (cursor > endDate) break;
    dates.push(cursor);
  }
  return dates;
}

export function shouldAutoInvoiceOnComplete(job: Job): boolean {
  if (job.kind !== "job") return false;
  if (!job.customerId) return false;
  return normalizeVisitBillingMode(job.visitBillingMode) === "per_visit";
}

export function jobsInSeries(seriesId: string | null | undefined): Job[] {
  if (!seriesId) return [];
  return getScheduleSnapshot()
    .jobs.filter((job) => job.seriesId === seriesId && job.kind === "job")
    .sort((a, b) =>
      a.date === b.date
        ? a.startTime.localeCompare(b.startTime)
        : a.date.localeCompare(b.date),
    );
}

export function seriesAnchorJob(seriesId: string | null | undefined): Job | null {
  const jobs = jobsInSeries(seriesId);
  if (!jobs.length) return null;
  return jobs.find((job) => job.id === seriesId) || jobs[0];
}

export function upcomingSeriesJobs(
  seriesId: string | null | undefined,
  opts?: { fromDate?: string },
): Job[] {
  const from = opts?.fromDate || todayIsoDate();
  return jobsInSeries(seriesId).filter(
    (job) =>
      job.date >= from &&
      job.status !== "done" &&
      job.status !== "cancelled",
  );
}

/** Done, cancelled, and running visits keep what they have. */
function isOpenVisit(job: Job): boolean {
  return job.status === "scheduled" || job.status === "rescheduled";
}

/** The other visits in the series from this one on. */
function laterVisits(job: Job, seriesId: string): Job[] {
  const at = (item: Job) => `${item.date} ${item.startTime}`;
  return jobsInSeries(seriesId).filter(
    (item) => item.id !== job.id && at(item) >= at(job),
  );
}

/** Blank scheduled clones a rebuild replaces. Anything started, moved, or worked on stays. */
function replaceableVisits(job: Job, seriesId: string): Job[] {
  const today = todayIsoDate();
  return laterVisits(job, seriesId).filter(
    (item) =>
      item.id !== seriesId &&
      item.date >= today &&
      item.status === "scheduled" &&
      !item.startedAt &&
      !item.completedAt &&
      !item.invoiceId &&
      !(item.charges || []).length &&
      !(item.beforePhotos || []).length &&
      !(item.afterPhotos || []).length &&
      !(item.visitNotes || "").trim() &&
      !(item.customerReportNotes || "").trim() &&
      !item.rescheduledFrom,
  );
}

/** A visit on the last day of a month may stand in for a longer month's 29th to 31st. */
function seriesDayOfMonth(date: string, visits: Job[]): number {
  const day = Number(date.slice(8));
  if (!addDaysIso(date, 1).endsWith("-01")) return day;
  return Math.max(day, ...visits.map((item) => Number(item.date.slice(8))));
}

function occurrenceTemplate(anchor: Job, date: string): Job {
  return emptyJob({
    id: createJobId(),
    kind: "job",
    title: anchor.title,
    service: anchor.service,
    customerId: anchor.customerId,
    siteId: anchor.siteId,
    address: anchor.address,
    accessNotes: anchor.accessNotes,
    crewId: anchor.crewId,
    assigneeId: anchor.assigneeId,
    date,
    startTime: anchor.startTime,
    durationMinutes: anchor.durationMinutes,
    status: "scheduled",
    priority: anchor.priority,
    recurrence: anchor.recurrence,
    onDemand: false,
    priceCents: anchor.priceCents,
    billingType: anchor.billingType,
    priceBookLines: (anchor.priceBookLines || []).map((line) => ({
      ...line,
      id: line.id === "price" ? "price" : createEntityId("jpb"),
    })),
    notes: anchor.notes,
    internalNotes: anchor.internalNotes,
    lat: anchor.lat,
    lng: anchor.lng,
    seriesId: anchor.seriesId || anchor.id,
    recurrenceEndDate: anchor.recurrenceEndDate,
    visitBillingMode: normalizeVisitBillingMode(anchor.visitBillingMode),
    // Fresh visit pad — not a parts WO continuation.
    workOrderPhase: "open",
    currentVisitIndex: 1,
    visits: [],
    partsRequestId: null,
    partsQuoteId: null,
    diagnoseNotes: "",
    invoiceId: null,
    completedAt: null,
    startedAt: null,
    pausedAt: null,
    onSiteAccumulatedMs: 0,
    visitNotes: "",
    customerReportNotes: "",
    charges: [],
    beforePhotos: [],
    afterPhotos: [],
    checklistItems: [],
    attachedChecklists: (anchor.attachedChecklists || []).map((att) => ({
      id: createEntityId("att"),
      templateId: att.templateId,
      templateName: att.templateName,
      attachedAt: new Date().toISOString(),
      items: att.items.map((item) => ({
        ...item,
        checked: false,
        numberValue: null,
        textValue: "",
      })),
    })),
  });
}

export type GenerateSeriesResult = {
  ok: boolean;
  reason?: string;
  created: Job[];
  /** Dates skipped because a series visit already occupies that day. */
  skippedDates: string[];
  seriesId: string | null;
};

type SeriesSettings = Pick<
  Job,
  "recurrence" | "recurrenceEndDate" | "visitBillingMode"
>;

/**
 * Ensure the job is a series anchor, then create missing future occurrence jobs.
 * Does not delete or rewrite started / completed / rescheduled visits.
 */
export function generateUpcomingVisits(
  jobId: string,
  opts?: {
    rebuildScheduled?: boolean;
    max?: number;
    /** Only add dates after the last visit in the series, moved and cancelled ones included. */
    afterLastVisit?: boolean;
    /** The repeat pattern just changed, so dates step from this visit's own day. */
    newPattern?: boolean;
    /** Series settings to use when this visit keeps its own. */
    settings?: SeriesSettings;
    /** Renewing an agreement: fill these days instead of stepping from this visit. */
    renewalDates?: Iterable<string>;
    /** Leave days with a cancelled visit empty without rebuilding. */
    keepCancelled?: boolean;
  },
): GenerateSeriesResult {
  const stored = getJob(jobId);
  const job = stored && { ...stored, ...opts?.settings };
  if (!job) {
    return {
      ok: false,
      reason: "Job not found",
      created: [],
      skippedDates: [],
      seriesId: null,
    };
  }
  if (job.kind !== "job") {
    return {
      ok: false,
      reason: "Only service jobs can recur",
      created: [],
      skippedDates: [],
      seriesId: null,
    };
  }
  if (!isRecurringCadence(job.recurrence)) {
    return {
      ok: false,
      reason: "Set frequency to weekly, biweekly, or monthly first",
      created: [],
      skippedDates: [],
      seriesId: null,
    };
  }

  const seriesId = job.seriesId || job.id;
  const blocked = generateBlockReasonForSeries(seriesId);
  if (blocked) {
    return {
      ok: false,
      reason: blocked,
      created: [],
      skippedDates: [],
      seriesId,
    };
  }

  // Persist series identity onto the job when missing.
  if (job.seriesId !== seriesId) {
    upsertJob(
      {
        ...job,
        seriesId,
        visitBillingMode: normalizeVisitBillingMode(job.visitBillingMode),
      },
      { skipFlow: Boolean(job.seriesId) },
    );
  }

  const visits = jobsInSeries(seriesId);
  const onPattern = visits.filter(
    (item) => item.recurrence === job.recurrence && !item.rescheduledFrom,
  );
  let startDate = job.date;
  let patternDate: string | null = null;
  let afterDate = job.date;
  if (opts?.afterLastVisit) {
    startDate = onPattern.at(-1)?.date ?? job.date;
    for (const item of visits) {
      for (const date of [item.date, item.rescheduledFrom]) {
        if (date && date > afterDate) afterDate = date;
      }
    }
  } else if (
    job.recurrence === "monthly" &&
    job.rescheduledFrom &&
    !opts?.newPattern
  ) {
    const earlier = onPattern.filter((item) => item.date <= job.date).at(-1);
    startDate = earlier?.date ?? job.rescheduledFrom;
    // The visit may have moved before it repeated monthly, so trust the other visits' day first.
    patternDate = (earlier ?? onPattern[0])?.date ?? null;
  }

  if (opts?.rebuildScheduled) {
    for (const item of replaceableVisits(job, seriesId)) {
      deleteJob(item.id);
    }
  }

  const horizonEnd = addDaysIso(job.date, DEFAULT_SERIES_HORIZON_DAYS);
  const desired = opts?.renewalDates ?? listRecurrenceDates(startDate, job.recurrence, {
    endDate:
      job.recurrenceEndDate && job.recurrenceEndDate < horizonEnd
        ? job.recurrenceEndDate
        : horizonEnd,
    includeStart: false,
    max: opts?.max ?? MAX_SERIES_GENERATED,
    dayOfMonth: opts?.newPattern
      ? undefined
      : seriesDayOfMonth(patternDate ?? startDate, onPattern),
  }).filter((date) => date > afterDate);

  // A rebuild leaves cancelled days and moved visits' first days empty. Renewing an
  // ended agreement fills cancelled days again, since ending it cancelled its visits,
  // but still leaves a moved visit's first day empty, even if that visit is cancelled.
  const existing = new Set(
    jobsInSeries(seriesId).flatMap((item) => [
      ...(opts?.rebuildScheduled || opts?.keepCancelled || item.status !== "cancelled"
        ? [item.date]
        : []),
      ...((opts?.rebuildScheduled || opts?.renewalDates) && item.rescheduledFrom
        ? [item.rescheduledFrom]
        : []),
    ]),
  );
  // Always keep the anchor day occupied.
  if (!opts?.renewalDates) existing.add(job.date);

  const created: Job[] = [];
  const skippedDates: string[] = [];

  for (const date of desired) {
    if (created.length >= MAX_SERIES_GENERATED) break;
    if (existing.has(date)) {
      skippedDates.push(date);
      continue;
    }
    const occurrence = occurrenceTemplate(
      {
        ...job,
        seriesId,
      },
      date,
    );
    upsertJob(occurrence);
    existing.add(date);
    created.push(occurrence);
  }

  if (created.length) {
    void import("@/lib/flow").then(({ flowEmitSeriesGenerated }) =>
      flowEmitSeriesGenerated(job, {
        seriesId,
        createdCount: created.length,
        recurrence: job.recurrence,
      }),
    );
  }

  return {
    ok: true,
    created,
    skippedDates,
    seriesId,
  };
}

/** Days on the pattern `day` belongs to, before and after it, within the range. */
function* patternDates(
  day: string,
  kind: RecurrenceKind,
  dayOfMonth: number,
  from: string,
  through: string,
): Generator<string> {
  const step = recurrenceStepDays(kind);
  const at = (count: number) =>
    step ? addDaysIso(day, count * step) : addMonthsIso(day, count, dayOfMonth);
  let count = 0;
  while (at(count) > from) count -= 1;
  while (at(count) < from) count += 1;
  for (; at(count) <= through; count += 1) yield at(count);
}

/**
 * Fill a renewed agreement's series from today through the new end date.
 * Cancelled days come back only when the agreement had ended.
 */
export function renewSeriesVisits(
  seriesId: string,
  endDate: string,
  wasEnded: boolean,
): void {
  const visits = jobsInSeries(seriesId).filter((item) =>
    isRecurringCadence(item.recurrence),
  );
  // The first visit can still carry an older pattern or details, so follow the last one.
  const last = visits.at(-1);
  if (!last) return;
  const samePattern = visits.filter((item) => item.recurrence === last.recurrence);
  const unmoved = samePattern.filter((item) => !item.rescheduledFrom);
  const day = unmoved.at(-1)?.date ?? last.rescheduledFrom ?? last.date;
  const firstDay = samePattern[0].rescheduledFrom ?? samePattern[0].date;
  const today = todayIsoDate();
  const seriesEnd = last.recurrenceEndDate;

  generateUpcomingVisits(last.id, {
    keepCancelled: !wasEnded,
    settings: {
      recurrence: last.recurrence,
      recurrenceEndDate: seriesEnd && seriesEnd < endDate ? endDate : seriesEnd,
      visitBillingMode: last.visitBillingMode,
    },
    renewalDates: patternDates(
      day,
      last.recurrence,
      seriesDayOfMonth(day, unmoved),
      firstDay > today ? firstDay : today,
      endDate,
    ),
  });
}

/**
 * Apply changed settings to the open visits from this one on, in place.
 * Pass only the fields that changed. A changed repeat pattern also rebuilds.
 */
export function updateSeriesSchedule(
  jobId: string,
  patch: {
    recurrence?: RecurrenceKind;
    recurrenceEndDate?: string | null;
    visitBillingMode?: VisitBillingMode;
    startTime?: string;
    durationMinutes?: number;
    crewId?: string | null;
    assigneeId?: string | null;
  },
  opts?: {
    /** Rebuild even when the pattern stayed the same. */
    rebuild?: boolean;
    /** Add dates after the last visit instead of rebuilding. */
    generate?: boolean;
  },
): GenerateSeriesResult {
  const job = getJob(jobId);
  if (!job) {
    return {
      ok: false,
      reason: "Job not found",
      created: [],
      skippedDates: [],
      seriesId: null,
    };
  }

  const nextRecurrence = patch.recurrence ?? job.recurrence;
  const recurring = isRecurringCadence(nextRecurrence);
  const seriesId =
    job.seriesId ||
    (recurring || isRecurringCadence(job.recurrence) ? job.id : null);
  const blocked = recurring ? generateBlockReasonForSeries(seriesId) : null;
  if (blocked) {
    return {
      ok: false,
      reason: blocked,
      created: [],
      skippedDates: [],
      seriesId,
    };
  }

  const later = seriesId ? laterVisits(job, seriesId).filter(isOpenVisit) : [];
  const newPattern =
    patch.recurrence !== undefined &&
    [job, ...later].some((item) => item.recurrence !== patch.recurrence);
  const rebuild =
    recurring && !opts?.generate && (Boolean(opts?.rebuild) || newPattern);

  const changes: Partial<Job> = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  );
  if (patch.recurrence !== undefined) {
    changes.onDemand = patch.recurrence === "on_demand";
  }
  if (!recurring) {
    changes.seriesId = null;
    changes.recurrenceEndDate = null;
  }

  // A rebuild deletes these, so there is no point saving them first.
  const replaced = new Set(
    rebuild && seriesId
      ? replaceableVisits(job, seriesId).map((item) => item.id)
      : [],
  );
  const targets = later.filter((item) => !replaced.has(item.id));
  // A visit outside any series has to be written to start one.
  if (isOpenVisit(job) || !job.seriesId) {
    targets.unshift(recurring ? { ...job, seriesId } : job);
  }
  for (const visit of targets) {
    const next = { ...visit, ...changes };
    const stored = getJob(visit.id);
    if (JSON.stringify(next) === JSON.stringify(stored)) continue;
    upsertJob(next, { skipFlow: true });
  }

  if (!recurring) {
    return {
      ok: true,
      created: [],
      skippedDates: [],
      seriesId: null,
      reason: "Cleared to one-off / on-demand — no chain generated",
    };
  }
  if (!rebuild && !opts?.generate) {
    return { ok: true, created: [], skippedDates: [], seriesId };
  }

  // An earlier visit can still carry the old settings, so Generate follows the last open one.
  const source = (opts?.generate && later.at(-1)) || job;
  return generateUpcomingVisits(jobId, {
    rebuildScheduled: rebuild,
    afterLastVisit: opts?.generate,
    newPattern,
    settings: {
      recurrence: patch.recurrence ?? source.recurrence,
      recurrenceEndDate:
        patch.recurrenceEndDate !== undefined
          ? patch.recurrenceEndDate
          : source.recurrenceEndDate,
      visitBillingMode: patch.visitBillingMode ?? source.visitBillingMode,
    },
  });
}

/** Preview how many visits a cadence would create (excluding the start day). */
export function previewSeriesCount(
  startDate: string,
  kind: RecurrenceKind,
  endDate?: string | null,
): number {
  return listRecurrenceDates(startDate, kind, {
    endDate,
    includeStart: false,
  }).length;
}
