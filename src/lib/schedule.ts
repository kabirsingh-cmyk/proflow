/** Schedule / jobs — day board + week calendar for 5–30 tech crews. */

import {
  DEFAULT_CHECKLIST_TEMPLATES,
  isAnswerItemFilled,
  snapshotAttachment,
  type JobChecklistAttachment,
} from "@/lib/checklists";
import type { CustomFieldValues } from "@/lib/custom-fields";
import {
  displayName,
  getCustomersSnapshot,
  siteLabel,
  type Customer,
  type Site,
} from "@/lib/customers";
import {
  type JobBillingType,
  type JobPriceBookLine,
} from "@/lib/price-book";
import {
  type Crew,
  type TeamMember,
} from "@/lib/team";

import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceDeleteJob,
  workspaceDeleteJobChecked,
  workspaceJobStatusSaved,
  workspaceReplaceJobs,
  workspaceUpsertJob,
  retryLocalVisitPhotoUploads,
} from "@/lib/workspace/store";
import { createEntityId, isDemoSeedOrgSlug } from "@/lib/ids";
import { billedJobItemsForJob, billedJobItemsOf } from "@/lib/invoice-job-reuse";
import {
  buildDuplicatedJob,
  getDuplicateJobBlockReason,
} from "@/lib/duplicate-job";
import { isFieldTech } from "@/lib/permissions";
import { jobHasLocalVisitPhotos, techAssignedToJob } from "@/lib/visit-offline";
import {
  canRescheduleVisit,
  normalizeHhmm,
} from "@/lib/week-grid-dnd";

export type { JobChecklistAttachment };

export type JobStatus =
  | "scheduled"
  | "en_route"
  | "in_progress"
  | "paused"
  | "done"
  | "cancelled"
  | "rescheduled";

export type JobPriority = "normal" | "high" | "urgent";

export type RecurrenceKind =
  | "one_off"
  | "weekly"
  | "biweekly"
  | "monthly"
  | "on_demand";

/** Per-occurrence AR: draft invoice on Complete, or leave for office. */
export type VisitBillingMode = "per_visit" | "manual";

export type JobKind = "job" | "stop" | "assessment";

export type VisitPhotoStub = {
  id: string;
  label: string;
  createdAt: string;
  /** Supabase Storage object path when uploaded. */
  path?: string;
  /** Short-lived signed URL for preview. */
  url?: string | null;
};

export type VisitChecklistItem = {
  id: string;
  label: string;
  done: boolean;
};

export type VisitCharge = {
  id: string;
  label: string;
  amountCents: number;
  kind: "charge" | "discount";
  /** When set, amount came from the shop price book (voice / book attach). */
  priceBookItemId: string | null;
  /** Set on drafts so Postgres can price a tech's price book charge. */
  quantity?: number;
};

/** Work-order lifecycle (same WO across diagnose → parts → return visits). */
export type WorkOrderPhase =
  | "open"
  | "parts_running"
  | "parts_ready"
  | "return_scheduled"
  | "completed"
  | "cancelled";

export type JobVisitKind = "diagnose" | "repair" | "follow_up";

export type JobVisitOutcome =
  | "parts_needed"
  | "repaired"
  | "cancelled"
  | null;

/** One stretch of visit-clock time. toMs is null while the stretch is open. */
export type VisitStretch = {
  id: string;
  memberId: string | null;
  fromMs: number;
  toMs: number | null;
};

export type JobVisit = {
  /** 1-based slot index; v1 supports up to 5. */
  index: number;
  kind: JobVisitKind;
  status: JobStatus;
  date: string;
  startTime: string;
  durationMinutes: number;
  completedAt: string | null;
  outcome: JobVisitOutcome;
  notes: string;
  invoiceId: string | null;
  /** Work stretches on this visit, measured on the visit clock. */
  stretches?: VisitStretch[];
  /** Kept from this visit once a later visit is scheduled. */
  onSiteMs?: number;
  beforePhotos?: VisitPhotoStub[];
  afterPhotos?: VisitPhotoStub[];
  customerReportNotes?: string;
  /** Job price book lines billed when this visit was left. */
  bookLineIds?: string[];
  /** Visit 1 bills only its diagnostic; the fixed price waits for the return visit. */
  diagnosticOnly?: boolean;
  /** Answers from this visit, kept once a later visit is scheduled. */
  attachedChecklists?: JobChecklistAttachment[];
};

export const MAX_JOB_VISITS = 5;

export const WORK_ORDER_PHASE_LABELS: Record<WorkOrderPhase, string> = {
  open: "Open",
  parts_running: "Parts running",
  parts_ready: "Parts ready",
  return_scheduled: "Return scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
};

export type Job = {
  id: string;
  /** Service job vs non-service route stop (lunch, yard, dump). */
  kind: JobKind;
  title: string;
  /** Service / work description shown on the board. */
  service: string;
  customerId: string | null;
  siteId: string | null;
  /** Freeform address for non-service stops (or override). */
  address: string;
  crewId: string | null;
  /** Primary assigned tech; optional when only a crew is set. */
  assigneeId: string | null;
  /** Calendar day in the shop's time zone — YYYY-MM-DD. */
  date: string;
  /** Local wall time HH:mm. */
  startTime: string;
  /** Estimated duration minutes. */
  durationMinutes: number;
  status: JobStatus;
  priority: JobPriority;
  recurrence: RecurrenceKind;
  /**
   * Shared id for a recurring series. Anchor visit usually has
   * `seriesId === id`; generated siblings share the same value.
   */
  seriesId: string | null;
  /** Inclusive end date for generated upcoming visits (YYYY-MM-DD). */
  recurrenceEndDate: string | null;
  /** Invoice after each visit vs office drafts AR manually. */
  visitBillingMode: VisitBillingMode;
  /** Manual stop order within the day (lower = earlier). */
  sortOrder: number;
  /** Drive-time estimate minutes — filled by optimize when available. */
  driveMinutes: number | null;
  /**
   * Live En route ETA minutes from tech browser geolocation → Routes.
   * Cleared when status leaves en_route.
   */
  liveEtaMinutes: number | null;
  /** ISO timestamp of last live ETA refresh. */
  liveEtaUpdatedAt: string | null;
  /** ok when Routes returned an ETA; unavailable when geo/key/HTTPS fails. */
  liveEtaStatus: "ok" | "unavailable" | null;
  /** Job pin for day/dispatch map (from site / Places). */
  lat: number | null;
  lng: number | null;
  /** Optional price for week revenue strip / flat package total. */
  priceCents: number | null;
  /**
   * Retention withheld on this job's invoices, in basis points. 0 = off.
   * Office sets this; later changes do not rewrite invoices already created.
   */
  retentionBps: number;
  /** Flat rate bills book/fixed price; T&M bills visit labor + charges. */
  billingType: JobBillingType;
  /** Price book items snapped onto this job. */
  priceBookLines: JobPriceBookLine[];
  onDemand: boolean;
  /** Prior date when status is rescheduled. */
  rescheduledFrom: string | null;
  notes: string;
  internalNotes: string;
  /** Access / arrival notes copied or overridden from site. */
  accessNotes: string;
  /** Visit started (ISO) — segment clock for ON SITE timer. */
  startedAt: string | null;
  /** When paused — ON SITE clock frozen. */
  pausedAt: string | null;
  /** Accumulated on-site ms from prior Working segments. */
  onSiteAccumulatedMs: number;
  /** Crew-only visit pad (Complete modal private notes). */
  visitNotes: string;
  /** Customer-facing service report notes. */
  customerReportNotes: string;
  /** Legacy ad-hoc checkbox rows (Before/After stubs). */
  checklistItems: VisitChecklistItem[];
  /** Template instances snapped onto this visit (answers). */
  attachedChecklists: JobChecklistAttachment[];
  /** Shop-defined custom field values keyed by definition id. */
  customFieldValues?: CustomFieldValues;
  charges: VisitCharge[];
  beforePhotos: VisitPhotoStub[];
  afterPhotos: VisitPhotoStub[];
  /** Linked invoice when Completing a visit created/opened AR. */
  invoiceId: string | null;
  /**
   * Set when a tech completes an overage visit. Office drafts the invoice
   * later; techs cannot insert invoices.
   */
  overageInvoicePending?: boolean;
  completedAt: string | null;
  /** WO phase across multi-visit parts loop (not day-of visit status). */
  workOrderPhase: WorkOrderPhase;
  /** Active visit slot (1–5). */
  currentVisitIndex: number;
  /** Visit history / slots on this same WO. */
  visits: JobVisit[];
  /** Active parts request id when diagnose needs parts. */
  partsRequestId: string | null;
  /** Quote auto-created from parts request (must be accepted before return). */
  partsQuoteId: string | null;
  /** Tech diagnose notes captured with parts request. */
  diagnoseNotes: string;
  /** Job activity, including approved change orders. */
  activity?: { id: string; at: string; label: string }[];
  createdAt: string;
  updatedAt: string;
};

export type ScheduleState = {
  jobs: Job[];
  updatedAt: string | null;
};

export type ScheduleView = "day" | "week" | "month" | "dispatch";

export type ScheduleFilter =
  | "scheduled"
  | "en_route"
  | "in_progress"
  | "paused"
  | "done"
  | "cancelled"
  | "rescheduled"
  | "unassigned"
  | "high_priority"
  | "overdue"
  | "on_demand"
  | "residential"
  | "commercial"
  | "flat_rate"
  | "time_and_materials";

export const SCHEDULE_STORAGE_KEY = "proflow.schedule.v4";
export const SCHEDULE_STORAGE_KEY_LEGACY = "proflow.schedule.v3";
export const SCHEDULE_STORAGE_KEY_LEGACY_V1 = "proflow.schedule.v2";
export const SCHEDULE_STORAGE_KEY_LEGACY_V0 = "proflow.schedule.v1";
/** The shop's time zone from Settings. */
export function scheduleTimeZone(): string {
  const ws = getWorkspaceState();
  return (ws.ready && ws.settings?.timezone) || "America/Los_Angeles";
}

/** Day-of Dispatch board densify (Dec 4) — upserted into already-seeded orgs. */
export const DAY_OF_BOARD_SEED_IDS = [
  "job-thu-ortiz",
  "job-thu-chen-mow",
  "job-thu-pool-hvac",
  "job-thu-solo-casey",
  "job-thu-nguyen-walk",
  "job-thu-working-priya",
] as const;

export const STATUS_LABELS: Record<JobStatus, string> = {
  scheduled: "Scheduled",
  en_route: "En route",
  in_progress: "Working",
  paused: "Paused",
  done: "Done",
  cancelled: "Cancelled",
  rescheduled: "Rescheduled",
};

export const PRIORITY_LABELS: Record<JobPriority, string> = {
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const RECURRENCE_LABELS: Record<RecurrenceKind, string> = {
  one_off: "One-off",
  weekly: "Weekly",
  biweekly: "Biweekly",
  monthly: "Monthly",
  on_demand: "On demand",
};

export const VISIT_BILLING_MODE_LABELS: Record<VisitBillingMode, string> = {
  per_visit: "Invoice after each visit",
  manual: "Office invoices manually",
};

/** Approximate Bay Area pins for day map (site id → lat/lng). */
export const SITE_COORDS: Record<string, { lat: number; lng: number }> = {
  "site-chen-1": { lat: 37.7649, lng: -122.4218 },
  "site-chen-2": { lat: 37.7565, lng: -122.4182 },
  "site-ortiz-1": { lat: 37.8271, lng: -122.2668 },
  "site-ortiz-2": { lat: 37.8032, lng: -122.2712 },
  "site-ortiz-3": { lat: 37.8066, lng: -122.259 },
  "site-nguyen-1": { lat: 37.4529, lng: -122.1817 },
  "site-nguyen-2": { lat: 37.4852, lng: -122.2364 },
};

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createJobId(): string {
  return id("job");
}

export function todayIsoDate(timeZone = scheduleTimeZone()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function startOfWeekIso(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = date.getUTCDay(); // 0 Sun
  const delta = dow === 0 ? -6 : 1 - dow; // Monday start
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function weekDates(isoDate: string): string[] {
  const start = startOfWeekIso(isoDate);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
}

export function formatDayHeading(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

export function formatDayShort(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

export function formatTime(hhmm: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || "—";
  const [h, min] = hhmm.split(":").map(Number);
  const date = new Date(Date.UTC(2000, 0, 1, h, min));
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(date);
}

export function endTime(startTime: string, durationMinutes: number): string {
  if (!/^\d{2}:\d{2}$/.test(startTime)) return "";
  const [h, min] = startTime.split(":").map(Number);
  const total = h * 60 + min + Math.max(0, durationMinutes || 0);
  const eh = Math.floor(total / 60) % 24;
  const em = total % 60;
  return `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
}

export function formatDuration(minutes: number): string {
  if (!minutes || minutes < 0) return "—";
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Board / visit label for live En route ETA. */
export function formatLiveEta(job: Pick<
  Job,
  "status" | "liveEtaMinutes" | "liveEtaStatus" | "liveEtaUpdatedAt"
>): string | null {
  if (job.status !== "en_route") return null;
  if (job.liveEtaStatus === "unavailable") return "location unavailable";
  if (
    job.liveEtaStatus === "ok" &&
    typeof job.liveEtaMinutes === "number" &&
    Number.isFinite(job.liveEtaMinutes)
  ) {
    const mins = Math.max(0, Math.round(job.liveEtaMinutes));
    return mins <= 0 ? "ETA now" : `ETA ${mins} min`;
  }
  return "ETA updating…";
}

export function mapsUrlForSite(site: Site | null | undefined): string | null {
  if (!site) return null;
  const q = [site.line1, site.line2, site.city, site.state, site.zip]
    .filter(Boolean)
    .join(", ");
  if (!q.trim()) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function defaultVisitChecklist(): VisitChecklistItem[] {
  return [
    { id: "check-before", label: "Before photos", done: false },
    { id: "check-after", label: "After photos", done: false },
  ];
}

export function emptyJob(partial?: Partial<Job>): Job {
  const now = new Date().toISOString();
  const date = partial?.date ?? todayIsoDate();
  const startTime = partial?.startTime ?? "09:00";
  const durationMinutes = partial?.durationMinutes ?? 60;
  const status = partial?.status ?? "scheduled";
  const base: Job = {
    id: createJobId(),
    kind: "job",
    title: "",
    service: "",
    customerId: null,
    siteId: null,
    address: "",
    crewId: null,
    assigneeId: null,
    date,
    startTime,
    durationMinutes,
    status,
    priority: "normal",
    recurrence: "one_off",
    seriesId: null,
    recurrenceEndDate: null,
    visitBillingMode: "per_visit",
    sortOrder: 100,
    driveMinutes: null,
    liveEtaMinutes: null,
    liveEtaUpdatedAt: null,
    liveEtaStatus: null,
    lat: null,
    lng: null,
    priceCents: null,
    retentionBps: 0,
    billingType: "time_and_materials",
    priceBookLines: [],
    onDemand: false,
    rescheduledFrom: null,
    notes: "",
    internalNotes: "",
    accessNotes: "",
    startedAt: null,
    pausedAt: null,
    onSiteAccumulatedMs: 0,
    visitNotes: "",
    customerReportNotes: "",
    checklistItems: defaultVisitChecklist(),
    attachedChecklists: [],
    customFieldValues: {},
    charges: [],
    beforePhotos: [],
    afterPhotos: [],
    invoiceId: null,
    overageInvoicePending: false,
    completedAt: null,
    workOrderPhase: "open",
    currentVisitIndex: 1,
    visits: [],
    partsRequestId: null,
    partsQuoteId: null,
    diagnoseNotes: "",
    activity: [],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
  return ensureJobVisits(base);
}

/** Ensure Visit 1 exists from the job's current appointment fields. */
export function ensureJobVisits(job: Job): Job {
  if (job.kind !== "job") {
    return {
      ...job,
      visits: job.visits?.length ? job.visits : [],
      currentVisitIndex: job.currentVisitIndex || 1,
      workOrderPhase: job.workOrderPhase || "open",
      partsRequestId: job.partsRequestId ?? null,
      partsQuoteId: job.partsQuoteId ?? null,
      diagnoseNotes: job.diagnoseNotes ?? "",
    };
  }
  const visits = Array.isArray(job.visits)
    ? job.visits.map((visit) => ({
        ...visit,
        stretches: Array.isArray(visit.stretches)
          ? visit.stretches.map((stretch) => ({ ...stretch }))
          : visit.stretches,
      }))
    : [];
  if (!visits.length) {
    visits.push({
      index: 1,
      kind: "diagnose",
      status: job.status,
      date: job.date,
      startTime: job.startTime,
      durationMinutes: job.durationMinutes,
      completedAt: job.completedAt,
      outcome: job.status === "done" ? "repaired" : null,
      notes: "",
      invoiceId: job.invoiceId,
      stretches: [],
    });
  } else {
    const idx = Math.max(1, Math.min(MAX_JOB_VISITS, job.currentVisitIndex || 1));
    const active = visits.find((v) => v.index === idx);
    if (active) {
      active.status = job.status;
      active.date = job.date;
      active.startTime = job.startTime;
      active.durationMinutes = job.durationMinutes;
      if (job.completedAt) active.completedAt = job.completedAt;
      if (job.invoiceId) active.invoiceId = job.invoiceId;
    }
  }
  return {
    ...job,
    visits,
    currentVisitIndex: job.currentVisitIndex || 1,
    workOrderPhase: job.workOrderPhase || "open",
    partsRequestId: job.partsRequestId ?? null,
    partsQuoteId: job.partsQuoteId ?? null,
    diagnoseNotes: job.diagnoseNotes ?? "",
  };
}

export function setWorkOrderPhase(
  jobId: string,
  phase: WorkOrderPhase,
): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    return ensureJobVisits({
      ...job,
      workOrderPhase: phase,
      updatedAt: nowIso,
    });
  });
  return writeStorage({ ...state, jobs });
}

/**
 * Close the active visit as diagnose / parts_needed.
 * Keeps the WO open (phase parts_running); Visit 1 may already have a diag invoice.
 */
export function closeVisitPartsNeeded(
  jobId: string,
  opts?: {
    visitNotes?: string;
    customerReportNotes?: string;
    diagnoseNotes?: string;
    diagnosticOnly?: boolean;
  },
): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    const withVisits = ensureJobVisits(job);
    const elapsed = onSiteElapsedMs(withVisits, Date.now());
    const visits = withVisits.visits.map((visit) =>
      visit.index === (withVisits.currentVisitIndex || 1)
        ? {
            ...visit,
            status: "done" as JobStatus,
            completedAt: nowIso,
            outcome: "parts_needed" as const,
            notes: opts?.diagnoseNotes || opts?.visitNotes || visit.notes,
            invoiceId: withVisits.invoiceId,
            ...(opts?.diagnosticOnly ? { diagnosticOnly: true } : {}),
          }
        : visit,
    );
    return closeOpenVisitStretch({
      ...withVisits,
      status: "done" as JobStatus,
      onSiteAccumulatedMs: elapsed,
      pausedAt: null,
      completedAt: nowIso,
      visitNotes:
        opts?.visitNotes !== undefined ? opts.visitNotes : withVisits.visitNotes,
      customerReportNotes:
        opts?.customerReportNotes !== undefined
          ? opts.customerReportNotes
          : withVisits.customerReportNotes,
      diagnoseNotes:
        opts?.diagnoseNotes !== undefined
          ? opts.diagnoseNotes
          : withVisits.diagnoseNotes,
      workOrderPhase: "parts_running" as WorkOrderPhase,
      visits,
      updatedAt: nowIso,
    }, elapsed);
  });
  const next = writeStorage({ ...state, jobs });
  syncVisitTimesheet(jobId);
  return next;
}

/** Link an invoice onto a visit slot (Visit 1 diagnostic, etc.). */
export function linkVisitInvoice(
  jobId: string,
  visitIndex: number,
  invoiceId: string | null,
): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    const withVisits = ensureJobVisits(job);
    const visits = withVisits.visits.map((visit) =>
      visit.index === visitIndex
        ? { ...visit, invoiceId }
        : visit,
    );
    return ensureJobVisits({
      ...withVisits,
      visits,
      invoiceId:
        visitIndex === (withVisits.currentVisitIndex || 1)
          ? invoiceId
          : withVisits.invoiceId,
      updatedAt: nowIso,
    });
  });
  return writeStorage({ ...state, jobs });
}

/** A return visit is on the board and has not been finished or cancelled. */
export function hasWaitingReturnVisit(job: Job): boolean {
  const current = job.currentVisitIndex || 1;
  const waiting = (status: JobStatus) => status !== "done" && status !== "cancelled";
  if (current > 1 && waiting(job.status)) return true;
  return (job.visits || []).some((v) => v.index > current && waiting(v.status));
}

export const WAITING_RETURN_VISIT_REASON = "A return visit is already scheduled";

/** Schedule Visit 2+ on the same WO after parts ready + quote accepted. */
export function scheduleReturnVisitOnJob(opts: {
  jobId: string;
  date: string;
  startTime: string;
  durationMinutes?: number;
  assigneeId?: string | null;
}): { ok: true; job: Job } | { ok: false; reason: string } {
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === opts.jobId);
  if (!job) return { ok: false, reason: "Job not found" };
  const withVisits = ensureJobVisits(job);
  if (hasWaitingReturnVisit(withVisits)) {
    return { ok: false, reason: WAITING_RETURN_VISIT_REASON };
  }
  if (getWorkspaceState().orgId && jobHasLocalVisitPhotos(withVisits)) {
    const fieldTech = isFieldTech(getWorkspaceState().membershipRole);
    if (!fieldTech) retryLocalVisitPhotoUploads(withVisits.id);
    return {
      ok: false,
      reason: fieldTech
        ? "A photo is still uploading. Try again in a moment, or reload the page if it doesn't finish."
        : "A photo is still uploading. Try again in a moment.",
    };
  }
  const nextIndex = Math.min(
    MAX_JOB_VISITS,
    (withVisits.currentVisitIndex || 1) + 1,
  );
  if (nextIndex > MAX_JOB_VISITS) {
    return { ok: false, reason: "Max visit slots (5) reached" };
  }
  if (withVisits.visits.some((v) => v.index === nextIndex && v.status !== "cancelled")) {
    // Re-schedule existing return slot.
  }
  const nowIso = new Date().toISOString();
  const duration = opts.durationMinutes ?? 90;
  const newVisit: JobVisit = {
    index: nextIndex,
    kind: nextIndex === 2 ? "repair" : "follow_up",
    status: "scheduled",
    date: opts.date,
    startTime: opts.startTime,
    durationMinutes: duration,
    completedAt: null,
    outcome: null,
    notes: "",
    invoiceId: null,
    stretches: [],
  };
  const currentIndex = withVisits.currentVisitIndex || 1;
  const { invoices } = getWorkspaceState();
  const linked = invoices.find((item) => item.id === withVisits.invoiceId);
  const billed = Boolean(withVisits.invoiceId) && linked?.status !== "void";
  const recorded = billed && linked && billedJobItemsOf(linked)
    ? billedJobItemsForJob(invoices, withVisits.id)
    : null;
  // Without the invoice loaded, the database drops the billed charges.
  const charges = !billed || !linked
    ? withVisits.charges || []
    : recorded
      ? (withVisits.charges || []).filter((c) => !recorded.has(`charge:${c.id}`))
      : [];
  const visits = [
    ...withVisits.visits
      .filter((v) => v.index !== nextIndex)
      .map((v) =>
        v.index === currentIndex
          ? {
              ...v,
              invoiceId: billed ? withVisits.invoiceId : null,
              onSiteMs: onSiteElapsedMs(withVisits, Date.now()),
              beforePhotos: withVisits.beforePhotos || [],
              afterPhotos: withVisits.afterPhotos || [],
              customerReportNotes: withVisits.customerReportNotes || "",
              bookLineIds: (withVisits.priceBookLines || [])
                .map((line) => line.id)
                .filter((id) => !recorded || recorded.has(`book:${id}`)),
              attachedChecklists: (withVisits.attachedChecklists || []).map(
                (att) => ({
                  ...att,
                  items: att.items.map((item) => ({ ...item })),
                }),
              ),
            }
          : v,
      ),
    newVisit,
  ].sort((a, b) => a.index - b.index);

  const nextJob: Job = {
    ...withVisits,
    date: opts.date,
    startTime: opts.startTime,
    durationMinutes: duration,
    status: "scheduled",
    assigneeId:
      opts.assigneeId !== undefined ? opts.assigneeId : withVisits.assigneeId,
    sortOrder: sortOrderForStartTime(
      opts.date,
      opts.startTime,
      withVisits.id,
      state.jobs,
    ),
    startedAt: null,
    pausedAt: null,
    onSiteAccumulatedMs: 0,
    completedAt: null,
    invoiceId: null,
    checklistItems: defaultVisitChecklist(),
    attachedChecklists: (withVisits.attachedChecklists || []).map((att) => ({
      ...att,
      items: att.items.map((item) => ({
        ...item,
        checked: false,
        numberValue: null,
        textValue: "",
      })),
    })),
    charges,
    beforePhotos: [],
    afterPhotos: [],
    visitNotes: "",
    customerReportNotes: "",
    currentVisitIndex: nextIndex,
    workOrderPhase: "return_scheduled",
    visits,
    updatedAt: nowIso,
  };
  writeStorage({
    ...state,
    jobs: state.jobs.map((item) => (item.id === nextJob.id ? nextJob : item)),
  });
  return { ok: true, job: nextJob };
}

const seedAt = "2026-12-02T18:00:00.000Z";

function jobSeed(
  partial: Partial<Job> & Pick<Job, "id" | "title" | "date" | "startTime">,
): Job {
  const base = emptyJob({
    kind: "job",
    onDemand: false,
    rescheduledFrom: null,
    address: "",
    lat: null,
    lng: null,
    priceCents: null,
    createdAt: seedAt,
    updatedAt: seedAt,
    completedAt: null,
    ...partial,
  });
  if (base.siteId && (base.lat == null || base.lng == null)) {
    const coords = SITE_COORDS[base.siteId];
    if (coords) {
      base.lat = coords.lat;
      base.lng = coords.lng;
    }
  }
  return base;
}

/** Dense seed covering day board + week — linked to Customers + Team seeds. */
export const DEFAULT_JOBS: Job[] = [
  jobSeed({
    id: "job-chen-mow",
    title: "RTU filter + belt PM",
    priceCents: 12500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-02",
    startTime: "08:00",
    durationMinutes: 75,
    status: "en_route",
    priority: "normal",
    recurrence: "weekly",
    sortOrder: 10,
    driveMinutes: 18,
    notes: "Morning window before tenants open.",
    internalNotes: "Bring MERV-13 filters + belt kit for RTU-2.",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
  }),
  jobSeed({
    id: "job-ortiz-telegraph",
    title: "Chiller plant quarterly PM",
    priceCents: 42400,
    billingType: "flat_rate",
    priceBookLines: [
      {
        id: "pbl-ortiz-pkg",
        priceBookItemId: "pbi-flat-repair",
        name: "Flat-rate repair package",
        description: "Quoted repair package — labor + common parts included.",
        quantity: 1,
        unitCents: 34900,
        itemType: "labor",
      },
      {
        id: "pbl-ortiz-after",
        priceBookItemId: "pbi-after-hours",
        name: "After-hours surcharge",
        description: "Flat add-on for nights / weekends / holidays.",
        quantity: 1,
        unitCents: 7500,
        itemType: "other",
      },
    ],
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-02",
    startTime: "09:30",
    durationMinutes: 120,
    status: "scheduled",
    priority: "high",
    recurrence: "biweekly",
    sortOrder: 20,
    driveMinutes: 22,
    notes: "After-hours mech-room code on file.",
    internalNotes: "Diego wants photo proof of condenser approach. Flat-rate book package.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-ortiz-broadway",
    title: "Broadway RTU bank service",
    priceCents: 26000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-diego",
    date: "2026-12-02",
    startTime: "13:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 30,
    driveMinutes: 14,
    notes: "Rooftop only — dock hours 7a–3p.",
    internalNotes: "",
    accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
  }),
  jobSeed({
    id: "job-unassigned-estimate",
    title: "VAV rebalance estimate",
    priceCents: 0,
    service: "Assessment",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-02",
    startTime: "15:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 40,
    driveMinutes: null,
    notes: "Came in through contact form. Avoid clinic open hours.",
    internalNotes: "Needs crew assign before tomorrow.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-chen-done",
    title: "Split-system diagnostic",
    priceCents: 14000,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-01",
    startTime: "10:00",
    durationMinutes: 45,
    status: "done",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 16,
    notes: "Suite 200 short-cycling — suspect capacitor.",
    internalNotes: "Order 45/5 dual run cap + contactor if scorched.",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
    onSiteAccumulatedMs: 45 * 60 * 1000,
    charges: [
      {
        id: "chg-chen-valve",
        label: "Dual run capacitor",
        amountCents: 4500,
        kind: "charge",
        priceBookItemId: null,
      },
    ],
    customerReportNotes: "Split-system diagnostic completed Dec 1.",
    visitNotes: "Order capacitor — Suite 200 short-cycle.",
    invoiceId: "inv-chen-320",
    completedAt: "2026-12-01T19:20:00.000Z",
  }),
  jobSeed({
    id: "job-north-pm",
    title: "PM round — East Bay plant",
    priceCents: 62000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-03",
    startTime: "07:45",
    durationMinutes: 180,
    status: "scheduled",
    priority: "normal",
    recurrence: "monthly",
    sortOrder: 10,
    driveMinutes: 25,
    notes: "Full plant walk + punch list.",
    internalNotes: "Pair with Jordan if after-hours BAS alarms.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-bay-clinic",
    title: "Menlo plant walkthrough",
    priceCents: 35000,
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: "crew-bay",
    assigneeId: "mem-sam",
    date: "2026-12-03",
    startTime: "11:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 35,
    notes: "Scope VAV rebalance + OR pressurization quote.",
    internalNotes: "Bring manometer + TAB hood.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-swing-chen",
    title: "After-hours thermostat batch",
    priceCents: 8500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-03",
    startTime: "16:30",
    durationMinutes: 45,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 30,
    driveMinutes: 20,
    notes: "Property manager asked for Wi‑Fi thermostat swap before Monday open.",
    internalNotes: "",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
  }),
  jobSeed({
    id: "job-thu-ortiz",
    title: "Broadway RTU alarm triage",
    priceCents: 16000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-04",
    startTime: "08:30",
    durationMinutes: 60,
    status: "en_route",
    priority: "normal",
    recurrence: "weekly",
    sortOrder: 10,
    driveMinutes: 12,
    notes: "",
    internalNotes: "Day-of board seed — already en route.",
    accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
  }),
  jobSeed({
    id: "job-thu-chen-mow",
    title: "RTU filter + belt PM",
    priceCents: 12500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-04",
    startTime: "09:00",
    durationMinutes: 75,
    status: "scheduled",
    priority: "normal",
    recurrence: "weekly",
    sortOrder: 20,
    driveMinutes: 18,
    notes: "Morning window before tenants open.",
    internalNotes: "Day-of board — East Bay Plant.",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
  }),
  jobSeed({
    id: "job-thu-pool-hvac",
    title: "Lobby HVAC triage",
    priceCents: 28000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-04",
    startTime: "10:30",
    durationMinutes: 90,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 30,
    driveMinutes: null,
    notes: "Waiting in unassigned pool — assign before noon.",
    internalNotes: "Day-of board unassigned seed.",
    accessNotes: "Lobby after 6pm — code 4421#",
    attachedChecklists: [
      snapshotAttachment(DEFAULT_CHECKLIST_TEMPLATES[0]!),
      snapshotAttachment(DEFAULT_CHECKLIST_TEMPLATES[1]!),
    ],
  }),
  jobSeed({
    id: "job-thu-solo-casey",
    title: "Thermostat swap",
    priceCents: 14500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: null,
    assigneeId: "mem-casey",
    date: "2026-12-04",
    startTime: "11:00",
    durationMinutes: 45,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 35,
    driveMinutes: 16,
    notes: "Solo lane — Casey.",
    internalNotes: "Day-of board solo seed.",
    accessNotes: "After-hours key box #412. Quiet tools until 5p.",
  }),
  jobSeed({
    id: "job-thu-nguyen-walk",
    title: "Clinic punch list — VAV",
    priceCents: 32000,
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: "crew-bay",
    assigneeId: "mem-diego",
    date: "2026-12-04",
    startTime: "13:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 40,
    driveMinutes: 35,
    notes: "Afternoon Peninsula RTU stop.",
    internalNotes: "Day-of board seed.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-thu-working-priya",
    title: "VAV box actuator replace",
    priceCents: 19500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-04",
    startTime: "08:00",
    durationMinutes: 60,
    status: "in_progress",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 5,
    driveMinutes: 20,
    startedAt: "2026-12-04T16:05:00.000Z",
    onSiteAccumulatedMs: 0,
    notes: "Floor 3 VAV stuck closed — live Working demo on day-of board.",
    internalNotes: "Day-of board in_progress seed.",
    accessNotes: "After-hours key box #412. Quiet tools until 5p.",
  }),
  jobSeed({
    id: "job-fri-unassigned",
    title: "Emergency HVAC triage",
    priceCents: 42000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: null,
    assigneeId: "mem-jordan",
    date: "2026-12-05",
    startTime: "07:00",
    durationMinutes: 120,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: null,
    notes: "Rooftop unit alarm overnight.",
    internalNotes: "Needs Peninsula RTU crew once on site.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-cancelled-demo",
    title: "Cancelled economizer demo",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-02",
    startTime: "17:00",
    durationMinutes: 60,
    status: "cancelled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 90,
    driveMinutes: 18,
    priceCents: 18000,
    notes: "Customer asked to cancel — keep for history.",
    internalNotes: "Do not invoice.",
    accessNotes: "",
  }),
  jobSeed({
    id: "job-resched-chen",
    title: "Thermostat install (moved)",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-02",
    startTime: "11:00",
    durationMinutes: 60,
    status: "rescheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 25,
    driveMinutes: 18,
    priceCents: 9500,
    rescheduledFrom: "2026-11-28",
    notes: "Moved from Fri Nov 28 — parts delay.",
    internalNotes: "",
    accessNotes: "",
  }),
  jobSeed({
    id: "stop-lunch-bay",
    kind: "stop",
    title: "Lunch break",
    service: "",
    customerId: null,
    siteId: null,
    address: "88 Pier Ave, San Francisco, CA 94111",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-02",
    startTime: "12:00",
    durationMinutes: 30,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 28,
    driveMinutes: 0,
    lat: 37.7955,
    lng: -122.3937,
    priceCents: null,
    notes: "Non-service stop",
    internalNotes: "",
    accessNotes: "",
  }),
  jobSeed({
    id: "job-ondemand-snow",
    title: "On-demand no-cool callout",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: null,
    assigneeId: null,
    date: "2026-12-02",
    startTime: "06:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "urgent",
    recurrence: "on_demand",
    sortOrder: 5,
    driveMinutes: null,
    priceCents: 32000,
    onDemand: true,
    notes: "Waiting for Dispatch — after-hours no-cool.",
    internalNotes: "On-demand frequency; pick up in Dispatch modal.",
    accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
  }),
  jobSeed({
    id: "job-sat-chen",
    title: "Saturday filter top-off",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-06",
    startTime: "09:00",
    durationMinutes: 45,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 18,
    priceCents: 7500,
    notes: "",
    internalNotes: "",
    accessNotes: "",
  }),
  // Assessment stop (Visit property) — mirrors Muse Dec 3 sample
  jobSeed({
    id: "job-asm-nguyen-onsite",
    kind: "assessment",
    title: "Assessment",
    service: "Assessment",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-2",
    crewId: "crew-bay",
    assigneeId: "mem-sam",
    date: "2026-12-03",
    startTime: "09:00",
    durationMinutes: 30,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 5,
    driveMinutes: 28,
    priceCents: null,
    notes: "On-site visit before pricing VAV rebalance.",
    internalNotes: "Seeded from Visit property densify.",
    accessNotes: "Check in at facilities desk.",
  }),
  // Second on-demand for Dispatch multi-select demo
  jobSeed({
    id: "job-ondemand-gutter",
    title: "Storm drain pan overflow",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: null,
    assigneeId: null,
    date: "2026-12-02",
    startTime: "06:30",
    durationMinutes: 60,
    status: "scheduled",
    priority: "high",
    recurrence: "on_demand",
    sortOrder: 6,
    driveMinutes: null,
    priceCents: 18500,
    onDemand: true,
    notes: "Callback after overnight overflow — waiting on Dispatch.",
    internalNotes: "Second on-demand seed for Dispatch pool.",
    accessNotes: "After-hours key box #412. Quiet tools until 5p.",
  }),
  // Muse-parity Mon–Fri Dec 7–11 · 2 stops/day (Insights week pulse)
  jobSeed({
    id: "job-muse-mon-a",
    title: "Chiller winterization check",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-07",
    startTime: "09:00",
    durationMinutes: 90,
    status: "done",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 18,
    priceCents: 21000,
    notes: "",
    internalNotes: "Completed Mon — glycol + heaters ok.",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
    onSiteAccumulatedMs: 95 * 60 * 1000,
    invoiceId: "inv-chen-321",
    completedAt: "2026-12-07T18:40:00.000Z",
  }),
  jobSeed({
    id: "job-muse-mon-b",
    title: "HVAC tune-up",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-07",
    startTime: "12:00",
    durationMinutes: 60,
    status: "done",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 22,
    priceCents: 18500,
    notes: "",
    internalNotes: "Belt + filters — ready to invoice.",
    accessNotes: "Lobby after 6pm — code 4421#",
    onSiteAccumulatedMs: 70 * 60 * 1000,
    invoiceId: "inv-ortiz-322",
    completedAt: "2026-12-07T21:05:00.000Z",
    attachedChecklists: [
      snapshotAttachment(DEFAULT_CHECKLIST_TEMPLATES[0]!),
      snapshotAttachment(DEFAULT_CHECKLIST_TEMPLATES[2]!),
    ],
  }),
  jobSeed({
    id: "job-muse-tue-a",
    title: "Packaged RTU coil clean",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-08",
    startTime: "08:30",
    durationMinutes: 75,
    status: "in_progress",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 14,
    priceCents: 24000,
    notes: "",
    internalNotes: "From quote #1040 — invoice inv-ortiz-319",
    invoiceId: "inv-ortiz-319",
    onSiteAccumulatedMs: 40 * 60 * 1000,
    accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
  }),
  jobSeed({
    id: "job-muse-tue-b",
    title: "Rooftop curb seal check",
    service: "Assessment",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-08",
    startTime: "11:00",
    durationMinutes: 45,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 35,
    priceCents: 0,
    notes: "Follow-up after photo ask — curb flashings. Needs crew.",
    internalNotes: "Unassigned on purpose for Insights attention demo.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-muse-wed-a",
    title: "Lobby VAV commissioning",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-09",
    startTime: "09:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "biweekly",
    sortOrder: 10,
    driveMinutes: 25,
    priceCents: 28000,
    notes: "",
    internalNotes: "",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-muse-wed-b",
    title: "Suite thermostat swap",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-09",
    startTime: "13:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 18,
    priceCents: 12500,
    notes: "",
    internalNotes: "",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
  }),
  jobSeed({
    id: "job-muse-thu-a",
    title: "Retail RTU filter run",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-sam",
    date: "2026-12-10",
    startTime: "08:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "weekly",
    sortOrder: 10,
    driveMinutes: 12,
    priceCents: 16000,
    notes: "",
    internalNotes: "",
    accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
  }),
  jobSeed({
    id: "job-muse-thu-b",
    title: "VAV box actuator replace",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-10",
    startTime: "10:30",
    durationMinutes: 75,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 20,
    priceCents: 19500,
    notes: "VAV actuator from earlier punch list.",
    internalNotes: "",
    accessNotes: "After-hours key box #412. Quiet tools until 5p.",
  }),
  jobSeed({
    id: "job-muse-fri-a",
    title: "Clinic punch list — VAV",
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-11",
    startTime: "09:30",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 35,
    priceCents: 35000,
    notes: "",
    internalNotes: "",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-muse-fri-b",
    title: "After-hours thermostat batch",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-11",
    startTime: "15:30",
    durationMinutes: 45,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 18,
    priceCents: 8500,
    notes: "",
    internalNotes: "",
    accessNotes: "Roof hatch badge required. Freight elevator after 7a.",
  }),
  // —— Dispatch shell densify (Dec 3): unassigned pool, solo lanes, conflicts ——
  jobSeed({
    id: "job-pool-lobby-glass",
    title: "Lobby AHU callback",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-03",
    startTime: "10:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 40,
    driveMinutes: null,
    priceCents: 22000,
    notes: "Waiting in unassigned pool — assign crew or solo tech.",
    internalNotes: "Dispatch shell seed.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-pool-panel-check",
    title: "RTU disconnect / panel check",
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-03",
    startTime: "13:30",
    durationMinutes: 75,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 50,
    driveMinutes: null,
    priceCents: 28000,
    notes: "Unassigned — good solo-tech candidate (Nova).",
    internalNotes: "Dispatch shell seed.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-solo-casey-rtu",
    title: "RTU filter swap",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-3",
    crewId: null,
    assigneeId: "mem-casey",
    date: "2026-12-03",
    startTime: "08:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 12,
    driveMinutes: 20,
    priceCents: 19500,
    notes: "Solo lane — Casey.",
    internalNotes: "Dispatch shell solo seed.",
    accessNotes: "",
  }),
  jobSeed({
    id: "job-solo-casey-overlap",
    title: "Emergency thermostat swap",
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: null,
    assigneeId: "mem-casey",
    date: "2026-12-03",
    startTime: "09:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 14,
    driveMinutes: 18,
    priceCents: 16000,
    notes: "Overlaps Casey RTU — conflict warning demo.",
    internalNotes: "Intentional overlap for Dispatch conflict chip.",
    accessNotes: "After-hours key box #412. Quiet tools until 5p.",
  }),
  jobSeed({
    id: "job-solo-nova-panel",
    title: "Controls panel label audit",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: null,
    assigneeId: "mem-nova",
    date: "2026-12-03",
    startTime: "11:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 22,
    driveMinutes: 16,
    priceCents: 18000,
    notes: "Solo lane — Nova.",
    internalNotes: "Dispatch shell solo seed.",
    accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
  }),
  jobSeed({
    id: "job-solo-theo-open",
    title: "Condensate drain clear",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: null,
    assigneeId: "mem-theo",
    date: "2026-12-03",
    startTime: "14:00",
    durationMinutes: 45,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 35,
    driveMinutes: 22,
    priceCents: 14000,
    notes: "Solo lane — Theo.",
    internalNotes: "Dispatch shell solo seed.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-north-conflict",
    title: "Roof badge renew walk",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-03",
    startTime: "09:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 15,
    driveMinutes: 25,
    priceCents: 0,
    notes: "Overlaps East Bay PM round — crew conflict warning.",
    internalNotes: "Intentional overlap vs job-north-pm for Dispatch.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-wk-mon-jordan-done",
    title: "Valencia RTU belt check",
    priceCents: 12500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-14",
    startTime: "08:00",
    durationMinutes: 75,
    status: "done",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 18,
    completedAt: "2026-12-14T17:20:00.000Z",
    notes: "Belt tension in range.",
    internalNotes: "Current-week seed.",
    accessNotes: "Roof hatch badge required.",
  }),
  jobSeed({
    id: "job-wk-mon-alex",
    title: "Telegraph chilled-water loop",
    priceCents: 28000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-14",
    startTime: "10:30",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 22,
    notes: "",
    internalNotes: "Current-week seed.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-wk-tue-priya",
    title: "Mission VAV survey",
    priceCents: 24000,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-15",
    startTime: "07:30",
    durationMinutes: 120,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 16,
    notes: "Two-hour window. Site line should show.",
    internalNotes: "Current-week seed.",
    accessNotes: "After-hours key box #412.",
  }),
  jobSeed({
    id: "job-wk-tue-diego",
    title: "Clinic filter run",
    priceCents: 16000,
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: "crew-bay",
    assigneeId: "mem-diego",
    date: "2026-12-15",
    startTime: "11:00",
    durationMinutes: 45,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 30,
    notes: "",
    internalNotes: "Current-week seed.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-wk-wed-riley",
    title: "Broadway economizer check",
    priceCents: 18000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-16",
    startTime: "08:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 14,
    notes: "",
    internalNotes: "Current-week seed.",
    accessNotes: "Roof ladder from dock.",
  }),
  jobSeed({
    id: "job-wk-wed-unassigned",
    title: "Lobby no-heat call",
    priceCents: 22000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-16",
    startTime: "13:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: null,
    notes: "Needs a tech before close.",
    internalNotes: "Current-week unassigned seed.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-wk-thu-jordan",
    title: "Valencia penthouse PM",
    priceCents: 19500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-17",
    startTime: "08:00",
    durationMinutes: 120,
    status: "in_progress",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 18,
    startedAt: "2026-12-17T16:10:00.000Z",
    notes: "On site for the morning PM.",
    internalNotes: "Current-week working seed.",
    accessNotes: "Roof hatch badge required.",
  }),
  jobSeed({
    id: "job-wk-thu-priya",
    title: "Mission suite thermostat",
    priceCents: 14500,
    service: "HVAC",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-17",
    startTime: "08:30",
    durationMinutes: 60,
    status: "en_route",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 15,
    driveMinutes: 20,
    notes: "Overlaps Jordan on the week grid, different tech.",
    internalNotes: "Current-week overlap and en route seed.",
    accessNotes: "After-hours key box #412.",
  }),
  jobSeed({
    id: "job-wk-thu-alex-enroute",
    title: "Telegraph RTU alarm",
    priceCents: 18000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-17",
    startTime: "09:30",
    durationMinutes: 75,
    status: "en_route",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 12,
    notes: "",
    internalNotes: "Current-week en route seed.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-wk-thu-alex-double",
    title: "Broadway filter swap",
    priceCents: 15000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-17",
    startTime: "10:00",
    durationMinutes: 45,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 25,
    driveMinutes: 10,
    notes: "Same tech as the 9:30 alarm call.",
    internalNotes: "Current-week double-book seed.",
    accessNotes: "Roof ladder from dock.",
  }),
  jobSeed({
    id: "job-wk-thu-unassigned",
    title: "Clinic afternoon triage",
    priceCents: 26000,
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-17",
    startTime: "14:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 30,
    driveMinutes: null,
    notes: "Waiting in the unassigned pool.",
    internalNotes: "Current-week unassigned seed.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-wk-fri-diego",
    title: "Clinic punch list",
    priceCents: 32000,
    service: "HVAC",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: "crew-bay",
    assigneeId: "mem-diego",
    date: "2026-12-18",
    startTime: "08:30",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 35,
    notes: "",
    internalNotes: "Current-week seed.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-wk-fri-sam",
    title: "Pier Ave coil rinse",
    priceCents: 17000,
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-3",
    crewId: "crew-bay",
    assigneeId: "mem-sam",
    date: "2026-12-18",
    startTime: "13:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 18,
    notes: "",
    internalNotes: "Current-week seed.",
    accessNotes: "",
  }),
];

/** Empty until the workspace is ready. Demo rows stay on DEFAULT_JOBS for deliberate seed paths. */
const SERVER_SNAPSHOT: ScheduleState = {
  jobs: [],
  updatedAt: null,
};

export function dayOfBoardSeedJobs(): Job[] {
  const idSet = new Set<string>(DAY_OF_BOARD_SEED_IDS);
  return DEFAULT_JOBS.filter((job) => idSet.has(job.id));
}

let cachedScheduleSnapshot: ScheduleState | null = null;
let cachedScheduleUpdatedAt: string | null = null;
let cachedJobsRef: Job[] | null = null;

function readStorage(): ScheduleState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const ws = getWorkspaceState();
  // Ready org/local-preview, or optimistic writes before boot finishes.
  // Never substitute the demo seed for a workspace that is not ready.
  if (!ws.ready && !ws.updatedAt) {
    return SERVER_SNAPSHOT;
  }
  const useJobs = ws.jobs;
  if (
    cachedScheduleSnapshot &&
    cachedScheduleUpdatedAt === ws.updatedAt &&
    cachedJobsRef === useJobs
  ) {
    return cachedScheduleSnapshot;
  }
  const hidePartsDemo =
    Boolean(ws.orgId) && !isDemoSeedOrgSlug(ws.orgSlug);
  const visibleJobs = hidePartsDemo
    ? useJobs.filter((job) => job.id !== "job-parts-demo-capacitor")
    : useJobs;
  const jobs =
    visibleJobs.length === useJobs.length ? useJobs : visibleJobs;
  cachedScheduleUpdatedAt = ws.updatedAt;
  cachedJobsRef = useJobs;
  cachedScheduleSnapshot = { jobs, updatedAt: ws.updatedAt };
  return cachedScheduleSnapshot;
}

function writeStorage(state: ScheduleState): ScheduleState {
  const next: ScheduleState = {
    jobs: state.jobs,
    updatedAt: new Date().toISOString(),
  };
  workspaceReplaceJobs(state.jobs);
  return next;
}

export function getScheduleSnapshot(): ScheduleState {
  return readStorage();
}

export function getServerScheduleSnapshot(): ScheduleState {
  return SERVER_SNAPSHOT;
}

export function subscribeSchedule(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

export function upsertJob(
  job: Job,
  opts?: { /** Skip Flow bus emit (seeds / silent links). */ skipFlow?: boolean },
): ScheduleState {
  const before = getJob(job.id);
  const existed = Boolean(before);
  const now = new Date().toISOString();
  const saved = before
    ? handoffVisitStretch(before, { ...job, updatedAt: now })
    : { ...job, updatedAt: now };
  const stopsClock = Boolean(before && stopsVisitClock(before, job.status));
  const nextJob: Job = stopsClock
    ? stopVisitClock(before!, { ...saved, updatedAt: now })
    : { ...saved, updatedAt: now };
  workspaceUpsertJob(nextJob);
  if (!existed && !opts?.skipFlow) {
    void import("@/lib/flow").then(({ flowEmitJobCreated }) =>
      flowEmitJobCreated(nextJob),
    );
  }
  if (
    stopsClock ||
    (before &&
      (before.assigneeId ?? null) !== (nextJob.assigneeId ?? null) &&
      (before.status === "in_progress" || before.status === "paused"))
  ) {
    syncVisitTimesheet(job.id);
  }
  return getScheduleSnapshot();
}

export type RescheduleDateResult =
  | { ok: true; state: ScheduleState; fromDate: string }
  | { ok: false; reason: string };

/** The visit's first day, kept through later moves. Null while it is on that day. */
export function movedFrom(
  job: Pick<Job, "date" | "rescheduledFrom">,
  nextDate: string,
): string | null {
  const firstDay = job.rescheduledFrom || job.date;
  return firstDay === nextDate ? null : firstDay;
}

/** Move a visit to another calendar day (Jobber-style month drag / day pick). */
export function rescheduleJobToDate(
  jobId: string,
  nextDate: string,
): RescheduleDateResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
    return { ok: false, reason: "Pick a valid date." };
  }
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return { ok: false, reason: "Visit not found." };
  if (!canRescheduleVisit(job)) {
    return {
      ok: false,
      reason: "Live, finished, or cancelled visits stay put.",
    };
  }
  if (job.date === nextDate) {
    return { ok: true, state, fromDate: job.date };
  }
  const now = new Date().toISOString();
  const fromDate = job.date;
  const next: Job = {
    ...job,
    date: nextDate,
    rescheduledFrom: movedFrom(job, nextDate),
    updatedAt: now,
  };
  workspaceUpsertJob(next);
  void import("@/lib/flow").then(({ flowEmitJobRescheduled }) =>
    flowEmitJobRescheduled(next, fromDate, nextDate),
  );
  return {
    ok: true,
    state: getScheduleSnapshot(),
    fromDate,
  };
}

export type RescheduleSlotResult =
  | { ok: true; state: ScheduleState; fromDate: string; fromTime: string }
  | { ok: false; reason: string };

/**
 * Move a visit to a day + start time (ProBase-style week grid DnD).
 * Updates this occurrence only — does not rewrite a recurring series.
 */
export function rescheduleJobToSlot(
  jobId: string,
  nextDate: string,
  nextStartTime: string,
): RescheduleSlotResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
    return { ok: false, reason: "Pick a valid date." };
  }
  const startTime = normalizeHhmm(nextStartTime);
  if (!startTime) {
    return { ok: false, reason: "Pick a valid start time." };
  }
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return { ok: false, reason: "Visit not found." };
  if (!canRescheduleVisit(job)) {
    return {
      ok: false,
      reason: "Live, finished, or cancelled visits stay put.",
    };
  }
  if (
    job.recurrenceEndDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(job.recurrenceEndDate) &&
    nextDate > job.recurrenceEndDate
  ) {
    return {
      ok: false,
      reason: `Series ends ${job.recurrenceEndDate} — pick a day on or before then.`,
    };
  }
  if (job.date === nextDate && job.startTime === startTime) {
    return {
      ok: true,
      state,
      fromDate: job.date,
      fromTime: job.startTime,
    };
  }
  const now = new Date().toISOString();
  const fromDate = job.date;
  const fromTime = job.startTime;
  const next: Job = {
    ...job,
    date: nextDate,
    startTime,
    sortOrder: sortOrderForStartTime(nextDate, startTime, job.id, state.jobs),
    rescheduledFrom: movedFrom(job, nextDate),
    updatedAt: now,
  };
  workspaceUpsertJob(next);
  // Activity for day moves and same-day time moves (no customer notice either way).
  void import("@/lib/flow").then(({ flowEmitJobRescheduled }) =>
    flowEmitJobRescheduled(next, fromDate, nextDate, {
      fromTime,
      toTime: startTime,
    }),
  );
  return {
    ok: true,
    state: getScheduleSnapshot(),
    fromDate,
    fromTime,
  };
}

export type ResizeJobResult =
  | { ok: true; state: ScheduleState }
  | { ok: false; reason: string };

/** Day-grid edge resize: 15-minute snap, 15-minute minimum. */
export function resizeJobWindow(
  jobId: string,
  nextStartTime: string,
  nextDurationMinutes: number,
): ResizeJobResult {
  const startTime = normalizeHhmm(nextStartTime);
  if (!startTime) return { ok: false, reason: "Pick a valid start time." };
  const durationMinutes = Math.max(15, Math.round(nextDurationMinutes));
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return { ok: false, reason: "Visit not found." };
  if (!canRescheduleVisit(job)) {
    return {
      ok: false,
      reason: "Live, finished, or cancelled visits stay put.",
    };
  }
  if (job.startTime === startTime && job.durationMinutes === durationMinutes) {
    return { ok: true, state };
  }
  const now = new Date().toISOString();
  const next: Job = {
    ...job,
    startTime,
    durationMinutes,
    sortOrder: sortOrderForStartTime(job.date, startTime, job.id, state.jobs),
    updatedAt: now,
  };
  workspaceUpsertJob(next);
  void import("@/lib/flow").then(({ flowEmitJobRescheduled }) =>
    flowEmitJobRescheduled(next, job.date, job.date, {
      fromTime: job.startTime,
      toTime: startTime,
    }),
  );
  return { ok: true, state: getScheduleSnapshot() };
}

export function deleteJob(jobId: string): ScheduleState {
  workspaceDeleteJob(jobId);
  return getScheduleSnapshot();
}

/** Delete a job from its page. False when the job was kept. */
export async function deleteJobChecked(jobId: string): Promise<boolean> {
  const job = getJob(jobId);
  if (!job) return false;
  if (getWorkspaceState().orgId) return workspaceDeleteJobChecked(jobId);
  const [
    { getInvoicesSnapshot },
    { getTimesheetsSnapshot },
    { getExpensesSnapshot },
    { getInventorySnapshot },
    { getPartsRequestsSnapshot },
  ] = await Promise.all([
    import("@/lib/invoices"),
    import("@/lib/timesheets"),
    import("@/lib/expenses"),
    import("@/lib/inventory"),
    import("@/lib/parts-requests"),
  ]);
  const linked = (row: { jobId?: string | null }) => row.jobId === jobId;
  const hasRecords =
    (job.onSiteAccumulatedMs || 0) > 0 ||
    (job.status === "in_progress" && Boolean(job.startedAt)) ||
    getInvoicesSnapshot().invoices.some(linked) ||
    getTimesheetsSnapshot().entries.some(linked) ||
    getExpensesSnapshot().expenses.some(linked) ||
    getInventorySnapshot().movements.some(linked) ||
    getPartsRequestsSnapshot().requests.some(linked);
  return workspaceDeleteJobChecked(jobId, hasRecords);
}

/** Persist a duplicated job (office+ via `action.createJobs` / RLS insert). */
export function duplicateJob(
  sourceId: string,
  opts?: { date?: string },
): Job | null {
  const source = getJob(sourceId);
  if (!source) return null;
  // Guard even if UI is bypassed: recurring/series would spawn a second cadence.
  if (getDuplicateJobBlockReason(source)) return null;
  const date =
    opts?.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
      ? opts.date
      : todayIsoDate();
  const draft = buildDuplicatedJob(source, { date });
  if (!draft) return null;
  const copy: Job = {
    ...draft,
    sortOrder: sortOrderForStartTime(date, draft.startTime),
  };
  upsertJob(copy);
  return copy;
}

export function getJob(jobId: string): Job | undefined {
  return readStorage().jobs.find((job) => job.id === jobId);
}

function clearedLiveEtaFields(): Pick<
  Job,
  "liveEtaMinutes" | "liveEtaUpdatedAt" | "liveEtaStatus"
> {
  return {
    liveEtaMinutes: null,
    liveEtaUpdatedAt: null,
    liveEtaStatus: null,
  };
}

function stopsVisitClock(before: Job, status: JobStatus): boolean {
  return (
    activeVisit(before) &&
    (status === "scheduled" || status === "rescheduled" || status === "en_route")
  );
}

/** Stop a running or paused visit's clock and keep the time worked. */
function stopVisitClock(before: Job, next: Job): Job {
  const elapsed = visitStretchClockMs(before);
  return closeOpenVisitStretch(
    { ...next, onSiteAccumulatedMs: elapsed, pausedAt: null },
    elapsed,
  );
}

export function setJobStatus(jobId: string, status: JobStatus): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const before = state.jobs.find((job) => job.id === jobId);
  const stopsClock = Boolean(before && stopsVisitClock(before, status));
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    const dropLiveEta =
      status !== "en_route" ? clearedLiveEtaFields() : ({} as Partial<Job>);
    if (status === "in_progress") {
      return {
        ...job,
        ...dropLiveEta,
        status,
        startedAt: job.startedAt || nowIso,
        pausedAt: null,
        completedAt: null,
        updatedAt: nowIso,
      };
    }
    if (status === "paused") {
      const elapsed = onSiteElapsedMs(job, Date.now());
      return {
        ...job,
        ...dropLiveEta,
        status,
        onSiteAccumulatedMs: elapsed,
        startedAt: job.startedAt,
        pausedAt: nowIso,
        completedAt: null,
        updatedAt: nowIso,
      };
    }
    if (status === "done") {
      const elapsed = onSiteElapsedMs(job, Date.now());
      return closeOpenVisitStretch(
        {
          ...job,
          ...dropLiveEta,
          status,
          onSiteAccumulatedMs: elapsed,
          pausedAt: null,
          completedAt: nowIso,
          updatedAt: nowIso,
        },
        elapsed,
      );
    }
    if (stopsClock) {
      return stopVisitClock(job, {
        ...job,
        ...dropLiveEta,
        status,
        completedAt: null,
        updatedAt: nowIso,
      });
    }
    if (status === "scheduled" || status === "en_route") {
      return {
        ...job,
        ...(status === "scheduled" ? dropLiveEta : {}),
        status,
        completedAt: null,
        updatedAt: nowIso,
      };
    }
    const next = {
      ...job,
      ...dropLiveEta,
      status,
      completedAt:
        status === "cancelled" ? job.completedAt : null,
      updatedAt: nowIso,
    };
    return status === "cancelled"
      ? closeOpenVisitStretch(next, visitStretchClockMs(job))
      : next;
  });
  const next = writeStorage({ ...state, jobs });
  if (stopsClock || status === "done" || status === "cancelled") {
    syncVisitTimesheet(jobId);
  }
  return next;
}

/** Persist a live En route ETA refresh (tech browser → Routes). */
export function updateJobLiveEta(
  jobId: string,
  patch: {
    liveEtaMinutes: number | null;
    liveEtaStatus: "ok" | "unavailable";
  },
): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    if (job.status !== "en_route") return job;
    return {
      ...job,
      liveEtaMinutes:
        patch.liveEtaStatus === "ok" && typeof patch.liveEtaMinutes === "number"
          ? Math.max(0, Math.round(patch.liveEtaMinutes))
          : null,
      liveEtaStatus: patch.liveEtaStatus,
      liveEtaUpdatedAt: nowIso,
      updatedAt: nowIso,
    };
  });
  return writeStorage({ ...state, jobs });
}

/** Live ON SITE milliseconds (accumulated + current Working segment). */
export function onSiteElapsedMs(job: Job, nowMs = Date.now()): number {
  let total = Math.max(0, job.onSiteAccumulatedMs || 0);
  if (job.status === "in_progress" && job.startedAt) {
    const started = Date.parse(job.startedAt);
    if (!Number.isNaN(started) && nowMs > started) {
      // When resuming, startedAt is the current segment start and accumulated
      // already holds prior segments — add only the open segment.
      // When first started without prior pause, accumulated is 0.
      const openSegment = nowMs - started;
      // If we never paused, startedAt is first start and accumulated is 0.
      // After resume, pauseVisit folds open segment into accumulated and resets
      // startedAt — so always add open segment on top of accumulated.
      total = (job.onSiteAccumulatedMs || 0) + Math.max(0, openSegment);
    }
  }
  return total;
}

function activeVisit(job: Job): boolean {
  return job.status === "in_progress" || job.status === "paused";
}

/** Visit clock used to open and close stretches. */
export function visitStretchClockMs(job: Job, nowMs = Date.now()): number {
  if (job.status === "in_progress") {
    return Math.max(0, Math.round(onSiteElapsedMs(job, nowMs)));
  }
  return Math.max(0, Math.round(job.onSiteAccumulatedMs || 0));
}

function currentVisitIndex(job: Job): number {
  return job.currentVisitIndex || 1;
}

function mapCurrentVisit(
  job: Job,
  update: (visit: JobVisit) => JobVisit,
): Job {
  const withVisits = ensureJobVisits(job);
  const index = currentVisitIndex(withVisits);
  return {
    ...withVisits,
    visits: withVisits.visits.map((visit) =>
      visit.index === index ? update(visit) : visit,
    ),
  };
}

export function currentVisitStretches(job: Job): VisitStretch[] {
  const visit = (job.visits || []).find(
    (item) => item.index === currentVisitIndex(job),
  );
  return visit?.stretches ?? [];
}

function stretchesOf(visit: JobVisit | undefined): VisitStretch[] {
  return Array.isArray(visit?.stretches) ? visit.stretches : [];
}

/** Keep stretches already saved when a later copy of the visit leaves them out. */
export function keepSavedVisitStretches(
  saved: JobVisit[] | null | undefined,
  incoming: JobVisit[] | null | undefined,
): JobVisit[] {
  const previous = Array.isArray(saved) ? saved : [];
  const next = Array.isArray(incoming) ? incoming : [];
  if (!previous.length) return next;
  // An empty copy is an older payload, not a visit with its stretches removed.
  if (!next.length) return previous;
  return next.map((visit) => {
    const prior = previous.find((item) => item.index === visit.index);
    const kept = mergeStretchLists(stretchesOf(prior), stretchesOf(visit));
    return kept.length ? { ...visit, stretches: kept } : visit;
  });
}

function mergeStretchLists(
  saved: VisitStretch[],
  incoming: VisitStretch[],
): VisitStretch[] {
  const byId = new Map<string, VisitStretch>();
  for (const stretch of saved) {
    if (stretch?.id) byId.set(stretch.id, stretch);
  }
  for (const stretch of incoming) {
    if (!stretch?.id) continue;
    const prior = byId.get(stretch.id);
    if (!prior) {
      byId.set(stretch.id, stretch);
      continue;
    }
    // An older copy must not reopen a stretch that was already closed.
    if (prior.toMs != null && stretch.toMs == null) {
      byId.set(stretch.id, prior);
      continue;
    }
    if (prior.toMs != null && stretch.toMs != null) {
      byId.set(stretch.id, {
        ...stretch,
        toMs: Math.max(prior.toMs, stretch.toMs),
      });
      continue;
    }
    byId.set(stretch.id, stretch);
  }
  return [...byId.values()];
}

export function closeOpenVisitStretch(job: Job, clockMs: number): Job {
  const clock = Math.max(0, Math.round(clockMs));
  return mapCurrentVisit(job, (visit) => {
    const stretches = stretchesOf(visit).map((stretch) =>
      stretch.toMs == null
        ? { ...stretch, toMs: Math.max(stretch.fromMs, clock) }
        : stretch,
    );
    return { ...visit, stretches };
  });
}

export function openVisitStretch(
  job: Job,
  memberId: string | null,
  clockMs: number,
): Job {
  const clock = Math.max(0, Math.round(clockMs));
  return mapCurrentVisit(job, (visit) => {
    const stretches = [...stretchesOf(visit)];
    if (stretches.some((stretch) => stretch.toMs == null)) {
      return { ...visit, stretches };
    }
    stretches.push({
      id: createEntityId("stretch"),
      memberId: memberId ?? null,
      fromMs: clock,
      toMs: null,
    });
    return { ...visit, stretches };
  });
}

/** Close the open stretch and open one for the new assignee, in this same job. */
export function handoffVisitStretch(before: Job, next: Job): Job {
  const kept: Job = {
    ...next,
    visits: keepSavedVisitStretches(before.visits, next.visits ?? before.visits),
  };
  if (!activeVisit(before)) return kept;
  if ((before.assigneeId ?? null) === (next.assigneeId ?? null)) return kept;
  // A visit from before stretches existed is filled once from its rows.
  if (!currentVisitStretches(before).length) return kept;
  const clock = visitStretchClockMs(before);
  return openVisitStretch(
    closeOpenVisitStretch(kept, clock),
    next.assigneeId ?? null,
    clock,
  );
}

export function stretchDurationMs(stretch: VisitStretch, clockMs: number): number {
  const end = stretch.toMs == null ? clockMs : stretch.toMs;
  return Math.max(0, Math.round(end) - Math.round(stretch.fromMs));
}

export function memberStretchMs(
  job: Job,
  memberId: string | null,
  clockMs = visitStretchClockMs(job),
): number {
  return currentVisitStretches(job)
    .filter((stretch) => (stretch.memberId ?? null) === (memberId ?? null))
    .reduce((sum, stretch) => sum + stretchDurationMs(stretch, clockMs), 0);
}

/**
 * A running visit saved before stretches existed gets its first stretches
 * from the rows already recorded. Later hours come only from stretches.
 */
export function stretchesFromRecordedRows(
  rows: Array<{
    memberId: string | null;
    durationMs: number;
    startedAt?: string | null;
    createdAt?: string | null;
  }>,
  assigneeId: string | null,
  clockMs: number,
  open: boolean,
): VisitStretch[] {
  const clock = Math.max(0, Math.round(clockMs));
  const ordered = [...rows]
    .filter((row) => Math.max(0, row.durationMs || 0) > 0)
    .sort((a, b) => {
      const left = a.startedAt || a.createdAt || "";
      const right = b.startedAt || b.createdAt || "";
      return left.localeCompare(right);
    });
  const stretches: VisitStretch[] = [];
  let cursor = 0;
  for (const row of ordered) {
    const duration = Math.max(0, Math.round(row.durationMs || 0));
    stretches.push({
      id: createEntityId("stretch"),
      memberId: row.memberId ?? null,
      fromMs: cursor,
      toMs: cursor + duration,
    });
    cursor += duration;
  }
  if (open && cursor < clock) {
    stretches.push({
      id: createEntityId("stretch"),
      memberId: assigneeId ?? null,
      fromMs: cursor,
      toMs: null,
    });
  } else if (!stretches.length && (open || clock > 0)) {
    stretches.push({
      id: createEntityId("stretch"),
      memberId: assigneeId ?? null,
      fromMs: 0,
      toMs: open ? null : clock,
    });
  } else if (open && !stretches.some((stretch) => stretch.toMs == null)) {
    stretches.push({
      id: createEntityId("stretch"),
      memberId: assigneeId ?? null,
      fromMs: clock,
      toMs: null,
    });
  }
  return stretches;
}

export function formatOnSiteClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatWallTimeIso(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: scheduleTimeZone(),
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

/** Who the visit clock should credit when Start or Resume is tapped. */
function visitClockMemberId(job: Job): string | null {
  const ws = getWorkspaceState();
  if (isFieldTech(ws.membershipRole) && ws.userId) {
    const member = ws.members.find((row) => row.authUserId === ws.userId);
    if (member && techAssignedToJob(job, member)) return member.id;
  }
  return job.assigneeId ?? null;
}

export function startVisit(jobId: string): ScheduleState {
  const current = getJob(jobId);
  if (
    current &&
    (current.status === "done" || current.status === "cancelled")
  ) {
    return readStorage();
  }
  const state = readStorage();
  const nowIso = new Date().toISOString();
  let started: Job | null = null;
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    if (job.status === "done" || job.status === "cancelled") return job;
    const clock = Math.max(0, Math.round(job.onSiteAccumulatedMs || 0));
    started = openVisitStretch(
      {
        ...ensureJobVisits(job),
        status: "in_progress" as JobStatus,
        startedAt: nowIso,
        pausedAt: null,
        onSiteAccumulatedMs: clock,
        completedAt: null,
        updatedAt: nowIso,
      },
      visitClockMemberId(job),
      clock,
    );
    return started;
  });
  const next = writeStorage({ ...state, jobs });
  if (started) {
    const job = started;
    void import("@/lib/flow").then(({ flowEmitJobStatus }) =>
      flowEmitJobStatus(job, "in_progress"),
    );
    syncVisitTimesheet(jobId);
  }
  return next;
}

function reportTimesheetSyncFailure(err: unknown) {
  void import("@/lib/timesheets")
    .then(({ noteTimesheetSyncFailure }) => noteTimesheetSyncFailure(err))
    .catch(() => undefined);
}

function syncVisitTimesheet(jobId: string) {
  void import("@/lib/timesheets")
    .then(({ syncTimesheetFromJob }) => syncTimesheetFromJob(jobId))
    .catch((err) => reportTimesheetSyncFailure(err));
}

export function pauseVisit(jobId: string): ScheduleState {
  const before = getJob(jobId);
  const next = setJobStatus(jobId, "paused");
  const job = getJob(jobId) || before;
  if (job) {
    void import("@/lib/flow").then(({ flowEmitJobStatus }) =>
      flowEmitJobStatus(job, "paused", {
        previousStatus: before?.status ?? null,
      }),
    );
  }
  syncVisitTimesheet(jobId);
  return next;
}

export function resumeVisit(jobId: string): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  let resumed: Job | null = null;
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    const elapsed = onSiteElapsedMs(job, Date.now());
    const resumedJob = {
      ...job,
      status: "in_progress" as JobStatus,
      onSiteAccumulatedMs: elapsed,
      startedAt: nowIso,
      pausedAt: null,
      completedAt: null,
      updatedAt: nowIso,
    };
    const clock = Math.max(0, Math.round(elapsed));
    const memberId = visitClockMemberId(job);
    if (!currentVisitStretches(job).length) {
      resumed = resumedJob;
    } else {
      const open = currentVisitStretches(job).find((stretch) => stretch.toMs == null);
      const base =
        open && (open.memberId ?? null) !== (memberId ?? null)
          ? closeOpenVisitStretch(resumedJob, clock)
          : resumedJob;
      resumed = openVisitStretch(base, memberId, clock);
    }
    return resumed;
  });
  const next = writeStorage({ ...state, jobs });
  if (resumed) {
    const job = resumed;
    void import("@/lib/flow").then(({ flowEmitJobStatus }) =>
      flowEmitJobStatus(job, "in_progress", { resumed: true }),
    );
  }
  syncVisitTimesheet(jobId);
  return next;
}

export function completeVisit(
  jobId: string,
  opts?: {
    visitNotes?: string;
    customerReportNotes?: string;
    /** Final repair complete on a parts-return WO. */
    finalRepair?: boolean;
  },
): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    const withVisits = ensureJobVisits(job);
    const elapsed = onSiteElapsedMs(withVisits, Date.now());
    const finalRepair =
      opts?.finalRepair ||
      withVisits.workOrderPhase === "return_scheduled" ||
      withVisits.currentVisitIndex > 1;
    const visits = withVisits.visits.map((visit) =>
      visit.index === (withVisits.currentVisitIndex || 1)
        ? {
            ...visit,
            status: "done" as JobStatus,
            completedAt: nowIso,
            outcome: "repaired" as const,
            notes: opts?.visitNotes || visit.notes,
            invoiceId: withVisits.invoiceId,
          }
        : visit,
    );
    return closeOpenVisitStretch({
      ...withVisits,
      status: "done" as JobStatus,
      onSiteAccumulatedMs: elapsed,
      pausedAt: null,
      completedAt: nowIso,
      visitNotes:
        opts?.visitNotes !== undefined
          ? opts.visitNotes
          : withVisits.visitNotes,
      customerReportNotes:
        opts?.customerReportNotes !== undefined
          ? opts.customerReportNotes
          : withVisits.customerReportNotes,
      workOrderPhase: finalRepair
        ? ("completed" as WorkOrderPhase)
        : withVisits.workOrderPhase,
      visits,
      updatedAt: nowIso,
    }, elapsed);
  });
  const next = writeStorage({ ...state, jobs });
  const completed = next.jobs.find((job) => job.id === jobId);
  if (completed) {
    void import("@/lib/flow").then(({ flowEmitJobStatus }) =>
      flowEmitJobStatus(completed, "done"),
    );
  }
  // Visit clock → timesheet entry for job costing (local ledger).
  syncVisitTimesheet(jobId);
  void import("@/lib/service-agreements")
    .then(({ maybeDraftOverageInvoiceForVisit }) =>
      maybeDraftOverageInvoiceForVisit(jobId),
    )
    .catch(() => undefined);
  return next;
}

export function cancelThisVisit(jobId: string): ScheduleState {
  const before = getJob(jobId);
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    const elapsed =
      job.status === "in_progress"
        ? onSiteElapsedMs(job, Date.now())
        : Math.max(0, job.onSiteAccumulatedMs || 0);
    return closeOpenVisitStretch(
      {
        ...ensureJobVisits(job),
        ...clearedLiveEtaFields(),
        status: "cancelled" as JobStatus,
        onSiteAccumulatedMs: elapsed,
        pausedAt: job.pausedAt || nowIso,
        completedAt: job.completedAt || nowIso,
        updatedAt: nowIso,
      },
      elapsed,
    );
  });
  const next = writeStorage({ ...state, jobs });
  const job = getJob(jobId) || before;
  if (job) {
    void import("@/lib/flow").then(({ flowEmitJobStatus }) =>
      flowEmitJobStatus(job, "cancelled", {
        previousStatus: before?.status ?? null,
      }),
    );
  }
  syncVisitTimesheet(jobId);
  return next;
}

export function markEnRoute(
  jobId: string,
  onNotify?: (result: { ok: boolean; reason?: string } | null) => void,
): ScheduleState {
  const before = getJob(jobId);
  const next = setJobStatus(jobId, "en_route");
  const job = getJob(jobId) || before;
  if (job) {
    void import("@/lib/flow").then(({ flowEmitJobStatus }) =>
      flowEmitJobStatus(job, "en_route", {
        previousStatus: before?.status ?? null,
      }),
    );
  }
  // Customer on-my-way via notify bus (Resend email or Twilio SMS).
  void workspaceJobStatusSaved(jobId, "en_route")
    .then(async (saved) => {
      if (!saved) return { ok: false, reason: "status_not_saved" };
      const { notifyEnRoute } = await import("@/lib/notify");
      return notifyEnRoute(jobId);
    })
    .then(
      (result) => onNotify?.(result),
      () => onNotify?.({ ok: false, reason: "provider_error" }),
    );
  return next;
}

/** One on-my-way claim per visit of a job. The first visit keeps the job id. */
export function enRouteClaimId(jobId: string, visitIndex: number | null | undefined): string {
  return visitIndex && visitIndex > 1 ? `${jobId}:v${visitIndex}` : jobId;
}

/** What to tell the user when an on-my-way message wasn't sent. */
export function enRouteNotSentMessage(
  result: { ok: boolean; reason?: string } | null,
): string | null {
  if (!result || result.ok) return null;
  const reason = result.reason ?? "";
  const why =
    reason === "status_not_saved"
      ? "the status didn't save"
      : reason === "already_sent" || reason.includes("already sent today")
        ? "one was already sent for this visit today"
        : reason === "proflow_messages_off" || reason.startsWith("Turn on customer messages")
          ? "customer messages are off in Settings"
          : reason === "event_disabled"
            ? "en route messages are off in Settings"
            : reason === "missing_recipient"
              ? "the customer has no email or phone for it"
              : "";
  return why
    ? `The on-my-way message wasn't sent because ${why}.`
    : "The on-my-way message wasn't sent.";
}

function blankChecklistCopy(att: JobChecklistAttachment): JobChecklistAttachment {
  return {
    ...att,
    id: createEntityId("att"),
    attachedAt: new Date().toISOString(),
    items: att.items.map((item) => ({
      ...item,
      checked: false,
      numberValue: null,
      textValue: "",
    })),
  };
}

function checklistHasAnswers(att: JobChecklistAttachment): boolean {
  return att.items.some(isAnswerItemFilled);
}

function laterOpenSeriesVisit(source: Job, visit: Job): boolean {
  if (visit.id === source.id) return false;
  if (visit.status !== "scheduled" || visit.startedAt || visit.completedAt) {
    return false;
  }
  if (visit.date !== source.date) return visit.date > source.date;
  return visit.startTime > source.startTime;
}

/** Office add/remove of a repeat-visit checklist copies only onto later open visits. */
export function syncSeriesVisitChecklists(
  jobId: string,
  previous: JobChecklistAttachment[],
  next: JobChecklistAttachment[],
): string[] {
  if (isFieldTech(getWorkspaceState().membershipRole)) return [];
  const source = getJob(jobId);
  if (!source?.seriesId) return [];
  const added = next.filter(
    (att) => !previous.some((row) => row.templateId === att.templateId),
  );
  const removed = previous.filter(
    (att) => !next.some((row) => row.templateId === att.templateId),
  );
  if (!added.length && !removed.length) return [];
  const changed: string[] = [];
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs.map((visit) => {
    if (visit.seriesId !== source.seriesId || !laterOpenSeriesVisit(source, visit)) {
      return visit;
    }
    let attachments = [...(visit.attachedChecklists || [])];
    let dirty = false;
    for (const att of added) {
      if (attachments.some((row) => row.templateId === att.templateId)) continue;
      attachments = [...attachments, blankChecklistCopy(att)];
      dirty = true;
    }
    for (const att of removed) {
      const existing = attachments.find((row) => row.templateId === att.templateId);
      if (!existing || checklistHasAnswers(existing)) continue;
      attachments = attachments.filter((row) => row.templateId !== att.templateId);
      dirty = true;
    }
    if (!dirty) return visit;
    changed.push(visit.id);
    return { ...visit, attachedChecklists: attachments, updatedAt: nowIso };
  });
  if (changed.length) writeStorage({ ...state, jobs });
  return changed;
}

export function updateVisitFields(
  jobId: string,
  patch: Partial<
    Pick<
      Job,
      | "visitNotes"
      | "customerReportNotes"
      | "notes"
      | "internalNotes"
      | "checklistItems"
      | "attachedChecklists"
      | "customFieldValues"
      | "charges"
      | "beforePhotos"
      | "afterPhotos"
      | "billingType"
      | "priceBookLines"
      | "priceCents"
      | "retentionBps"
      | "recurrence"
      | "seriesId"
      | "recurrenceEndDate"
      | "visitBillingMode"
      | "onDemand"
    >
  >,
): ScheduleState {
  const state = readStorage();
  const nowIso = new Date().toISOString();
  const previous = state.jobs.find((job) => job.id === jobId)?.attachedChecklists || [];
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    return { ...job, ...patch, updatedAt: nowIso };
  });
  writeStorage({ ...state, jobs });
  if (patch.attachedChecklists) {
    syncSeriesVisitChecklists(jobId, previous, patch.attachedChecklists);
  }
  return getScheduleSnapshot();
}

export function chargesTotalCents(job: Job): number {
  return (job.charges || []).reduce((sum, charge) => {
    if (charge.kind === "discount") return sum - Math.abs(charge.amountCents);
    return sum + charge.amountCents;
  }, 0);
}

export function reorderJobsOnDay(
  date: string,
  orderedIds: string[],
  opts?: {
    /** Optional drive-minute estimates keyed by job id (from optimize). */
    driveMinutesById?: Record<string, number | null>;
  },
): ScheduleState {
  const state = readStorage();
  const orderMap = new Map(orderedIds.map((jobId, index) => [jobId, (index + 1) * 10]));
  const now = new Date().toISOString();
  const driveMap = opts?.driveMinutesById || null;
  const jobs = state.jobs.map((job) => {
    if (job.date !== date || !orderMap.has(job.id)) return job;
    const next: Job = {
      ...job,
      sortOrder: orderMap.get(job.id)!,
      updatedAt: now,
    };
    if (driveMap && Object.prototype.hasOwnProperty.call(driveMap, job.id)) {
      next.driveMinutes = driveMap[job.id] ?? null;
    }
    return next;
  });
  return writeStorage({ ...state, jobs });
}

export function jobsOnRouteLane(
  jobs: Job[],
  seed: Pick<Job, "date" | "crewId" | "assigneeId">,
): Job[] {
  return jobs
    .filter((item) => {
      if (item.date !== seed.date) return false;
      if (isGhostStatus(item.status)) return false;
      if (seed.crewId) return item.crewId === seed.crewId;
      if (seed.assigneeId) {
        return !item.crewId && item.assigneeId === seed.assigneeId;
      }
      return !item.crewId && !item.assigneeId;
    })
    .sort(compareJobs);
}

/** Reorder within the job's crew/solo/unassigned lane only. */
export function moveJobInLane(jobId: string, direction: -1 | 1): ScheduleState {
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return state;
  const laneJobs = jobsOnRouteLane(state.jobs, job);
  const index = laneJobs.findIndex((item) => item.id === jobId);
  const swapWith = index + direction;
  if (index < 0 || swapWith < 0 || swapWith >= laneJobs.length) return state;
  const ids = laneJobs.map((item) => item.id);
  const tmp = ids[index]!;
  ids[index] = ids[swapWith]!;
  ids[swapWith] = tmp;
  return reorderJobsOnDay(job.date, ids);
}

/**
 * Remove a stop from the tech/crew route without deleting the job.
 * Non-service stops are deleted (they only exist on the route).
 */
export function removeJobFromRoute(jobId: string): ScheduleState {
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return state;
  if (job.kind === "stop") {
    return deleteJob(jobId);
  }
  const now = new Date().toISOString();
  const jobs = state.jobs.map((item) => {
    if (item.id !== jobId) return item;
    return handoffVisitStretch(item, {
      ...item,
      crewId: null,
      assigneeId: null,
      updatedAt: now,
    });
  });
  const next = writeStorage({ ...state, jobs });
  if (
    (job.status === "in_progress" || job.status === "paused") &&
    job.assigneeId
  ) {
    syncVisitTimesheet(jobId);
  }
  return next;
}

/** Assign existing jobs onto a crew or solo route for a day. */
export function addJobsToRoute(
  jobIds: string[],
  opts: {
    date: string;
    crewId?: string | null;
    assigneeId?: string | null;
  },
): ScheduleState {
  const state = readStorage();
  const now = new Date().toISOString();
  const idSet = new Set(jobIds);
  const mode =
    opts.assigneeId && !opts.crewId
      ? "solo"
      : opts.crewId
        ? "crew"
        : "unassign";
  let appendOrder = nextSortOrderForDate(opts.date, state.jobs);
  const beforeById = new Map(
    state.jobs.filter((job) => idSet.has(job.id)).map((job) => [job.id, job]),
  );
  const jobs = state.jobs.map((job) => {
    if (!idSet.has(job.id)) return job;
    const sortOrder = appendOrder;
    appendOrder += 10;
    return handoffVisitStretch(job, {
      ...job,
      date: opts.date,
      crewId: mode === "solo" || mode === "unassign" ? null : opts.crewId || null,
      assigneeId:
        mode === "unassign"
          ? null
          : mode === "solo"
            ? opts.assigneeId || null
            : opts.assigneeId !== undefined
              ? opts.assigneeId
              : job.assigneeId,
      onDemand: false,
      status: job.status === "done" ? job.status : ("scheduled" as JobStatus),
      sortOrder,
      updatedAt: now,
    });
  });
  const next = writeStorage({ ...state, jobs });
  for (const job of next.jobs) {
    const before = beforeById.get(job.id);
    if (
      before &&
      (before.assigneeId ?? null) !== (job.assigneeId ?? null) &&
      (before.status === "in_progress" || before.status === "paused")
    ) {
      syncVisitTimesheet(job.id);
    }
  }
  return next;
}

export function compareJobs(a: Job, b: Job): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
  return a.title.localeCompare(b.title);
}

/** Month cells: anytime / on-demand first, then timed visits (Jobber order). */
export function compareMonthJobs(a: Job, b: Job): number {
  const aAnytime = a.onDemand || a.recurrence === "on_demand" ? 0 : 1;
  const bAnytime = b.onDemand || b.recurrence === "on_demand" ? 0 : 1;
  if (aAnytime !== bAnytime) return aAnytime - bAnytime;
  return compareJobs(a, b);
}

export function isAnytimeJob(job: Job): boolean {
  return Boolean(job.onDemand || job.recurrence === "on_demand");
}

export function monthChipLabel(job: Job): string {
  const title =
    job.kind === "assessment"
      ? "Assessment"
      : job.kind === "stop"
        ? job.title
        : job.title;
  if (isAnytimeJob(job)) return `Anytime · ${title}`;
  return `${formatTime(job.startTime)} ${title}`;
}

export function monthSummary(jobs: Job[]) {
  const active = jobs.filter((job) => !isGhostStatus(job.status));
  const days = new Set(active.map((job) => job.date));
  return {
    total: active.length,
    daysWithWork: days.size,
    done: active.filter((job) => job.status === "done").length,
    unassigned: active.filter((job) => !job.crewId && !job.assigneeId).length,
    overdue: active.filter((job) => isOverdue(job)).length,
    onDemand: active.filter((job) => isAnytimeJob(job)).length,
  };
}

export function isOverdue(job: Job, today = todayIsoDate()): boolean {
  if (
    job.status === "done" ||
    job.status === "cancelled" ||
    job.status === "rescheduled"
  ) {
    return false;
  }
  return job.date < today;
}

export function isGhostStatus(status: JobStatus): boolean {
  return status === "cancelled" || status === "rescheduled";
}

export function daySummary(jobs: Job[]) {
  const active = jobs.filter((job) => !isGhostStatus(job.status));
  const done = active.filter((job) => job.status === "done").length;
  return {
    total: active.length,
    scheduled: active.filter((job) => job.status === "scheduled").length,
    enRoute: active.filter((job) => job.status === "en_route").length,
    inProgress: active.filter((job) => job.status === "in_progress").length,
    paused: active.filter((job) => job.status === "paused").length,
    done,
    unassigned: active.filter((job) => !job.crewId && !job.assigneeId).length,
    highPriority: active.filter(
      (job) => job.priority === "high" || job.priority === "urgent",
    ).length,
    completedOf: `${done} of ${active.length} stops completed`,
    ghosts: jobs.filter((job) => isGhostStatus(job.status)).length,
    onDemand: active.filter((job) => job.onDemand).length,
    live:
      active.filter(
        (job) => job.status === "in_progress" || job.status === "paused",
      ).length,
  };
}

export type SuggestStartResult = {
  time: string;
  label: string;
  routeNote: string | null;
};

/** Crew-day suggested start — free at workStart, else after last stop + drive. */
export function suggestStartTime(
  dayJobs: Job[],
  crew:
    | { workStart?: string; startLocation?: string }
    | null
    | undefined,
  excludeJobId?: string | null,
): SuggestStartResult {
  const workStart =
    crew?.workStart && /^\d{2}:\d{2}$/.test(crew.workStart)
      ? crew.workStart
      : "08:00";
  const routeNote =
    crew && !(crew.startLocation || "").trim()
      ? "No route to work from yet — add a crew start address."
      : null;

  const active = dayJobs
    .filter(
      (job) =>
        !isGhostStatus(job.status) &&
        job.status !== "done" &&
        job.id !== excludeJobId,
    )
    .sort(
      (a, b) =>
        minutesFromMidnight(a.startTime) - minutesFromMidnight(b.startTime),
    );

  if (!active.length) {
    return {
      time: workStart,
      label: `Suggested (crew start): ${formatTime(workStart)}`,
      routeNote,
    };
  }

  const last = active[active.length - 1];
  const buffer = Math.max(0, last.driveMinutes ?? 15);
  const after = endTime(last.startTime, last.durationMinutes + buffer);
  return {
    time: after,
    label: `Suggested after last stop: ${formatTime(after)}`,
    routeNote,
  };
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function monthMatrix(isoDate: string): (string | null)[][] {
  const [y, m] = isoDate.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const startDow = first.getUTCDay();
  const mondayOffset = startDow === 0 ? -6 : 1 - startDow;
  const start = new Date(Date.UTC(y, m - 1, 1 + mondayOffset));
  const weeks: (string | null)[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: (string | null)[] = [];
    for (let d = 0; d < 7; d++) {
      const cell = new Date(start);
      cell.setUTCDate(start.getUTCDate() + w * 7 + d);
      const iso = cell.toISOString().slice(0, 10);
      row.push(iso.startsWith(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`) ? iso : iso);
    }
    weeks.push(row);
  }
  // Keep 6 weeks always; mark out-of-month as null for styling via caller checking month
  return weeks.map((row) =>
    row.map((iso) => {
      if (!iso) return null;
      const belongs = iso.slice(0, 7) === `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
      return belongs ? iso : iso; // still return iso; UI dims out-of-month
    }),
  );
}

export function formatMonthHeading(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function formatWeekRange(isoDate: string): string {
  const days = weekDates(isoDate);
  const a = formatDayShort(days[0]);
  const b = formatDayShort(days[6]);
  return `${a} – ${b}`;
}

export function minutesFromMidnight(hhmm: string): number {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return 0;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Move by calendar months. A month without that day uses its last day. */
export function addMonthsIso(
  isoDate: string,
  months: number,
  dayOfMonth = Number(isoDate.slice(8, 10)),
): string {
  const [y, m] = isoDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  const date = new Date(Date.UTC(y, m - 1 + months, Math.min(dayOfMonth, lastDay)));
  return date.toISOString().slice(0, 10);
}

export function onDemandJobs(jobs: Job[]): Job[] {
  return jobs
    .filter(
      (job) =>
        job.kind === "job" &&
        (job.onDemand || job.recurrence === "on_demand") &&
        !isGhostStatus(job.status) &&
        job.status !== "done",
    )
    .sort(compareJobs);
}

export function dispatchJobs(
  jobIds: string[],
  opts: {
    date: string;
    crewId?: string | null;
    assigneeId?: string | null;
    /** crew = keep/set crew; solo = clear crew, set tech; unassign = clear both */
    mode?: "crew" | "solo" | "unassign";
  },
): ScheduleState {
  const state = readStorage();
  const now = new Date().toISOString();
  const idSet = new Set(jobIds);
  const mode = opts.mode || (opts.assigneeId && !opts.crewId ? "solo" : "crew");
  const beforeById = new Map(
    state.jobs.filter((job) => idSet.has(job.id)).map((job) => [job.id, job]),
  );
  const jobs = state.jobs.map((job) => {
    if (!idSet.has(job.id)) return job;
    let crewId = job.crewId;
    let assigneeId = job.assigneeId;
    if (mode === "unassign") {
      crewId = null;
      assigneeId = null;
    } else if (mode === "solo") {
      crewId = null;
      assigneeId =
        opts.assigneeId !== undefined ? opts.assigneeId : job.assigneeId;
    } else {
      crewId = opts.crewId !== undefined ? opts.crewId : job.crewId;
      if (opts.assigneeId !== undefined) assigneeId = opts.assigneeId;
    }
    const active = job.status === "in_progress" || job.status === "paused";
    const elapsedMs = active
      ? onSiteElapsedMs(job, Date.now())
      : Math.max(0, job.onSiteAccumulatedMs || 0);
    return handoffVisitStretch(job, {
      ...job,
      date: opts.date,
      rescheduledFrom: movedFrom(job, opts.date),
      crewId,
      assigneeId,
      status: active ? job.status : ("scheduled" as JobStatus),
      onSiteAccumulatedMs: active ? elapsedMs : job.onSiteAccumulatedMs,
      startedAt:
        active && job.status === "in_progress" ? now : job.startedAt,
      onDemand: false,
      sortOrder: sortOrderForStartTime(
        opts.date,
        job.startTime || "08:00",
        job.id,
        state.jobs,
      ),
      updatedAt: now,
    });
  });
  const next = writeStorage({ ...state, jobs });
  for (const job of next.jobs) {
    const before = beforeById.get(job.id);
    if (
      before &&
      (before.assigneeId ?? null) !== (job.assigneeId ?? null) &&
      activeVisit(before)
    ) {
      syncVisitTimesheet(job.id);
    }
  }
  return next;
}

export type ConflictKind = "overlap" | "double_book";

export type ConflictWarning = {
  jobId: string;
  otherJobId: string;
  kind: ConflictKind;
  lane: "crew" | "assignee";
  message: string;
};

export type LaneLoad = {
  stopCount: number;
  bookedMinutes: number;
  capacityMinutes: number;
  loadPct: number;
  level: "light" | "steady" | "heavy" | "over";
};

export type DispatchLane =
  | {
      kind: "unassigned";
      id: "unassigned";
      jobs: Job[];
      load: LaneLoad;
      conflicts: ConflictWarning[];
    }
  | {
      kind: "crew";
      id: string;
      crew: Crew;
      jobs: Job[];
      load: LaneLoad;
      conflicts: ConflictWarning[];
    }
  | {
      kind: "solo";
      id: string;
      member: TeamMember;
      jobs: Job[];
      load: LaneLoad;
      conflicts: ConflictWarning[];
    };

export function jobTimeWindow(job: Job): { start: number; end: number } {
  const start = minutesFromMidnight(job.startTime);
  return { start, end: start + Math.max(0, job.durationMinutes || 0) };
}

export function jobsOverlap(a: Job, b: Job): boolean {
  if (a.id === b.id || a.date !== b.date) return false;
  if (isGhostStatus(a.status) || isGhostStatus(b.status)) return false;
  if (a.status === "done" || b.status === "done") return false;
  const aw = jobTimeWindow(a);
  const bw = jobTimeWindow(b);
  return aw.start < bw.end && bw.start < aw.end;
}

function conflictPair(
  a: Job,
  b: Job,
  lane: "crew" | "assignee",
): ConflictWarning {
  const sameAssignee =
    Boolean(a.assigneeId) && a.assigneeId === b.assigneeId;
  const kind: ConflictKind = sameAssignee ? "double_book" : "overlap";
  const label =
    kind === "double_book"
      ? "Double-booked tech"
      : lane === "crew"
        ? "Crew time overlap"
        : "Tech time overlap";
  return {
    jobId: a.id,
    otherJobId: b.id,
    kind,
    lane,
    message: `${label}: ${a.title} ↔ ${b.title} (${formatTime(a.startTime)}–${formatTime(endTime(a.startTime, a.durationMinutes))} overlaps ${formatTime(b.startTime)}–${formatTime(endTime(b.startTime, b.durationMinutes))})`,
  };
}

/** Pairwise overlap / double-book warnings inside a lane's job list. */
export function findLaneConflicts(
  jobs: Job[],
  lane: "crew" | "assignee" = "crew",
): ConflictWarning[] {
  const active = jobs
    .filter((job) => !isGhostStatus(job.status) && job.status !== "done")
    .sort(compareJobs);
  const warnings: ConflictWarning[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (!jobsOverlap(a, b)) continue;
      const key = [a.id, b.id].sort().join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push(conflictPair(a, b, lane));
      warnings.push(conflictPair(b, a, lane));
    }
  }
  return warnings;
}

/** Conflicts a set of jobs would create if placed on a target lane. */
export function previewAssignConflicts(
  dayJobs: Job[],
  movingIds: string[],
  target: { crewId?: string | null; assigneeId?: string | null },
): ConflictWarning[] {
  const moving = new Set(movingIds);
  const candidates = dayJobs.filter((job) => {
    if (moving.has(job.id)) return true;
    if (target.crewId && job.crewId === target.crewId) return true;
    if (target.assigneeId && job.assigneeId === target.assigneeId) return true;
    return false;
  });
  const projected = candidates.map((job) => {
    if (!moving.has(job.id)) return job;
    return {
      ...job,
      crewId: target.crewId ?? null,
      assigneeId:
        target.assigneeId !== undefined ? target.assigneeId : job.assigneeId,
    };
  });
  const lane = target.assigneeId && !target.crewId ? "assignee" : "crew";
  return findLaneConflicts(projected, lane).filter((warning) =>
    moving.has(warning.jobId),
  );
}

export function laneLoad(
  jobs: Job[],
  workStart = "08:00",
  workEnd = "17:00",
): LaneLoad {
  const active = jobs.filter(
    (job) => !isGhostStatus(job.status) && job.status !== "done",
  );
  const bookedMinutes = active.reduce(
    (sum, job) => sum + Math.max(0, job.durationMinutes || 0),
    0,
  );
  const start = minutesFromMidnight(workStart);
  const end = minutesFromMidnight(workEnd);
  const capacityMinutes = Math.max(60, end > start ? end - start : 8 * 60);
  const loadPct = Math.round((bookedMinutes / capacityMinutes) * 100);
  let level: LaneLoad["level"] = "light";
  if (loadPct >= 100) level = "over";
  else if (loadPct >= 85) level = "heavy";
  else if (loadPct >= 45) level = "steady";
  return {
    stopCount: active.length,
    bookedMinutes,
    capacityMinutes,
    loadPct,
    level,
  };
}

export function unassignedPool(jobs: Job[], date?: string | null): Job[] {
  return jobs
    .filter((job) => {
      if (date && job.date !== date) return false;
      if (isGhostStatus(job.status) || job.status === "done") return false;
      return !job.crewId && !job.assigneeId;
    })
    .sort(compareJobs);
}

export function jobsForSoloTech(jobs: Job[], memberId: string, date?: string | null): Job[] {
  return jobs
    .filter((job) => {
      if (date && job.date !== date) return false;
      if (isGhostStatus(job.status)) return false;
      return !job.crewId && job.assigneeId === memberId;
    })
    .sort(compareJobs);
}

export function dispatchLanes(
  jobs: Job[],
  crews: Crew[],
  soloTechs: TeamMember[],
  date: string,
): DispatchLane[] {
  const dayJobs = jobs.filter((job) => job.date === date && !isGhostStatus(job.status));
  const crewIds = new Set(crews.map((crew) => crew.id));
  const soloIds = new Set(soloTechs.map((member) => member.id));
  const placed = new Set<string>();
  for (const job of dayJobs) {
    if (job.crewId && crewIds.has(job.crewId)) placed.add(job.id);
    else if (!job.crewId && job.assigneeId && soloIds.has(job.assigneeId)) {
      placed.add(job.id);
    } else if (!job.crewId && !job.assigneeId) {
      placed.add(job.id);
    }
  }
  const leftover = dayJobs.filter(
    (job) => job.status !== "done" && !placed.has(job.id),
  );
  const pool = [...unassignedPool(dayJobs, date), ...leftover].sort(compareJobs);
  const lanes: DispatchLane[] = [
    {
      kind: "unassigned",
      id: "unassigned",
      jobs: pool,
      load: laneLoad(pool, "08:00", "17:00"),
      conflicts: [],
    },
  ];

  for (const crew of crews) {
    const crewJobs = dayJobs
      .filter((job) => job.crewId === crew.id)
      .sort(compareJobs);
    const conflicts = findLaneConflicts(crewJobs, "crew");
    lanes.push({
      kind: "crew",
      id: crew.id,
      crew,
      jobs: crewJobs,
      load: laneLoad(crewJobs, crew.workStart, crew.workEnd),
      conflicts,
    });
  }

  for (const member of soloTechs) {
    const soloJobs = jobsForSoloTech(dayJobs, member.id, date);
    const conflicts = findLaneConflicts(soloJobs, "assignee");
    const start = "08:00";
    const end = "17:00";
    lanes.push({
      kind: "solo",
      id: member.id,
      member,
      jobs: soloJobs,
      load: laneLoad(soloJobs, start, end),
      conflicts,
    });
  }

  return lanes;
}

export function conflictsForJob(
  warnings: ConflictWarning[],
  jobId: string,
): ConflictWarning[] {
  return warnings.filter((warning) => warning.jobId === jobId);
}

export function loadLevelLabel(level: LaneLoad["level"]): string {
  switch (level) {
    case "over":
      return "Overbooked";
    case "heavy":
      return "Heavy";
    case "steady":
      return "Steady";
    default:
      return "Light";
  }
}

export function createNonServiceStop(input: {
  title: string;
  address: string;
  durationMinutes: number;
  date: string;
  startTime?: string;
  crewId?: string | null;
  assigneeId?: string | null;
  lat?: number | null;
  lng?: number | null;
}): Job {
  const startTime = input.startTime || "12:00";
  const crewId = input.crewId || null;
  const assigneeId = crewId ? input.assigneeId || null : input.assigneeId || null;
  const job = emptyJob({
    kind: "stop",
    title: input.title.trim() || "Stop",
    address: input.address.trim(),
    durationMinutes: Math.max(5, input.durationMinutes || 30),
    date: input.date,
    startTime,
    crewId,
    assigneeId: crewId ? assigneeId : assigneeId,
    sortOrder: nextSortOrderForDate(input.date),
    service: "",
    customerId: null,
    siteId: null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
  });
  upsertJob(job);
  return job;
}

export function filterJobs(
  jobs: Job[],
  opts: {
    date?: string | null;
    dates?: string[] | null;
    query?: string;
    filters?: ScheduleFilter[];
    crewId?: string | null;
    assigneeId?: string | null;
    customers?: Customer[];
    /** When true, keep cancelled + rescheduled on the board / calendar. */
    showCancelledRescheduled?: boolean;
  },
): Job[] {
  const query = (opts.query || "").trim().toLowerCase();
  const filters = opts.filters || [];
  const customers = opts.customers || getCustomersSnapshot().customers;
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const showGhosts = Boolean(opts.showCancelledRescheduled);

  let result = jobs.slice();

  if (opts.date) {
    result = result.filter((job) => job.date === opts.date);
  } else if (opts.dates?.length) {
    const set = new Set(opts.dates);
    result = result.filter((job) => set.has(job.date));
  }

  if (opts.crewId) {
    result = result.filter((job) => job.crewId === opts.crewId);
  }
  if (opts.assigneeId) {
    result = result.filter((job) => job.assigneeId === opts.assigneeId);
  }

  if (query) {
    result = result.filter((job) => {
      const customer = job.customerId
        ? customerById.get(job.customerId)
        : undefined;
      const site = customer?.sites.find((s) => s.id === job.siteId);
      const hay = [
        job.title,
        job.service,
        job.address,
        job.notes,
        job.internalNotes,
        customer ? displayName(customer) : "",
        site ? siteLabel(site) : "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  }

  if (filters.length) {
    result = result.filter((job) => {
      const customer = job.customerId
        ? customerById.get(job.customerId)
        : undefined;
      return filters.every((filter) => {
        switch (filter) {
          case "scheduled":
          case "en_route":
          case "in_progress":
          case "paused":
          case "done":
          case "cancelled":
          case "rescheduled":
            return job.status === filter;
          case "unassigned":
            return !job.crewId && !job.assigneeId;
          case "high_priority":
            return job.priority === "high" || job.priority === "urgent";
          case "overdue":
            return isOverdue(job);
          case "on_demand":
            return job.onDemand || job.recurrence === "on_demand";
          case "residential":
            return customer?.customerType === "residential";
          case "commercial":
            return customer?.customerType === "commercial";
          case "flat_rate":
            return (
              job.kind === "job" &&
              (job.billingType || "time_and_materials") === "flat_rate"
            );
          case "time_and_materials":
            return (
              job.kind === "job" &&
              (job.billingType || "time_and_materials") === "time_and_materials"
            );
          default:
            return true;
        }
      });
    });
  } else if (!showGhosts) {
    result = result.filter(
      (job) => job.status !== "cancelled" && job.status !== "rescheduled",
    );
  }

  return result.sort(compareJobs);
}

export function nextSortOrderForDate(date: string, jobs?: Job[]): number {
  const list = (jobs || readStorage().jobs).filter((job) => job.date === date);
  if (!list.length) return 10;
  return Math.max(...list.map((job) => job.sortOrder)) + 10;
}

/** Place a job among same-day stops by start time (stable for ties). */
export function sortOrderForStartTime(
  date: string,
  startTime: string,
  excludeId?: string,
  jobs?: Job[],
): number {
  const list = (jobs || readStorage().jobs)
    .filter(
      (job) =>
        job.date === date &&
        job.status !== "cancelled" &&
        job.status !== "rescheduled" &&
        job.id !== excludeId,
    )
    .sort(compareJobs);
  if (!list.length) return 10;
  const earlier = list.filter((job) => job.startTime <= startTime);
  if (!earlier.length) return Math.max(5, list[0].sortOrder - 10);
  const later = list.find((job) => job.startTime > startTime);
  const prev = earlier[earlier.length - 1];
  if (!later) return prev.sortOrder + 10;
  if (later.sortOrder > prev.sortOrder + 1) {
    return Math.floor((prev.sortOrder + later.sortOrder) / 2);
  }
  return prev.sortOrder + 5;
}

export function statusTone(status: JobStatus): string {
  switch (status) {
    case "scheduled":
      return "tone-scheduled";
    case "en_route":
      return "tone-en-route";
    case "in_progress":
      return "tone-progress";
    case "paused":
      return "tone-paused";
    case "done":
      return "tone-done";
    case "cancelled":
      return "tone-cancelled";
    case "rescheduled":
      return "tone-rescheduled";
    default:
      return "";
  }
}

export function priorityTone(priority: JobPriority): string {
  if (priority === "urgent") return "prio-urgent";
  if (priority === "high") return "prio-high";
  return "prio-normal";
}
