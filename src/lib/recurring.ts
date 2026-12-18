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

export function createSeriesId(): string {
  return createEntityId("series");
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
      cursor = addMonthsIso(cursor, 1);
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

export function pastSeriesJobs(seriesId: string | null | undefined): Job[] {
  return jobsInSeries(seriesId).filter(
    (job) => job.status === "done" || job.status === "cancelled",
  );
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
      id: createEntityId("jpb"),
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
    attachedChecklists: [],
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

/**
 * Ensure the job is a series anchor, then create missing future occurrence jobs.
 * Does not delete or rewrite started / completed / rescheduled visits.
 */
export function generateUpcomingVisits(
  jobId: string,
  opts?: { rebuildScheduled?: boolean; max?: number },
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
  const anchor =
    seriesAnchorJob(seriesId) ||
    ({
      ...job,
      seriesId,
    } as Job);

  // Persist series identity + cadence onto the edited job when missing.
  if (job.seriesId !== seriesId || job.id === seriesId) {
    upsertJob(
      {
        ...job,
        seriesId,
        visitBillingMode: normalizeVisitBillingMode(job.visitBillingMode),
      },
      { skipFlow: Boolean(job.seriesId) },
    );
  }

  if (opts?.rebuildScheduled) {
    const removable = upcomingSeriesJobs(seriesId).filter((item) => {
      if (item.id === job.id || item.id === seriesId) return false;
      // Only wipe blank scheduled clones — keep anything started or moved.
      const pristine =
        item.status === "scheduled" &&
        !item.startedAt &&
        !item.completedAt &&
        !item.invoiceId &&
        !(item.charges || []).length &&
        !(item.beforePhotos || []).length &&
        !(item.afterPhotos || []).length &&
        !(item.visitNotes || "").trim() &&
        !(item.customerReportNotes || "").trim() &&
        !item.rescheduledFrom;
      return pristine;
    });
    for (const item of removable) {
      deleteJob(item.id);
    }
  }

  const freshAnchor = getJob(job.id) || getJob(seriesId) || anchor;
  const startDate = freshAnchor.date;
  const desired = listRecurrenceDates(startDate, freshAnchor.recurrence, {
    endDate: freshAnchor.recurrenceEndDate,
    includeStart: false,
    max: opts?.max ?? MAX_SERIES_GENERATED,
  });

  const existing = new Set(
    jobsInSeries(seriesId)
      .filter((item) => item.status !== "cancelled")
      .map((item) => item.date),
  );
  // Always keep the anchor day occupied.
  existing.add(startDate);

  const created: Job[] = [];
  const skippedDates: string[] = [];

  for (const date of desired) {
    if (existing.has(date)) {
      skippedDates.push(date);
      continue;
    }
    const occurrence = occurrenceTemplate(
      {
        ...freshAnchor,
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
      flowEmitSeriesGenerated(freshAnchor, {
        seriesId,
        createdCount: created.length,
        recurrence: freshAnchor.recurrence,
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

/** Apply cadence / billing / end-date on all open series members, then generate. */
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
  opts?: { rebuild?: boolean },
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

  const seriesId = job.seriesId || (isRecurringCadence(patch.recurrence || job.recurrence) ? job.id : null);
  const nextRecurrence = patch.recurrence ?? job.recurrence;
  const nextBilling = normalizeVisitBillingMode(
    patch.visitBillingMode ?? job.visitBillingMode,
  );
  const nextEnd =
    patch.recurrenceEndDate !== undefined
      ? patch.recurrenceEndDate
      : job.recurrenceEndDate;

  const members = seriesId ? jobsInSeries(seriesId) : [job];
  const targets = members.length ? members : [job];

  for (const member of targets) {
    const isOpen =
      member.status === "scheduled" ||
      member.status === "rescheduled" ||
      member.id === job.id;
    if (!isOpen && member.id !== job.id) continue;
    upsertJob(
      {
        ...member,
        seriesId:
          isRecurringCadence(nextRecurrence) ? seriesId || member.id : null,
        recurrence: nextRecurrence,
        onDemand: nextRecurrence === "on_demand",
        recurrenceEndDate: isRecurringCadence(nextRecurrence) ? nextEnd : null,
        visitBillingMode: nextBilling,
        startTime: patch.startTime ?? member.startTime,
        durationMinutes: patch.durationMinutes ?? member.durationMinutes,
        crewId: patch.crewId !== undefined ? patch.crewId : member.crewId,
        assigneeId:
          patch.assigneeId !== undefined ? patch.assigneeId : member.assigneeId,
      },
      { skipFlow: true },
    );
  }

  // Always refresh the edited job (in case it wasn't in members yet).
  const edited = getJob(jobId);
  if (edited) {
    upsertJob(
      {
        ...edited,
        seriesId:
          isRecurringCadence(nextRecurrence) ? seriesId || edited.id : null,
        recurrence: nextRecurrence,
        onDemand: nextRecurrence === "on_demand",
        recurrenceEndDate: isRecurringCadence(nextRecurrence) ? nextEnd : null,
        visitBillingMode: nextBilling,
      },
      { skipFlow: true },
    );
  }

  if (!isRecurringCadence(nextRecurrence)) {
    return {
      ok: true,
      created: [],
      skippedDates: [],
      seriesId: null,
      reason: "Cleared to one-off / on-demand — no chain generated",
    };
  }

  const blockSeriesId = seriesId || job.id;
  const blocked = generateBlockReasonForSeries(blockSeriesId);
  if (blocked) {
    return {
      ok: false,
      reason: blocked,
      created: [],
      skippedDates: [],
      seriesId: blockSeriesId,
    };
  }

  return generateUpcomingVisits(jobId, {
    rebuildScheduled: opts?.rebuild !== false,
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
