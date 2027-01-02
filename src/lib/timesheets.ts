/** Timesheets + job costing — visit time → entries, OT/pay-period prep, margins. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  findInvoiceForJob,
  formatMoney as formatInvoiceMoney,
  getInvoicesSnapshot,
  invoiceRevenueCents,
  laborHoursFromMs,
  laborRateCentsFor,
  type Invoice,
} from "@/lib/invoices";
import {
  currentVisitStretches,
  formatOnSiteClock,
  getJob,
  getScheduleSnapshot,
  memberStretchMs,
  onSiteElapsedMs,
  scheduleTimeZone,
  stretchesFromRecordedRows,
  stretchDurationMs,
  subscribeSchedule,
  upsertJob,
  visitStretchClockMs,
  type Job,
  type VisitStretch,
} from "@/lib/schedule";
import { getInventorySnapshot } from "@/lib/inventory";
import { expensesCostCentsForJob } from "@/lib/expenses";
import { getSettingsSnapshot } from "@/lib/settings";
import {
  getTeamSnapshot,
  memberDisplayName,
  type TeamMember,
} from "@/lib/team";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceSaveFailed,
  workspaceWritesSettled,
} from "@/lib/workspace/store";
import { readTable } from "@/lib/workspace/price-free";
import { createEntityId } from "@/lib/ids";
import {
  flowEmitTimesheetCreated,
  flowEmitTimesheetStatus,
} from "@/lib/flow/emitters";
import {
  isFieldTech,
  isOfficeOrAbove,
  type MembershipRole,
} from "@/lib/permissions";
import { timesheetRowIsOpen } from "@/lib/timesheet-week";

export type TimesheetSource = "visit" | "manual";
export type TimesheetStatus = "draft" | "submitted" | "approved" | "locked";

/** Weekly OT threshold (hours) for in-app payroll prep — not a live payroll rule. */
export const WEEKLY_OT_THRESHOLD_HOURS = 40;
/** FLSA-style time-and-a-half multiplier for OT cost preview. */
export const OT_COST_MULTIPLIER = 1.5;

export type TimesheetEntry = {
  id: string;
  memberId: string | null;
  jobId: string | null;
  /** 1-based visit index when from a multi-visit WO. */
  visitIndex: number | null;
  /** Local calendar date YYYY-MM-DD. */
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number;
  /** Quarter-hour billable/payroll hours. */
  hours: number;
  source: TimesheetSource;
  status: TimesheetStatus;
  notes: string;
  /** Snapshot of tech cost rate ($/hr cents) at sync time. */
  costRateCents: number | null;
  /** Snapshot of billable labor rate used ($/hr cents). */
  billRateCents: number | null;
  createdAt: string;
  updatedAt: string;
};

export type TimesheetsState = {
  entries: TimesheetEntry[];
  updatedAt: string | null;
};

export type JobCosting = {
  jobId: string;
  job: Job | null;
  hours: number;
  durationMs: number;
  laborCostCents: number;
  partsCostCents: number;
  expensesCostCents: number;
  totalCostCents: number;
  billableCents: number;
  marginCents: number;
  marginPct: number | null;
  entries: TimesheetEntry[];
  invoice: Invoice | null;
  missingCostRate: boolean;
  /** True while the visit clock is still running — labor cost waits. */
  laborHeld: boolean;
};

export type PayPeriod = {
  /** Inclusive Monday YYYY-MM-DD. */
  start: string;
  /** Inclusive Sunday YYYY-MM-DD. */
  end: string;
  label: string;
};

export type MemberPeriodRollup = {
  memberId: string | null;
  memberName: string;
  totalHours: number;
  regularHours: number;
  otHours: number;
  regularCostCents: number;
  otCostCents: number;
  totalCostCents: number;
  billableLaborCents: number;
  entryCount: number;
  draftCount: number;
  submittedCount: number;
  approvedCount: number;
  lockedCount: number;
  missingCostRate: boolean;
  entries: TimesheetEntry[];
};

export const TIMESHEETS_STORAGE_KEY = "proflow.timesheets.v1";
export const TIMESHEETS_CHANGE_EVENT = "proflow-timesheets-change";

/**
 * Bill rate for time on a job: the job's customer override, else the shop
 * labor rate, else null (not set — no invented default).
 */
function billRateCentsForJob(job: Job | null | undefined): number | null {
  const customer = job?.customerId
    ? getCustomersSnapshot().customers.find((item) => item.id === job.customerId)
    : null;
  return laborRateCentsFor(customer);
}

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createTimesheetId(prefix = "ts"): string {
  return id(prefix);
}

function nowIso(): string {
  return new Date().toISOString();
}

export function formatMoney(cents: number): string {
  return formatInvoiceMoney(cents);
}

export function formatHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "0h";
  const rounded = Math.round(hours * 100) / 100;
  return `${rounded}h`;
}

/** Timesheet duration as `0h 00m`. */
export function formatHoursMinutes(ms: number): string {
  const totalMin = Math.max(0, Math.floor((Number(ms) || 0) / 60_000));
  const hours = Math.floor(totalMin / 60);
  const minutes = totalMin % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function formatDurationClock(ms: number): string {
  return formatOnSiteClock(ms);
}

/**
 * Hourly cost rate from team pay stub.
 * Hourly → payRateCents; salary → annual / 2080; piece/none → null.
 */
export function hourlyCostRateCents(
  member: Pick<TeamMember, "payType" | "payRateCents"> | null | undefined,
): number | null {
  if (!member || member.payRateCents == null || member.payType === "none") {
    return null;
  }
  if (member.payType === "hourly") return member.payRateCents;
  if (member.payType === "salary") {
    return Math.round(member.payRateCents / 2080);
  }
  return null;
}

export function laborCostCents(
  hours: number,
  costRateCents: number | null | undefined,
): number {
  if (!hours || !costRateCents || costRateCents <= 0) return 0;
  return Math.round(hours * costRateCents);
}

export function otLaborCostCents(
  otHours: number,
  costRateCents: number | null | undefined,
): number {
  if (!otHours || !costRateCents || costRateCents <= 0) return 0;
  return Math.round(otHours * costRateCents * OT_COST_MULTIPLIER);
}

export function billableLaborCents(
  hours: number,
  billRateCents: number | null | undefined,
): number {
  const rate = billRateCents ?? 0;
  if (!hours || rate <= 0) return 0;
  return Math.round(hours * rate);
}

function parseDateParts(isoDate: string): { y: number; m: number; d: number } {
  const [y, m, d] = isoDate.split("-").map((part) => Number(part));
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

/** Monday-start pay week containing `workDate` (YYYY-MM-DD). */
export function payPeriodContaining(workDate: string): PayPeriod {
  const date = utcDateFromIso(workDate || todayIsoDate());
  const day = date.getUTCDay(); // 0 Sun … 6 Sat
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const start = new Date(date);
  start.setUTCDate(date.getUTCDate() + mondayOffset);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const startIso = formatIsoDate(start);
  const endIso = formatIsoDate(end);
  const label = `${formatPeriodDay(startIso)} – ${formatPeriodDay(endIso)}`;
  return { start: startIso, end: endIso, label };
}

export function shiftPayPeriod(period: PayPeriod, deltaWeeks: number): PayPeriod {
  const start = utcDateFromIso(period.start);
  start.setUTCDate(start.getUTCDate() + deltaWeeks * 7);
  return payPeriodContaining(formatIsoDate(start));
}

export function todayIsoDate(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: scheduleTimeZone(),
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatPeriodDay(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(utcDateFromIso(isoDate));
  } catch {
    return isoDate;
  }
}

/**
 * Split a chronological hour stream into regular vs OT against the weekly
 * threshold (default 40h). Used for pay-period prep — not live payroll.
 */
export function splitRegularAndOtHours(
  hoursSequence: number[],
  threshold = WEEKLY_OT_THRESHOLD_HOURS,
): { regularHours: number; otHours: number } {
  let remainingRegular = threshold;
  let regularHours = 0;
  let otHours = 0;
  for (const raw of hoursSequence) {
    const hours = Math.max(0, Number(raw) || 0);
    if (hours <= 0) continue;
    const intoRegular = Math.min(hours, Math.max(0, remainingRegular));
    regularHours += intoRegular;
    otHours += hours - intoRegular;
    remainingRegular -= intoRegular;
  }
  return {
    regularHours: Math.round(regularHours * 100) / 100,
    otHours: Math.round(otHours * 100) / 100,
  };
}

/** Team member linked to the signed-in Auth user (invite accept / roster link). */
export function linkedTeamMemberId(): string | null {
  const ws = getWorkspaceState();
  if (ws.userId) {
    const member = getTeamSnapshot().members.find(
      (row) => row.authUserId === ws.userId,
    );
    return member?.id ?? null;
  }
  // Local preview has no Auth user. Field-tech preview still needs a roster row.
  if (!ws.orgId && isFieldTech(ws.membershipRole)) {
    const members = getTeamSnapshot().members;
    return (
      members.find((member) => member.id === "mem-jordan")?.id ??
      members.find((member) => member.status === "active")?.id ??
      null
    );
  }
  return null;
}

/** Entries a tech may act on in the client (own rows). Office+ sees all. */
export function visibleEntriesForRole(
  entries: TimesheetEntry[],
  opts?: { role?: MembershipRole | null; memberId?: string | null },
): TimesheetEntry[] {
  const role: MembershipRole | null =
    opts?.role !== undefined
      ? opts.role
      : getWorkspaceState().membershipRole;
  if (!isFieldTech(role)) return entries;
  const memberId = opts?.memberId ?? linkedTeamMemberId();
  if (!memberId) return [];
  return entries.filter((entry) => entry.memberId === memberId);
}

function shopTimeZone(): string {
  try {
    return getSettingsSnapshot().timezone || "America/Los_Angeles";
  } catch {
    return "America/Los_Angeles";
  }
}

export function timesheetShopLocalDate(
  iso: string | null | undefined,
): string | null {
  return shopLocalDate(iso);
}

function shopLocalDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: shopTimeZone(),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** New visit rows use the shop-local day the clock started. Existing rows keep their date. */
function workDateFromJob(job: Job, existing?: TimesheetEntry | null): string {
  if (existing?.workDate) return existing.workDate;
  return (
    shopLocalDate(job.startedAt) ||
    shopLocalDate(job.completedAt) ||
    shopLocalDate(new Date().toISOString()) ||
    new Date().toISOString().slice(0, 10)
  );
}

function findMember(memberId: string | null | undefined): TeamMember | null {
  if (!memberId) return null;
  return (
    getTeamSnapshot().members.find((member) => member.id === memberId) ?? null
  );
}

function visitClockIsOpen(job: Job): boolean {
  return job.status === "in_progress" || job.status === "paused";
}

function visitDurationMs(job: Job, nowMs = Date.now()): number {
  if (job.status === "in_progress") return onSiteElapsedMs(job, nowMs);
  return Math.max(0, Math.round(job.onSiteAccumulatedMs || 0));
}

function visitEndedAt(job: Job): string | null {
  if (job.status === "in_progress") return null;
  if (job.status === "paused") return job.pausedAt;
  if (job.status === "cancelled") return job.completedAt || job.pausedAt;
  return job.completedAt;
}

function visitSlotStatus(job: Job, visitIndex: number | null | undefined): string {
  const index = visitIndex || job.currentVisitIndex || 1;
  const slot = (job.visits || []).find((visit) => visit.index === index);
  if (slot?.status === "done" || slot?.status === "cancelled") return slot.status;
  if ((job.currentVisitIndex || 1) === index) return job.status;
  return slot?.status || "";
}

/** Submit, approve, and lock wait until that visit is completed or cancelled. */
export function visitTimesheetReviewReady(
  entry: Pick<TimesheetEntry, "source" | "jobId" | "visitIndex"> | null | undefined,
): boolean {
  if (!entry || entry.source !== "visit" || !entry.jobId) return true;
  const job = getJob(entry.jobId);
  if (!job) return false;
  const visitIndex = entry.visitIndex || job.currentVisitIndex || 1;
  if (
    visitIndex === (job.currentVisitIndex || 1) &&
    visitClockIsOpen(job)
  ) {
    return false;
  }
  const status = visitSlotStatus(job, entry.visitIndex);
  return status === "done" || status === "cancelled";
}

export function visitTimesheetRowId(
  jobId: string,
  visitIndex: number,
  memberId?: string | null,
  primary = true,
): string {
  const base = `ts-visit-${jobId}-v${visitIndex}`;
  if (primary || !memberId) return base;
  return `${base}-${memberId}`;
}

function visitRowsForJob(
  entries: TimesheetEntry[],
  jobId: string,
  visitIndex: number,
): TimesheetEntry[] {
  return entries.filter(
    (entry) =>
      entry.source === "visit" &&
      entry.jobId === jobId &&
      (entry.visitIndex || 1) === visitIndex,
  );
}

function rowIsFrozen(status: TimesheetStatus): boolean {
  return status === "submitted" || status === "approved" || status === "locked";
}

function entryFromJob(
  job: Job,
  existing?: TimesheetEntry | null,
  opts?: { durationMs?: number; id?: string; memberId?: string | null },
): TimesheetEntry | null {
  if (job.kind === "stop" || job.kind === "assessment") return null;
  const open = visitClockIsOpen(job);
  const durationMs =
    opts?.durationMs ?? visitDurationMs(job);
  if (durationMs <= 0 && !open && job.status !== "cancelled") return null;
  if (job.status === "cancelled" && !existing && durationMs <= 0) return null;

  const hours = durationMs > 0 ? laborHoursFromMs(durationMs) : 0;
  const memberId =
    opts && "memberId" in opts
      ? (opts.memberId ?? null)
      : (existing?.memberId ?? job.assigneeId);
  const member = findMember(memberId);
  const costRate = existing?.costRateCents ?? hourlyCostRateCents(member);
  const now = nowIso();
  const visitIndex = job.currentVisitIndex || 1;

  return {
    id:
      existing?.id ??
      opts?.id ??
      visitTimesheetRowId(job.id, visitIndex),
    memberId,
    jobId: job.id,
    visitIndex,
    workDate: workDateFromJob(job, existing),
    startedAt: existing?.startedAt ?? job.startedAt,
    endedAt: visitEndedAt(job),
    durationMs,
    hours,
    source: "visit",
    status: "draft",
    notes: job.service
      ? `On-site — ${job.service}`
      : `On-site — ${job.title || "Visit"}`,
    costRateCents: costRate,
    billRateCents: billRateCentsForJob(job),
    createdAt: now,
    updatedAt: now,
  };
}

/** Who is working this visit: the open stretch, or the named tech when none is open. */
function visitWorkerId(job: Job): string | null {
  const open = currentVisitStretches(job).find((stretch) => stretch.toMs == null);
  if (open) return open.memberId ?? null;
  return job.assigneeId;
}

/** True when this visit-sourced row still has a running on-site clock. */
export function visitTimerIsRunning(
  entry: Pick<
    TimesheetEntry,
    "source" | "jobId" | "visitIndex" | "memberId" | "endedAt"
  > | null | undefined,
): boolean {
  if (!entry || entry.source !== "visit" || !entry.jobId) return false;
  const job = getJob(entry.jobId);
  if (!job || job.status !== "in_progress") return false;
  const visitIndex = job.currentVisitIndex || 1;
  if (entry.visitIndex != null && entry.visitIndex !== visitIndex) return false;
  const workerId = visitWorkerId(job);
  if (entry.memberId && workerId && entry.memberId !== workerId) {
    return false;
  }
  if ("endedAt" in entry && entry.endedAt) return false;
  return true;
}

/** Overlay live visit duration onto a running row without persisting ticks. */
export function overlayLiveDuration(
  entry: TimesheetEntry,
  nowMs = Date.now(),
): TimesheetEntry {
  if (!visitTimerIsRunning(entry) || !entry.jobId) return entry;
  const job = getJob(entry.jobId);
  if (!job) return entry;
  const durationMs = memberStretchMs(
    job,
    entry.memberId,
    visitStretchClockMs(job, nowMs),
  );
  return {
    ...entry,
    durationMs,
    hours: durationMs > 0 ? laborHoursFromMs(durationMs) : 0,
    endedAt: null,
  };
}

export function withLiveDurations(
  entries: TimesheetEntry[],
  nowMs = Date.now(),
): TimesheetEntry[] {
  return entries.map((entry) => overlayLiveDuration(entry, nowMs));
}

export function laborCostHeldForEntry(entry: TimesheetEntry): boolean {
  return visitTimerIsRunning(entry);
}

function cloneDefault(): TimesheetsState {
  return { entries: [], updatedAt: null };
}

function normalizeEntry(raw: unknown): TimesheetEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const durationRaw =
    typeof row.durationMs === "number"
      ? row.durationMs
      : typeof row.durationMs === "string"
        ? Number(row.durationMs)
        : 0;
  const durationMs = Number.isFinite(durationRaw)
    ? Math.max(0, Math.round(durationRaw))
    : 0;
  const hours =
    typeof row.hours === "number" && row.hours > 0
      ? row.hours
      : laborHoursFromMs(durationMs);
  const source: TimesheetSource =
    row.source === "manual" ? "manual" : "visit";
  const status: TimesheetStatus =
    row.status === "approved" ||
    row.status === "locked" ||
    row.status === "submitted"
      ? row.status
      : "draft";
  return {
    id:
      typeof row.id === "string" && row.id
        ? row.id
        : createTimesheetId(),
    memberId: typeof row.memberId === "string" ? row.memberId : null,
    jobId: typeof row.jobId === "string" ? row.jobId : null,
    visitIndex:
      typeof row.visitIndex === "number" ? row.visitIndex : null,
    workDate:
      typeof row.workDate === "string" && row.workDate
        ? row.workDate
        : nowIso().slice(0, 10),
    startedAt: typeof row.startedAt === "string" ? row.startedAt : null,
    endedAt: typeof row.endedAt === "string" ? row.endedAt : null,
    durationMs,
    hours,
    source,
    status,
    notes: typeof row.notes === "string" ? row.notes : "",
    costRateCents:
      typeof row.costRateCents === "number" ? row.costRateCents : null,
    billRateCents:
      typeof row.billRateCents === "number" ? row.billRateCents : null,
    createdAt:
      typeof row.createdAt === "string" ? row.createdAt : nowIso(),
    updatedAt:
      typeof row.updatedAt === "string" ? row.updatedAt : nowIso(),
  };
}

function parseState(raw: string | null): TimesheetsState {
  if (!raw) return cloneDefault();
  try {
    const parsed = JSON.parse(raw) as Partial<TimesheetsState>;
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries
          .map((entry) => normalizeEntry(entry))
          .filter((entry): entry is TimesheetEntry => Boolean(entry))
      : [];
    return {
      entries,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return cloneDefault();
  }
}

let memoryState: TimesheetsState = cloneDefault();
let cachedRaw: string | null = null;
let cachedStorageKey: string | null = null;
const SERVER_SNAPSHOT = cloneDefault();
let hydratedOrgId: string | null = null;
let hydratePromise: Promise<void> | null = null;

function timesheetsStorageKey(orgId: string | null | undefined): string {
  return orgId ? `${TIMESHEETS_STORAGE_KEY}:${orgId}` : TIMESHEETS_STORAGE_KEY;
}

function readLocal(): TimesheetsState {
  if (typeof window === "undefined") return memoryState;
  const ws = getWorkspaceState();
  const key = timesheetsStorageKey(ws.orgId);
  const raw = window.localStorage.getItem(key);
  if (raw === cachedRaw && key === cachedStorageKey) return memoryState;
  cachedRaw = raw;
  cachedStorageKey = key;
  memoryState = parseState(raw);
  return memoryState;
}

let lastSyncError: string | null = null;

export function getTimesheetsSyncError(): string | null {
  return lastSyncError;
}

export function noteTimesheetSyncFailure(err: unknown) {
  lastSyncError =
    err instanceof Error ? err.message : "Timesheet hours could not be saved";
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
  }
}

function writeLocal(
  next: TimesheetsState,
  opts?: {
    skipRemote?: boolean;
    upsert?: TimesheetEntry[];
    deleteIds?: string[];
  },
) {
  if (typeof window !== "undefined") {
    const key = timesheetsStorageKey(getWorkspaceState().orgId);
    const raw = window.localStorage.getItem(key);
    if (raw && raw !== cachedRaw) {
      const disk = parseState(raw);
      const byId = new Map(next.entries.map((entry) => [entry.id, entry]));
      const pending = new Set(readPendingSaves());
      for (const row of disk.entries) {
        const incoming = byId.get(row.id);
        if (!incoming) {
          byId.set(row.id, row);
          continue;
        }
        // Unsaved hours stay even when the other copy has a later updated_at.
        if (pending.has(incoming.id) && !rowIsFrozen(row.status)) continue;
        if (rowIsFrozen(row.status) && !rowIsFrozen(incoming.status)) {
          byId.set(row.id, row);
          continue;
        }
        if (row.updatedAt > incoming.updatedAt) byId.set(row.id, row);
      }
      next = { ...next, entries: [...byId.values()] };
    }
  }
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const ws = getWorkspaceState();
    const key = timesheetsStorageKey(ws.orgId);
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    cachedStorageKey = key;
    window.localStorage.setItem(key, raw);
    window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
  }
  if (!opts?.skipRemote && (opts?.upsert?.length || opts?.deleteIds?.length)) {
    const drafts = (opts.upsert ?? []).filter(
      (entry) => !rowIsFrozen(entry.status),
    );
    if (drafts.length && timesheetRemote()) {
      rememberPendingSaves(drafts.map((entry) => entry.id));
    }
    void persistRemoteChanges(drafts, opts.deleteIds ?? []).catch(
      (err) => {
        lastSyncError =
          err instanceof Error ? err.message : "Timesheets sync failed";
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
        }
      },
    );
  }
}

export function getTimesheetsSnapshot(): TimesheetsState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

export function getServerTimesheetsSnapshot(): TimesheetsState {
  return SERVER_SNAPSHOT;
}

export function subscribeTimesheets(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = () => onStoreChange();
  window.addEventListener(TIMESHEETS_CHANGE_EVENT, onEvent);
  const unsubWs = subscribeWorkspace(() => {
    onStoreChange();
  });
  return () => {
    window.removeEventListener(TIMESHEETS_CHANGE_EVENT, onEvent);
    unsubWs();
  };
}

function mergeVisitDraft(
  existing: TimesheetEntry | undefined,
  nextEntry: TimesheetEntry,
): TimesheetEntry {
  if (!existing) return nextEntry;
  return {
    ...nextEntry,
    memberId: existing.memberId,
    workDate: existing.workDate,
    status: existing.status,
    notes: existing.source === "manual" ? existing.notes : nextEntry.notes,
    createdAt: existing.createdAt,
    startedAt: existing.startedAt ?? nextEntry.startedAt,
    updatedAt: nowIso(),
    costRateCents: existing.costRateCents ?? nextEntry.costRateCents,
    billRateCents: existing.billRateCents ?? nextEntry.billRateCents,
  };
}

async function loadVisitTimesheetRows(
  jobId: string,
  visitIndex: number,
): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  const rows = await remote.loadVisit(jobId, visitIndex);
  const state = readLocal();
  const byId = new Map(state.entries.map((entry) => [entry.id, entry]));
  for (const row of rows) {
    const local = byId.get(row.id);
    if (
      local &&
      local.memberId &&
      row.memberId &&
      local.memberId !== row.memberId
    ) {
      byId.set(row.id, row);
      const movedId = visitTimesheetRowId(
        jobId,
        visitIndex,
        local.memberId,
        false,
      );
      if (!byId.has(movedId)) {
        byId.set(movedId, { ...local, id: movedId });
        forgetPendingSaves([local.id]);
        rememberPendingSaves([movedId]);
      }
      continue;
    }
    // Unsaved hours stay. Device clocks are not a reason to drop them.
    // Submitted, approved, and locked rows still win.
    if (
      local &&
      readPendingSaves().includes(local.id) &&
      !rowIsFrozen(row.status)
    ) {
      continue;
    }
    byId.set(row.id, row);
  }
  writeLocal(
    { entries: [...byId.values()], updatedAt: nowIso() },
    { skipRemote: true },
  );
  rehomeCollidingPendingRows(jobId, visitIndex);
}

function rehomeCollidingPendingRows(jobId: string, visitIndex: number) {
  const state = readLocal();
  const rows = visitRowsForJob(state.entries, jobId, visitIndex);
  const pending = new Set(readPendingSaves());
  let changed = false;
  const next = state.entries.map((entry) => {
    if (!pending.has(entry.id) || entry.jobId !== jobId) return entry;
    const owner = rows.find(
      (row) =>
        row.id === entry.id &&
        row.memberId &&
        entry.memberId &&
        row.memberId !== entry.memberId,
    );
    if (!owner || !entry.memberId) return entry;
    changed = true;
    forgetPendingSaves([entry.id]);
    const moved = {
      ...entry,
      id: visitTimesheetRowId(jobId, visitIndex, entry.memberId, false),
      updatedAt: nowIso(),
    };
    rememberPendingSaves([moved.id]);
    return moved;
  });
  if (!changed) return;
  const byId = new Map<string, TimesheetEntry>();
  for (const entry of next) byId.set(entry.id, entry);
  writeLocal(
    { entries: [...byId.values()], updatedAt: nowIso() },
    { skipRemote: true },
  );
}

function deviceMaySaveTimesheet(entry: TimesheetEntry): boolean {
  if (!isFieldTech(getWorkspaceState().membershipRole)) return true;
  const linked = linkedTeamMemberId();
  return Boolean(linked && entry.memberId === linked);
}

function visitIsOpen(job: Job): boolean {
  return job.status === "in_progress" || job.status === "paused";
}

/** One-time stretch list for a visit that was already running before stretches existed. */
function backfillVisitStretches(job: Job): Job {
  if (currentVisitStretches(job).length) return job;
  const open = visitIsOpen(job);
  const clock = visitDurationMs(job);
  if (!open && clock <= 0) return job;
  const visitIndex = job.currentVisitIndex || 1;
  const rows = visitRowsForJob(readLocal().entries, job.id, visitIndex);
  const stretches = stretchesFromRecordedRows(
    rows,
    job.assigneeId,
    clock,
    open,
  );
  if (!stretches.length) return job;
  const visits = (job.visits?.length ? job.visits : []).map((visit) =>
    visit.index === visitIndex ? { ...visit, stretches } : visit,
  );
  const next = {
    ...job,
    visits: visits.length
      ? visits
      : [
          {
            index: visitIndex,
            kind: "diagnose" as const,
            status: job.status,
            date: job.date,
            startTime: job.startTime,
            durationMinutes: job.durationMinutes,
            completedAt: job.completedAt,
            outcome: null,
            notes: "",
            invoiceId: job.invoiceId,
            stretches,
          },
        ],
  };
  upsertJob(next, { skipFlow: true });
  return getJob(job.id) ?? next;
}

function stretchMemberIds(job: Job): Array<string | null> {
  const ids: Array<string | null> = [];
  const seen = new Set<string>();
  for (const stretch of currentVisitStretches(job)) {
    const key = stretch.memberId ?? "";
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(stretch.memberId ?? null);
  }
  return ids;
}

function rowIdForMember(
  job: Job,
  memberId: string | null,
  rows: TimesheetEntry[],
): string | null {
  const visitIndex = job.currentVisitIndex || 1;
  const existing = rows.find((entry) =>
    memberId ? entry.memberId === memberId : !entry.memberId,
  );
  if (existing) return existing.id;
  const primaryId = visitTimesheetRowId(job.id, visitIndex);
  const primary = rows.find((entry) => entry.id === primaryId);
  if (!primary) return primaryId;
  if (memberId && (!primary.memberId || primary.memberId === memberId)) {
    return primaryId;
  }
  if (!memberId) return `${primaryId}-unassigned`;
  return visitTimesheetRowId(job.id, visitIndex, memberId, false);
}

let visitTimesheetQueue: Promise<void> = Promise.resolve();

function enqueueVisitTimesheet<T>(work: () => Promise<T>): Promise<T> {
  const run = visitTimesheetQueue.then(work, work);
  visitTimesheetQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function writeVisitTimesheetLocally(jobId: string): TimesheetEntry | null {
  const current = getJob(jobId);
  if (!current) return null;
  const job = backfillVisitStretches(current);
  const visitIndex = job.currentVisitIndex || 1;
  const state = readLocal();
  const rows = visitRowsForJob(state.entries, job.id, visitIndex);
  const clock = visitStretchClockMs(job);
  let entries = state.entries;
  let focus: TimesheetEntry | null = null;
  const members = stretchMemberIds(job);
  const workerId = visitWorkerId(job);
  if (!members.length && workerId) members.push(workerId);

  for (const memberId of members) {
    const durationMs = memberStretchMs(job, memberId, clock);
    const currentTech = Boolean(memberId) && memberId === workerId;
    if (durationMs <= 0 && !(visitIsOpen(job) && currentTech)) {
      if (!memberId) {
        const empty = entries.find(
          (entry) =>
            entry.source === "visit" &&
            entry.jobId === job.id &&
            (entry.visitIndex || 1) === visitIndex &&
            !entry.memberId &&
            !rowIsFrozen(entry.status),
        );
        if (empty) {
          entries = entries.filter((entry) => entry.id !== empty.id);
          forgetPendingSaves([empty.id]);
        }
      }
      continue;
    }
    const existing = rows.find((entry) =>
      memberId ? entry.memberId === memberId : !entry.memberId,
    );
    if (existing && rowIsFrozen(existing.status)) {
      // Submitted, approved, and locked rows stay as saved, even after a reassignment.
      if (!focus || memberId === workerId) focus = existing;
      continue;
    }
    // A tech device never writes another tech's row, and never writes unassigned time.
    if (!deviceMaySaveTimesheet({ memberId } as TimesheetEntry)) {
      if (existing && memberId === workerId) focus = existing;
      continue;
    }
    const nextId = rowIdForMember(job, memberId, visitRowsForJob(entries, job.id, visitIndex));
    if (!nextId) continue;
    const nextEntry = entryFromJob(job, existing, {
      durationMs,
      id: nextId,
      memberId,
    });
    if (!nextEntry) continue;
    const merged = mergeVisitDraft(existing, nextEntry);
    entries = existing
      ? entries.map((entry) => (entry.id === merged.id ? merged : entry))
      : [...entries, merged];
    const changed =
      !existing ||
      existing.durationMs !== merged.durationMs ||
      existing.memberId !== merged.memberId ||
      existing.endedAt !== merged.endedAt;
    if (timesheetRemote() && changed) rememberPendingSaves([merged.id]);
    if (!existing) flowEmitTimesheetCreated(merged);
    if (memberId === workerId || (!workerId && memberId == null)) {
      focus = merged;
    }
  }

  writeLocal({ ...state, entries }, { skipRemote: true });
  return focus;
}

async function saveVisitRowsAfterRead(jobId: string, visitIndex: number): Promise<void> {
  const pending = new Set(readPendingSaves());
  const rows = visitRowsForJob(readLocal().entries, jobId, visitIndex).filter(
    (entry) =>
      pending.has(entry.id) &&
      !rowIsFrozen(entry.status) &&
      deviceMaySaveTimesheet(entry),
  );
  if (!rows.length) return;
  await persistRemoteChanges(rows, []);
}

/** Upsert visit drafts from the stretches on this visit. Submitted, approved, and locked rows stay put. */
export function syncTimesheetFromJob(jobId: string): Promise<TimesheetEntry | null> {
  return enqueueVisitTimesheet(() => syncTimesheetFromJobNow(jobId));
}

async function syncTimesheetFromJobNow(jobId: string): Promise<TimesheetEntry | null> {
  const job = getJob(jobId);
  if (!job) return null;
  const visitIndex = job.currentVisitIndex || 1;
  const local = writeVisitTimesheetLocally(jobId);
  try {
    await loadVisitTimesheetRows(jobId, visitIndex);
  } catch (err) {
    noteTimesheetSyncFailure(err);
    throw err;
  }
  const saved = writeVisitTimesheetLocally(jobId) ?? local;
  try {
    await saveVisitRowsAfterRead(jobId, visitIndex);
  } catch (err) {
    noteTimesheetSyncFailure(err);
    throw err;
  }
  return saved;
}

/** Called after visit Complete — fire-and-forget safe. */
export function syncTimesheetFromCompletedJob(jobId: string): Promise<TimesheetEntry | null> {
  return syncTimesheetFromJob(jobId);
}

/**
 * A draft visit row with no end time is stale once that member's stretch has ended.
 * Recalculate those rows from the job. Frozen rows stay as saved.
 * A tech phone still writes only that tech's own row.
 */
export async function syncFinishedVisitDrafts(): Promise<void> {
  if (typeof window === "undefined" || !getWorkspaceState().ready) return;
  const jobIds = new Set<string>();
  for (const entry of readLocal().entries) {
    if (entry.source !== "visit" || !entry.jobId) continue;
    if (entry.status !== "draft" || entry.endedAt) continue;
    if (!deviceMaySaveTimesheet(entry)) continue;
    const job = getJob(entry.jobId);
    if (!job) continue;
    const stretches = currentVisitStretches(job).filter(
      (stretch) => (stretch.memberId ?? null) === (entry.memberId ?? null),
    );
    if (!stretches.length || stretches.some((stretch) => stretch.toMs == null)) {
      continue;
    }
    jobIds.add(entry.jobId);
  }
  for (const jobId of jobIds) {
    await syncTimesheetFromJob(jobId);
  }
}

/** Open visit clocks that have no timesheet row yet. Shown for office review; not saved on load. */
export function openVisitClocksWithoutTimesheet(): Job[] {
  const { jobs } = getScheduleSnapshot();
  const entries = readLocal().entries;
  return jobs.filter((job) => {
    if (job.kind === "stop" || job.kind === "assessment") return false;
    if (!visitClockIsOpen(job)) return false;
    const visitIndex = job.currentVisitIndex || 1;
    const workerId = visitWorkerId(job);
    return !visitRowsForJob(entries, job.id, visitIndex).some(
      (entry) => !workerId || entry.memberId === workerId,
    );
  });
}

/** Save each changed row on its own so one bad row cannot block the others. */
export async function saveTimesheetRowsSeparately(
  rows: TimesheetEntry[],
  saveOne: (row: TimesheetEntry) => Promise<void>,
): Promise<{ saved: string[]; failed: string[] }> {
  const saved: string[] = [];
  const failed: string[] = [];
  for (const row of rows) {
    try {
      await saveOne(row);
      saved.push(row.id);
    } catch {
      failed.push(row.id);
    }
  }
  return { saved, failed };
}

export function upsertManualEntry(
  input: Partial<TimesheetEntry> & {
    workDate: string;
    hours: number;
    memberId?: string | null;
    jobId?: string | null;
    notes?: string;
  },
): { ok: true; entry: TimesheetEntry } | { ok: false; reason: string } {
  const hours = Number(input.hours);
  if (!Number.isFinite(hours) || hours <= 0) {
    return { ok: false, reason: "Hours must be greater than zero." };
  }
  if (!input.workDate) {
    return { ok: false, reason: "Work date is required." };
  }

  const role = getWorkspaceState().membershipRole;
  const linkedId = linkedTeamMemberId();
  let memberId = input.memberId ?? null;
  if (isFieldTech(role)) {
    if (!linkedId) {
      return {
        ok: false,
        reason: "Link your roster row before adding time.",
      };
    }
    memberId = linkedId;
  }

  const member = findMember(memberId);
  const costRate =
    typeof input.costRateCents === "number"
      ? input.costRateCents
      : hourlyCostRateCents(member);
  const durationMs = Math.round(hours * 3_600_000);
  const state = readLocal();
  const existing = input.id
    ? state.entries.find((entry) => entry.id === input.id)
    : undefined;
  if (existing?.status === "locked") {
    return { ok: false, reason: "Locked entries cannot be edited." };
  }
  if (existing && isFieldTech(role)) {
    if (existing.memberId !== linkedId || existing.status !== "draft") {
      return { ok: false, reason: "You can only edit your own drafts." };
    }
  }

  const entry: TimesheetEntry = {
    id: existing?.id ?? createTimesheetId("ts-man"),
    memberId: memberId ?? existing?.memberId ?? null,
    jobId: input.jobId ?? existing?.jobId ?? null,
    visitIndex: null,
    workDate: input.workDate,
    startedAt: input.startedAt ?? existing?.startedAt ?? null,
    endedAt: input.endedAt ?? existing?.endedAt ?? null,
    durationMs,
    hours,
    source: "manual",
    status: existing?.status ?? "draft",
    notes: (input.notes ?? existing?.notes ?? "").trim(),
    costRateCents: costRate,
    billRateCents:
      input.billRateCents ??
      existing?.billRateCents ??
      billRateCentsForJob(input.jobId ? getJob(input.jobId) : null),
    createdAt: existing?.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };

  const entries = existing
    ? state.entries.map((row) => (row.id === entry.id ? entry : row))
    : [...state.entries, entry];
  writeLocal({ ...state, entries }, { upsert: [entry] });
  if (!existing) {
    flowEmitTimesheetCreated(entry);
  }
  return { ok: true, entry };
}

async function flushWaitingDraftSave(entryId: string): Promise<boolean> {
  if (!timesheetRemote()) return true;
  const pending = readPendingSaves();
  const row = readLocal().entries.find((entry) => entry.id === entryId);
  if (!row) return false;
  if (!pending.includes(entryId)) return true;
  if (rowIsFrozen(row.status)) {
    forgetPendingSaves([entryId]);
    return true;
  }
  try {
    await reconcilePendingVisits();
    const latest = readLocal().entries.find((entry) => entry.id === entryId) ??
      readLocal().entries.find(
        (entry) =>
          entry.jobId === row.jobId &&
          entry.memberId === row.memberId &&
          (entry.visitIndex || 1) === (row.visitIndex || 1),
      );
    if (!latest) return false;
    await persistRemoteChanges([latest], []);
    if (readPendingSaves().includes(latest.id)) {
      throw new Error("Timesheet hours are still waiting to save.");
    }
    return true;
  } catch (err) {
    const latest = readLocal().entries.find(
      (entry) =>
        entry.jobId === row.jobId &&
        entry.memberId === row.memberId &&
        (entry.visitIndex || 1) === (row.visitIndex || 1),
    );
    rememberPendingSaves([latest?.id ?? entryId]);
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet hours could not be saved";
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
    }
    return false;
  }
}

export async function setTimesheetStatus(
  entryId: string,
  status: TimesheetStatus,
): Promise<boolean> {
  if (!(await flushWaitingDraftSave(entryId))) return false;
  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === entryId);
  if (!existing) return false;
  if (existing.status === "locked" && status !== "locked") return false;
  if (existing.status === status) return true;
  if (status === "draft") return false;
  if (
    (status === "submitted" || status === "approved" || status === "locked") &&
    !visitTimesheetReviewReady(existing)
  ) {
    return false;
  }

  const role = getWorkspaceState().membershipRole;
  const linkedId = linkedTeamMemberId();

  // Tech may only submit (or keep) their own drafts.
  if (isFieldTech(role)) {
    if (!linkedId || existing.memberId !== linkedId) return false;
    if (!(existing.status === "draft" && status === "submitted")) {
      return false;
    }
  } else if (!isOfficeOrAbove(role) && role != null) {
    return false;
  }

  const next: TimesheetEntry = {
    ...existing,
    status,
    updatedAt: nowIso(),
  };
  const entries = state.entries.map((entry) =>
    entry.id === entryId ? next : entry,
  );
  writeLocal({ ...state, entries }, { skipRemote: true });
  try {
    await persistTimesheetStatus(next);
  } catch (err) {
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet status change failed";
    writeLocal({ ...state, entries: state.entries }, { skipRemote: true });
    void refreshTimesheetsFromRemote();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
    }
    return false;
  }

  if (status === "submitted") {
    flowEmitTimesheetStatus(next, "timesheet.submitted");
  } else if (status === "approved") {
    flowEmitTimesheetStatus(next, "timesheet.approved");
  } else if (status === "locked") {
    flowEmitTimesheetStatus(next, "timesheet.locked");
  }
  return true;
}

export function submitTimesheet(entryId: string): Promise<boolean> {
  return setTimesheetStatus(entryId, "submitted");
}

export function approveTimesheet(entryId: string): Promise<boolean> {
  return setTimesheetStatus(entryId, "approved");
}

export function lockTimesheet(entryId: string): Promise<boolean> {
  return setTimesheetStatus(entryId, "locked");
}

/** Office sends a submitted/approved row back to draft for tech fixes. */
export async function reopenTimesheet(entryId: string): Promise<boolean> {
  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === entryId);
  if (!existing) return false;
  if (existing.status === "locked") return false;
  if (existing.status === "draft") return true;
  if (!isOfficeOrAbove(getWorkspaceState().membershipRole)) return false;
  const next = {
    ...existing,
    status: "draft" as const,
    updatedAt: nowIso(),
  };
  const entries = state.entries.map((entry) =>
    entry.id === entryId ? next : entry,
  );
  writeLocal({ ...state, entries }, { skipRemote: true });
  try {
    await persistTimesheetReopen(next);
  } catch (err) {
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet reopen failed";
    writeLocal({ ...state, entries: state.entries }, { skipRemote: true });
    void refreshTimesheetsFromRemote();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
    }
    return false;
  }
  return true;
}

function stretchesForVisit(job: Job, visitIndex: number): VisitStretch[] {
  const visit = (job.visits || []).find((item) => item.index === visitIndex);
  return visit?.stretches ?? [];
}

function memberVisitMs(job: Job, visitIndex: number, memberId: string | null): number {
  const clock = visitStretchClockMs(job);
  return stretchesForVisit(job, visitIndex)
    .filter((stretch) => (stretch.memberId ?? null) === (memberId ?? null))
    .reduce((sum, stretch) => sum + stretchDurationMs(stretch, clock), 0);
}

/** Shorten by moving fromMs so a later save cannot restore the old end. */
function setMemberVisitMs(
  stretches: VisitStretch[],
  memberId: string | null,
  nextMs: number,
  clockMs: number,
): VisitStretch[] {
  const current = stretches
    .filter((stretch) => (stretch.memberId ?? null) === (memberId ?? null))
    .reduce((sum, stretch) => sum + stretchDurationMs(stretch, clockMs), 0);
  if (nextMs === current) return stretches;
  const next = stretches.map((stretch) => ({ ...stretch }));
  if (nextMs < current) {
    let cut = current - nextMs;
    for (let index = next.length - 1; index >= 0 && cut > 0; index -= 1) {
      const stretch = next[index]!;
      if ((stretch.memberId ?? null) !== (memberId ?? null) || stretch.toMs == null) {
        continue;
      }
      const duration = Math.max(0, stretch.toMs - stretch.fromMs);
      const take = Math.min(duration, cut);
      stretch.fromMs += take;
      cut -= take;
    }
    return next;
  }
  let add = nextMs - current;
  for (let index = next.length - 1; index >= 0 && add > 0; index -= 1) {
    const stretch = next[index]!;
    if ((stretch.memberId ?? null) !== (memberId ?? null) || stretch.toMs == null) {
      continue;
    }
    stretch.toMs += add;
    add = 0;
  }
  return next;
}

/** Office correction of a finished visit draft. Approved rows must be reopened first. */
export async function correctFinishedVisitHours(
  entryId: string,
  hours: number,
): Promise<{ ok: true; message?: string } | { ok: false; reason: string }> {
  const role = getWorkspaceState().membershipRole;
  if (!isOfficeOrAbove(role) || isFieldTech(role)) {
    return { ok: false, reason: "Office can correct hours." };
  }
  const nextHours = Number(hours);
  if (!Number.isFinite(nextHours) || nextHours <= 0) {
    return { ok: false, reason: "Hours must be greater than zero." };
  }
  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === entryId);
  if (!existing || existing.source !== "visit" || !existing.jobId) {
    return { ok: false, reason: "That visit time is not on this week." };
  }
  if (existing.status === "locked") {
    return { ok: false, reason: "Locked rows can't be edited." };
  }
  if (existing.status !== "draft") {
    return { ok: false, reason: "Reopen this row before changing the hours." };
  }
  if (!existing.endedAt) {
    return { ok: false, reason: "Finish the visit before changing the hours." };
  }
  const job = getJob(existing.jobId);
  if (!job) return { ok: false, reason: "That job is not loaded." };
  const visitIndex = existing.visitIndex || job.currentVisitIndex || 1;
  const nextMs = Math.round(nextHours * 3_600_000);
  const previousMs = existing.durationMs || Math.round(existing.hours * 3_600_000);
  const deltaMs = nextMs - previousMs;
  const previousEntries = state.entries.map((entry) => ({ ...entry }));
  const previousJob = { ...job, visits: (job.visits || []).map((visit) => ({
    ...visit,
    stretches: visit.stretches?.map((stretch) => ({ ...stretch })),
  })) };
  const corrected: TimesheetEntry = {
    ...existing,
    durationMs: nextMs,
    hours: laborHoursFromMs(nextMs),
    updatedAt: nowIso(),
  };
  const visits = (job.visits || []).map((visit) => {
    if (visit.index !== visitIndex) return visit;
    const stretches = setMemberVisitMs(
      visit.stretches ?? [],
      existing.memberId,
      memberVisitMs(job, visitIndex, existing.memberId) + deltaMs,
      visitStretchClockMs(job),
    );
    return {
      ...visit,
      stretches,
      onSiteMs:
        visitIndex === (job.currentVisitIndex || 1)
          ? visit.onSiteMs
          : Math.max(0, (visit.onSiteMs || 0) + deltaMs),
    };
  });
  const nextJob: Job = {
    ...job,
    visits,
    onSiteAccumulatedMs:
      visitIndex === (job.currentVisitIndex || 1)
        ? Math.max(0, (job.onSiteAccumulatedMs || 0) + deltaMs)
        : job.onSiteAccumulatedMs,
  };
  writeLocal(
    {
      ...state,
      entries: state.entries.map((entry) =>
        entry.id === entryId ? corrected : entry,
      ),
    },
    { skipRemote: true },
  );
  upsertJob(nextJob);
  try {
    await persistRemoteChanges([corrected], []);
    await workspaceWritesSettled();
    if (workspaceSaveFailed("jobs", job.id) || workspaceSaveFailed("timesheets", entryId)) {
      throw new Error("Could not save the corrected hours.");
    }
  } catch (err) {
    writeLocal({ ...state, entries: previousEntries }, { skipRemote: true });
    upsertJob(previousJob);
    await persistRemoteChanges([existing], []).catch(() => undefined);
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Could not save the corrected hours.",
    };
  }
  const invoice = findInvoiceForJob(job.id);
  if (invoice) {
    return { ok: true, message: "Invoice needs editing by hand." };
  }
  return { ok: true };
}

type WeekSaveResult =
  | { ok: true; count: number; hours: number }
  | { ok: false; reason: string };

function rowInPeriod(entry: TimesheetEntry, period: PayPeriod): boolean {
  return entry.workDate >= period.start && entry.workDate <= period.end;
}

function finishedEntry(entry: TimesheetEntry): boolean {
  return !timesheetRowIsOpen(entry, entry.jobId ? getJob(entry.jobId) : null);
}

async function saveWeekStatuses(
  changed: TimesheetEntry[],
  previous: TimesheetsState,
  emptyReason: string,
): Promise<WeekSaveResult> {
  if (changed.length === 0) return { ok: false, reason: emptyReason };
  const byId = new Map(changed.map((entry) => [entry.id, entry]));
  const entries = previous.entries.map((entry) => byId.get(entry.id) ?? entry);
  writeLocal({ ...previous, entries }, { skipRemote: true });
  try {
    await persistTimesheetStatuses(changed);
  } catch (err) {
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet status change failed";
    writeLocal(previous, { skipRemote: true });
    await refreshTimesheetsFromRemote().catch(() => undefined);
    return { ok: false, reason: lastSyncError };
  }
  const hours =
    Math.round(changed.reduce((sum, entry) => sum + (entry.hours || 0), 0) * 100) /
    100;
  return { ok: true, count: changed.length, hours };
}

/** Tech submits every finished draft in the week with one save. */
export async function submitTimesheetWeek(
  period: PayPeriod,
): Promise<WeekSaveResult> {
  const role = getWorkspaceState().membershipRole;
  if (!isFieldTech(role)) {
    return { ok: false, reason: "Only a tech can submit their week." };
  }
  const linkedId = linkedTeamMemberId();
  if (!linkedId) {
    return { ok: false, reason: "Link your roster row before submitting." };
  }
  const state = readLocal();
  const now = nowIso();
  const changed: TimesheetEntry[] = [];
  for (const entry of state.entries) {
    if (entry.memberId !== linkedId) continue;
    if (entry.status !== "draft") continue;
    if (!rowInPeriod(entry, period)) continue;
    if (!finishedEntry(entry) || !visitTimesheetReviewReady(entry)) continue;
    const next = { ...entry, status: "submitted" as const, updatedAt: now };
    flowEmitTimesheetStatus(next, "timesheet.submitted");
    changed.push(next);
  }
  if (changed.length === 0) {
    return { ok: false, reason: "No finished time to submit." };
  }
  const byId = new Map(changed.map((entry) => [entry.id, entry]));
  writeLocal(
    {
      ...state,
      entries: state.entries.map((entry) => byId.get(entry.id) ?? entry),
    },
    { skipRemote: true },
  );
  const remote = timesheetRemote();
  if (!remote) {
    const hours =
      Math.round(changed.reduce((sum, entry) => sum + (entry.hours || 0), 0) * 100) /
      100;
    return { ok: true, count: changed.length, hours };
  }
  let saved = 0;
  let missed = 0;
  for (const entry of changed) {
    try {
      if (!(await flushWaitingDraftSave(entry.id))) {
        throw new Error(lastSyncError || "Timesheet hours could not be saved");
      }
      await remote.setStatus(entry.id, "submitted");
      saved += 1;
    } catch (err) {
      missed += 1;
      lastSyncError =
        err instanceof Error ? err.message : "Timesheet status change failed";
    }
  }
  await refreshTimesheetsFromRemote().catch(() => undefined);
  if (missed === 0) {
    lastSyncError = null;
    const hours =
      Math.round(changed.reduce((sum, entry) => sum + (entry.hours || 0), 0) * 100) /
      100;
    return { ok: true, count: saved, hours };
  }
  const reason = `${saved} submitted. ${missed} did not.`;
  lastSyncError = reason;
  return { ok: false, reason };
}

/** Approve only the rows and status the Approve button showed when it was clicked. */
export async function approveTimesheetPerson(
  memberId: string | null,
  period: PayPeriod,
  shown: { ids: string[]; status: "draft" | "submitted" },
): Promise<WeekSaveResult> {
  if (!isOfficeOrAbove(getWorkspaceState().membershipRole)) {
    return { ok: false, reason: "Office approval required." };
  }
  try {
    await refreshTimesheetsFromRemote();
  } catch (err) {
    noteTimesheetSyncFailure(err);
    return {
      ok: false,
      reason: lastSyncError || "Timesheets could not be refreshed.",
    };
  }
  const state = readLocal();
  const wanted = new Set(shown.ids);
  const now = nowIso();
  const changed: TimesheetEntry[] = [];
  for (const entry of state.entries) {
    if (!wanted.has(entry.id)) continue;
    if ((entry.memberId || null) !== memberId) continue;
    if (!rowInPeriod(entry, period)) continue;
    if (entry.status !== shown.status) continue;
    if (!finishedEntry(entry) || !visitTimesheetReviewReady(entry)) continue;
    const next = { ...entry, status: "approved" as const, updatedAt: now };
    flowEmitTimesheetStatus(next, "timesheet.approved");
    changed.push(next);
  }
  return saveWeekStatuses(changed, state, "No time to approve.");
}

export async function approveAllSubmitted(
  entryIds?: string[],
): Promise<{ ok: true; count: number } | { ok: false; reason: string }> {
  if (!isOfficeOrAbove(getWorkspaceState().membershipRole)) {
    return { ok: false, reason: "Office approval required." };
  }
  try {
    await refreshTimesheetsFromRemote();
  } catch (err) {
    noteTimesheetSyncFailure(err);
    return {
      ok: false,
      reason: lastSyncError || "Timesheets could not be refreshed.",
    };
  }
  const state = readLocal();
  const idSet = entryIds ? new Set(entryIds) : null;
  let count = 0;
  const changed: TimesheetEntry[] = [];
  const entries = state.entries.map((entry) => {
    if (entry.status !== "submitted") return entry;
    if (idSet && !idSet.has(entry.id)) return entry;
    if (!visitTimesheetReviewReady(entry)) return entry;
    count += 1;
    const next = { ...entry, status: "approved" as const, updatedAt: nowIso() };
    flowEmitTimesheetStatus(next, "timesheet.approved");
    changed.push(next);
    return next;
  });
  if (count === 0) {
    return { ok: false, reason: "No submitted entries to approve." };
  }
  writeLocal({ ...state, entries }, { skipRemote: true });
  try {
    await persistTimesheetStatuses(changed);
  } catch (err) {
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet status change failed";
    await refreshTimesheetsFromRemote().catch(() => undefined);
    return { ok: false, reason: lastSyncError };
  }
  return { ok: true, count };
}

export async function lockApprovedInPeriod(
  period: PayPeriod,
): Promise<{ ok: true; count: number } | { ok: false; reason: string }> {
  if (!isOfficeOrAbove(getWorkspaceState().membershipRole)) {
    return { ok: false, reason: "Office lock required." };
  }
  try {
    await refreshTimesheetsFromRemote();
  } catch (err) {
    noteTimesheetSyncFailure(err);
    return {
      ok: false,
      reason: lastSyncError || "Timesheets could not be refreshed.",
    };
  }
  const state = readLocal();
  let count = 0;
  const changed: TimesheetEntry[] = [];
  const entries = state.entries.map((entry) => {
    if (entry.status !== "approved") return entry;
    if (entry.workDate < period.start || entry.workDate > period.end) {
      return entry;
    }
    if (!finishedEntry(entry) || !visitTimesheetReviewReady(entry)) return entry;
    count += 1;
    const next = { ...entry, status: "locked" as const, updatedAt: nowIso() };
    flowEmitTimesheetStatus(next, "timesheet.locked");
    changed.push(next);
    return next;
  });
  if (count === 0) {
    return { ok: false, reason: "No approved entries in this period." };
  }
  writeLocal({ ...state, entries }, { skipRemote: true });
  try {
    await persistTimesheetStatuses(changed);
  } catch (err) {
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet status change failed";
    await refreshTimesheetsFromRemote().catch(() => undefined);
    return { ok: false, reason: lastSyncError };
  }
  return { ok: true, count };
}

export function deleteTimesheet(entryId: string): boolean {
  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === entryId);
  if (!existing || existing.status === "locked") return false;
  if (existing.source === "visit") {
    // Soft-delete visit rows only when draft; prefer keep audit.
    if (existing.status !== "draft") return false;
  } else if (existing.status !== "draft") {
    return false;
  }

  const role = getWorkspaceState().membershipRole;
  if (isFieldTech(role)) {
    const linkedId = linkedTeamMemberId();
    if (!linkedId || existing.memberId !== linkedId) return false;
  } else if (!isOfficeOrAbove(role) && role != null) {
    return false;
  }

  writeLocal(
    {
      ...state,
      entries: state.entries.filter((entry) => entry.id !== entryId),
    },
    { deleteIds: [entryId] },
  );
  return true;
}

export function entriesForJob(jobId: string): TimesheetEntry[] {
  return readLocal().entries.filter((entry) => entry.jobId === jobId);
}

export function partsCostForJob(jobId: string): number {
  const inv = getInventorySnapshot();
  const byItem = new Map(inv.items.map((item) => [item.id, item]));
  const putBack = new Set(
    inv.movements
      .filter(
        (movement) =>
          movement.movementType === "adjust" &&
          movement.jobId === jobId &&
          movement.id.startsWith("putback-"),
      )
      .map((movement) => movement.id.slice("putback-".length)),
  );
  return inv.movements
    .filter(
      (movement) =>
        movement.movementType === "consume" &&
        movement.jobId === jobId &&
        !putBack.has(movement.id),
    )
    .reduce((sum, movement) => {
      const item = byItem.get(movement.itemId);
      const cost = item?.costCents ?? 0;
      return sum + Math.round(movement.qty * cost);
    }, 0);
}

export function computeJobCosting(jobId: string): JobCosting {
  const job = getJob(jobId) ?? null;
  const entries = withLiveDurations(entriesForJob(jobId));
  const laborHeld = Boolean(job && job.status === "in_progress");
  // If no entries yet but job has on-site time, use live job clock for preview.
  let hours = entries.reduce((sum, entry) => sum + entry.hours, 0);
  let durationMs = entries.reduce((sum, entry) => sum + entry.durationMs, 0);
  let laborCost = entries.reduce((sum, entry) => {
    if (laborCostHeldForEntry(entry)) return sum;
    return sum + laborCostCents(entry.hours, entry.costRateCents);
  }, 0);
  let missingCostRate = entries.some(
    (entry) =>
      !laborCostHeldForEntry(entry) &&
      entry.hours > 0 &&
      (entry.costRateCents == null || entry.costRateCents <= 0),
  );

  if (entries.length === 0 && job) {
    const elapsed =
      job.status === "in_progress"
        ? onSiteElapsedMs(job)
        : job.onSiteAccumulatedMs || 0;
    if (elapsed > 0 || job.status === "in_progress" || job.status === "paused") {
      durationMs = elapsed;
      hours = elapsed > 0 ? laborHoursFromMs(elapsed) : 0;
      const member = findMember(job.assigneeId);
      const rate = hourlyCostRateCents(member);
      laborCost = laborHeld ? 0 : laborCostCents(hours, rate);
      missingCostRate = !laborHeld && hours > 0 && (rate == null || rate <= 0);
    }
  }

  const partsCostCents = partsCostForJob(jobId);
  const expensesCostCents = expensesCostCentsForJob(jobId);
  const invoice = findInvoiceForJob(jobId);
  const liveInvoices = getInvoicesSnapshot().invoices.filter((item) => {
    if (item.status === "void") return false;
    if (item.jobId === jobId) return true;
    return Boolean(job?.invoiceId && item.id === job.invoiceId);
  });
  let billableCents = 0;
  if (liveInvoices.length) {
    billableCents = liveInvoices.reduce(
      (sum, item) => sum + invoiceRevenueCents(item),
      0,
    );
  } else if (job?.priceCents && job.priceCents > 0) {
    billableCents = job.priceCents;
  } else {
    // Fallback: visit-sourced billable labor + charges on job.
    const billRate = entries[0]?.billRateCents ?? billRateCentsForJob(job);
    billableCents = billableLaborCents(hours, billRate);
    if (job?.charges?.length) {
      for (const charge of job.charges) {
        if (charge.kind === "discount") {
          billableCents -= Math.abs(charge.amountCents);
        } else {
          billableCents += Math.abs(charge.amountCents);
        }
      }
      billableCents = Math.max(0, billableCents);
    }
  }

  const totalCostCents = laborCost + partsCostCents + expensesCostCents;
  const marginCents = billableCents - totalCostCents;
  const marginPct =
    billableCents > 0
      ? Math.round((marginCents / billableCents) * 1000) / 10
      : null;

  return {
    jobId,
    job,
    hours,
    durationMs,
    laborCostCents: laborCost,
    partsCostCents,
    expensesCostCents,
    totalCostCents,
    billableCents,
    marginCents,
    marginPct,
    entries,
    invoice,
    missingCostRate,
    laborHeld,
  };
}

export function listJobCostings(): JobCosting[] {
  const { jobs } = getScheduleSnapshot();
  const entryJobIds = new Set(
    readLocal()
      .entries.map((entry) => entry.jobId)
      .filter((id): id is string => Boolean(id)),
  );
  const jobIds = new Set<string>();
  for (const job of jobs) {
    if (job.kind === "stop" || job.kind === "assessment") continue;
    if (
      job.status === "done" ||
      job.status === "in_progress" ||
      job.status === "paused" ||
      (job.onSiteAccumulatedMs || 0) > 0 ||
      entryJobIds.has(job.id) ||
      job.invoiceId
    ) {
      jobIds.add(job.id);
    }
  }
  for (const id of entryJobIds) jobIds.add(id);

  return Array.from(jobIds)
    .map((id) => computeJobCosting(id))
    .filter(
      (row) =>
        row.hours > 0 ||
        row.laborHeld ||
        row.billableCents > 0 ||
        row.partsCostCents > 0 ||
        row.expensesCostCents > 0 ||
        row.entries.length > 0,
    )
    .sort((a, b) => {
      const da = a.job?.date || a.entries[0]?.workDate || "";
      const db = b.job?.date || b.entries[0]?.workDate || "";
      return db.localeCompare(da);
    });
}

export type TimesheetRollup = {
  hours: number;
  laborCostCents: number;
  billableLaborCents: number;
  entryCount: number;
  draftCount: number;
  submittedCount: number;
  approvedCount: number;
};

export function rollupEntries(entries: TimesheetEntry[]): TimesheetRollup {
  const live = withLiveDurations(entries);
  return {
    hours: live.reduce((sum, entry) => sum + entry.hours, 0),
    laborCostCents: live.reduce((sum, entry) => {
      if (laborCostHeldForEntry(entry)) return sum;
      return sum + laborCostCents(entry.hours, entry.costRateCents);
    }, 0),
    billableLaborCents: live.reduce((sum, entry) => {
      if (laborCostHeldForEntry(entry)) return sum;
      return sum + billableLaborCents(entry.hours, entry.billRateCents);
    }, 0),
    entryCount: entries.length,
    draftCount: entries.filter((entry) => entry.status === "draft").length,
    submittedCount: entries.filter((entry) => entry.status === "submitted")
      .length,
    approvedCount: entries.filter(
      (entry) => entry.status === "approved" || entry.status === "locked",
    ).length,
  };
}

export function entriesInPayPeriod(
  entries: TimesheetEntry[],
  period: PayPeriod,
): TimesheetEntry[] {
  return entries.filter(
    (entry) => entry.workDate >= period.start && entry.workDate <= period.end,
  );
}

/** Per-tech regular / OT split for a Monday–Sunday pay period. */
export function rollupPayPeriodByMember(
  entries: TimesheetEntry[],
  period: PayPeriod,
): MemberPeriodRollup[] {
  const inPeriod = entriesInPayPeriod(withLiveDurations(entries), period).filter(
    (entry) =>
      !timesheetRowIsOpen(entry, entry.jobId ? getJob(entry.jobId) : null),
  );
  const byMember = new Map<string, TimesheetEntry[]>();
  for (const entry of inPeriod) {
    const key = entry.memberId || "__unassigned__";
    const list = byMember.get(key) ?? [];
    list.push(entry);
    byMember.set(key, list);
  }

  const rows: MemberPeriodRollup[] = [];
  for (const [key, memberEntries] of byMember) {
    const sorted = [...memberEntries].sort(
      (a, b) =>
        a.workDate.localeCompare(b.workDate) ||
        a.createdAt.localeCompare(b.createdAt),
    );
    const { regularHours, otHours } = splitRegularAndOtHours(
      sorted.map((entry) => entry.hours),
    );
    // Walk chronological: hours past the weekly threshold are OT @ 1.5×.
    let accumulated = 0;
    let regularCostCents = 0;
    let otCostCents = 0;
    let missingCostRate = false;
    for (const entry of sorted) {
      const rate = entry.costRateCents;
      const held = laborCostHeldForEntry(entry);
      if (!held && entry.hours > 0 && (rate == null || rate <= 0)) {
        missingCostRate = true;
      }
      const start = accumulated;
      const end = accumulated + entry.hours;
      const regularSlice = Math.max(
        0,
        Math.min(end, WEEKLY_OT_THRESHOLD_HOURS) - start,
      );
      const otSlice = Math.max(0, entry.hours - regularSlice);
      if (!held) {
        regularCostCents += laborCostCents(regularSlice, rate);
        otCostCents += otLaborCostCents(otSlice, rate);
      }
      accumulated = end;
    }

    const memberId = key === "__unassigned__" ? null : key;
    rows.push({
      memberId,
      memberName: memberLabel(memberId),
      totalHours: Math.round((regularHours + otHours) * 100) / 100,
      regularHours,
      otHours,
      regularCostCents,
      otCostCents,
      totalCostCents: regularCostCents + otCostCents,
      billableLaborCents: sorted.reduce((sum, entry) => {
        if (laborCostHeldForEntry(entry)) return sum;
        return sum + billableLaborCents(entry.hours, entry.billRateCents);
      }, 0),
      entryCount: sorted.length,
      draftCount: sorted.filter((e) => e.status === "draft").length,
      submittedCount: sorted.filter((e) => e.status === "submitted").length,
      approvedCount: sorted.filter((e) => e.status === "approved").length,
      lockedCount: sorted.filter((e) => e.status === "locked").length,
      missingCostRate,
      entries: sorted,
    });
  }

  return rows.sort((a, b) => a.memberName.localeCompare(b.memberName));
}

/** CSV for in-app payroll prep (no live provider). */
export function buildPayPeriodCsv(
  entries: TimesheetEntry[],
  period: PayPeriod,
  opts?: { includeCostRates?: boolean },
): string {
  const rows = rollupPayPeriodByMember(entries, period);
  const includeRates = opts?.includeCostRates ?? false;
  const header = [
    "period_start",
    "period_end",
    "tech",
    "total_hours",
    "regular_hours",
    "ot_hours",
    ...(includeRates
      ? ["regular_cost_cents", "ot_cost_cents", "total_cost_cents"]
      : []),
    "billable_labor_cents",
    "entries",
    "draft",
    "submitted",
    "approved",
    "locked",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    const cells = [
      period.start,
      period.end,
      csvEscape(row.memberName),
      String(row.totalHours),
      String(row.regularHours),
      String(row.otHours),
      ...(includeRates
        ? [
            String(row.regularCostCents),
            String(row.otCostCents),
            String(row.totalCostCents),
          ]
        : []),
      String(row.billableLaborCents),
      String(row.entryCount),
      String(row.draftCount),
      String(row.submittedCount),
      String(row.approvedCount),
      String(row.lockedCount),
    ];
    lines.push(cells.join(","));
  }
  return `${lines.join("\n")}\n`;
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function downloadPayPeriodCsv(
  entries: TimesheetEntry[],
  period: PayPeriod,
  opts?: { includeCostRates?: boolean },
): void {
  if (typeof window === "undefined") return;
  const csv = buildPayPeriodCsv(withLiveDurations(entries), period, opts);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `proflow-pay-period-${period.start}-to-${period.end}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function filterEntries(
  entries: TimesheetEntry[],
  opts?: {
    query?: string;
    memberId?: string | "all";
    status?: TimesheetStatus | "all";
    fromDate?: string;
    toDate?: string;
  },
): TimesheetEntry[] {
  const q = (opts?.query || "").trim().toLowerCase();
  return entries
    .filter((entry) => {
      if (opts?.memberId && opts.memberId !== "all" && entry.memberId !== opts.memberId) {
        return false;
      }
      if (opts?.status && opts.status !== "all" && entry.status !== opts.status) {
        return false;
      }
      if (opts?.fromDate && entry.workDate < opts.fromDate) return false;
      if (opts?.toDate && entry.workDate > opts.toDate) return false;
      if (!q) return true;
      const member = findMember(entry.memberId);
      const job = entry.jobId ? getJob(entry.jobId) : null;
      const hay = [
        entry.notes,
        entry.workDate,
        member ? memberDisplayName(member) : "",
        job?.title || "",
        job?.service || "",
        entry.source,
        entry.status,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    })
    .sort(
      (a, b) =>
        b.workDate.localeCompare(a.workDate) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
}

export function memberLabel(memberId: string | null): string {
  const member = findMember(memberId);
  return member ? memberDisplayName(member) : "Unassigned";
}

export function jobLabel(jobId: string | null): string {
  if (!jobId) return "—";
  const job = getJob(jobId);
  if (!job) return jobId;
  return job.title || job.service || jobId;
}

export function statusLabel(status: TimesheetStatus): string {
  if (status === "submitted") return "Submitted";
  if (status === "approved") return "Approved";
  if (status === "locked") return "Locked";
  return "Draft";
}

/* —— Remote sync — Postgres is source of truth when org is online —— */

type EntryRow = {
  id: string;
  organization_id: string;
  member_id: string | null;
  job_id: string | null;
  visit_index: number | null;
  work_date: string;
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number;
  hours: number;
  source: string;
  status: string;
  notes: string;
  cost_rate_cents: number | null;
  bill_rate_cents: number | null;
  created_at: string;
  updated_at: string;
};

function entryToRow(entry: TimesheetEntry, organizationId: string): EntryRow {
  return {
    id: entry.id,
    organization_id: organizationId,
    member_id: entry.memberId,
    job_id: entry.jobId,
    visit_index: entry.visitIndex,
    work_date: entry.workDate,
    started_at: entry.startedAt,
    ended_at: entry.endedAt,
    duration_ms: entry.durationMs,
    hours: entry.hours,
    source: entry.source,
    status: entry.status,
    notes: entry.notes,
    cost_rate_cents: entry.costRateCents,
    bill_rate_cents: entry.billRateCents,
    created_at: entry.createdAt,
    updated_at: entry.updatedAt,
  };
}

function entryFromRow(row: EntryRow): TimesheetEntry | null {
  return normalizeEntry({
    id: row.id,
    memberId: row.member_id,
    jobId: row.job_id,
    visitIndex: row.visit_index,
    workDate: row.work_date,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    durationMs: row.duration_ms,
    hours: row.hours,
    source: row.source,
    status: row.status,
    notes: row.notes,
    costRateCents: row.cost_rate_cents,
    billRateCents: row.bill_rate_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

type TimesheetRemote = {
  loadAll: (orgId: string) => Promise<TimesheetEntry[]>;
  loadVisit: (jobId: string, visitIndex: number) => Promise<TimesheetEntry[]>;
  saveDraft: (entry: TimesheetEntry) => Promise<void>;
  setStatus: (id: string, status: TimesheetStatus) => Promise<void>;
  /** One save for every row a week action changed. */
  setStatuses?: (
    entries: { id: string; status: TimesheetStatus }[],
  ) => Promise<void>;
  reopen: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

let testTimesheetRemote: TimesheetRemote | null = null;

export function setTimesheetRemoteForTests(remote: TimesheetRemote | null) {
  testTimesheetRemote = remote;
}

function supabaseTimesheetRemote(): TimesheetRemote {
  return {
    async loadAll(orgId) {
      const sb = createClient();
      const { data, error } = await sb
        .from(readTable("timesheet_entries", getWorkspaceState().membershipRole))
        .select("*")
        .eq("organization_id", orgId);
      if (error) throw error;
      return (data ?? [])
        .map((row) => entryFromRow(row as EntryRow))
        .filter((entry): entry is TimesheetEntry => Boolean(entry));
    },
    async loadVisit(jobId, visitIndex) {
      const orgId = getWorkspaceState().orgId;
      if (!orgId) return [];
      const sb = createClient();
      const { data, error } = await sb
        .from(readTable("timesheet_entries", getWorkspaceState().membershipRole))
        .select("*")
        .eq("organization_id", orgId)
        .eq("job_id", jobId)
        .eq("visit_index", visitIndex);
      if (error) throw error;
      return (data ?? [])
        .map((row) => entryFromRow(row as EntryRow))
        .filter((entry): entry is TimesheetEntry => Boolean(entry));
    },
    async saveDraft(entry) {
      const ws = getWorkspaceState();
      if (!ws.orgId) return;
      const sb = createClient();
      const row = entryToRow(entry, ws.orgId);
      if (isFieldTech(ws.membershipRole)) {
        const { data, error } = await sb.rpc("save_tech_timesheet_entries", {
          p_org: ws.orgId,
          p_entries: [row],
        });
        if (error) throw error;
        const refused = Array.isArray((data as { refused?: unknown })?.refused)
          ? ((data as { refused: { id?: string; reason?: string }[] }).refused)
          : [];
        const hit = refused.find((item) => item.id === entry.id);
        if (hit) {
          throw new Error(hit.reason || "This timesheet row was not saved");
        }
        return;
      }
      const { error } = await sb
        .from("timesheet_entries")
        .upsert(row, { onConflict: "id" });
      if (error) throw error;
    },
    async setStatus(id, status) {
      const orgId = getWorkspaceState().orgId;
      if (!orgId) return;
      const sb = createClient();
      const { error } = await sb.rpc("set_timesheet_entry_status", {
        p_org: orgId,
        p_id: id,
        p_status: status,
      });
      if (error) throw error;
    },
    async setStatuses(entries) {
      if (entries.length === 0) return;
      const orgId = getWorkspaceState().orgId;
      if (!orgId) return;
      const role = getWorkspaceState().membershipRole;
      const status = entries[0]?.status;
      const officeBatch =
        isOfficeOrAbove(role) &&
        !isFieldTech(role) &&
        (status === "approved" || status === "locked") &&
        entries.every((entry) => entry.status === status);
      if (!officeBatch || !status) {
        for (const entry of entries) {
          await this.setStatus(entry.id, entry.status);
        }
        return;
      }
      const ids = entries.map((entry) => entry.id);
      const sb = createClient();
      const { data, error } = await sb
        .from("timesheet_entries")
        .update({ status })
        .eq("organization_id", orgId)
        .in("id", ids)
        .select("id");
      if (error) throw error;
      if ((data ?? []).length !== ids.length) {
        throw new Error("Timesheet status change failed");
      }
    },
    async reopen(id) {
      const orgId = getWorkspaceState().orgId;
      if (!orgId) return;
      const sb = createClient();
      const { error } = await sb.rpc("reopen_timesheet_entry", {
        p_org: orgId,
        p_id: id,
      });
      if (error) throw error;
    },
    async remove(id) {
      const orgId = getWorkspaceState().orgId;
      if (!orgId) return;
      const sb = createClient();
      const { error } = await sb
        .from("timesheet_entries")
        .delete()
        .eq("id", id)
        .eq("organization_id", orgId);
      if (error) throw error;
    },
  };
}

function timesheetRemote(): TimesheetRemote | null {
  if (testTimesheetRemote) return testTimesheetRemote;
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return null;
  return supabaseTimesheetRemote();
}

async function loadRemote(orgId: string): Promise<TimesheetsState> {
  const remote = timesheetRemote();
  if (!remote) return { entries: [], updatedAt: nowIso() };
  const entries = await remote.loadAll(orgId);
  return { entries, updatedAt: nowIso() };
}

const TIMESHEETS_PENDING_KEY = "proflow.timesheets.pending.v1";

function pendingStorageKey(orgId: string | null | undefined): string {
  return orgId ? `${TIMESHEETS_PENDING_KEY}:${orgId}` : TIMESHEETS_PENDING_KEY;
}

function readPendingSaves(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(
      pendingStorageKey(getWorkspaceState().orgId),
    );
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function writePendingSaves(ids: string[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    pendingStorageKey(getWorkspaceState().orgId),
    JSON.stringify([...new Set(ids)]),
  );
}

function rememberPendingSaves(ids: string[]) {
  writePendingSaves([...readPendingSaves(), ...ids]);
}

function forgetPendingSaves(ids: string[]) {
  const drop = new Set(ids);
  writePendingSaves(readPendingSaves().filter((id) => !drop.has(id)));
}

function mergePendingDrafts(remote: TimesheetEntry[]): TimesheetEntry[] {
  const pending = new Set(readPendingSaves());
  if (!pending.size) return remote;
  const local = readLocal().entries;
  const byId = new Map(remote.map((entry) => [entry.id, entry]));
  for (const entry of local) {
    if (!pending.has(entry.id) || rowIsFrozen(entry.status)) continue;
    const current = byId.get(entry.id);
    if (current && rowIsFrozen(current.status)) continue;
    // A later server updated_at is a device clock, not a reason to drop unsaved hours.
    if (
      current?.memberId &&
      entry.memberId &&
      current.memberId !== entry.memberId
    ) {
      const movedId = visitTimesheetRowId(
        entry.jobId || "",
        entry.visitIndex || 1,
        entry.memberId,
        false,
      );
      if (entry.jobId && !byId.has(movedId)) {
        byId.set(movedId, { ...entry, id: movedId });
        forgetPendingSaves([entry.id]);
        rememberPendingSaves([movedId]);
      }
      continue;
    }
    byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

async function saveOneRemoteRow(entry: TimesheetEntry): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  if (rowIsFrozen(entry.status)) return;
  if (!deviceMaySaveTimesheet(entry)) return;
  await remote.saveDraft(entry);
}

async function persistRemoteChanges(
  upsert: TimesheetEntry[],
  deleteIds: string[],
): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  const drafts = upsert.filter(
    (entry) => !rowIsFrozen(entry.status) && deviceMaySaveTimesheet(entry),
  );
  // A tech device leaves another tech's pending row alone. It does not save it.
  const result = await saveTimesheetRowsSeparately(drafts, saveOneRemoteRow);
  if (result.saved.length) forgetPendingSaves(result.saved);
  if (result.failed.length) rememberPendingSaves(result.failed);
  for (const id of deleteIds) {
    try {
      await remote.remove(id);
    } catch {
      result.failed.push(id);
    }
  }
  if (result.failed.length) {
    await refreshTimesheetsFromRemote();
    throw new Error(
      `Could not save ${result.failed.length} timesheet ${result.failed.length === 1 ? "row" : "rows"}.`,
    );
  }
  lastSyncError = null;
}

async function persistTimesheetStatus(entry: TimesheetEntry): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  await refreshTimesheetsFromRemote();
  await remote.setStatus(entry.id, entry.status);
  await refreshTimesheetsFromRemote();
  lastSyncError = null;
}

async function persistTimesheetStatuses(entries: TimesheetEntry[]): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  for (const entry of entries) {
    if (!(await flushWaitingDraftSave(entry.id))) {
      throw new Error(lastSyncError || "Timesheet hours could not be saved");
    }
  }
  const payload = entries.map((entry) => ({
    id: entry.id,
    status: entry.status,
  }));
  if (remote.setStatuses) await remote.setStatuses(payload);
  else {
    for (const entry of payload) await remote.setStatus(entry.id, entry.status);
  }
  await refreshTimesheetsFromRemote();
  lastSyncError = null;
}

async function persistTimesheetReopen(entry: TimesheetEntry): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  await remote.reopen(entry.id);
  lastSyncError = null;
}

async function settleVisitRowsAfterRead(
  jobId: string,
  visitIndex: number,
): Promise<void> {
  await loadVisitTimesheetRows(jobId, visitIndex);
  if (getJob(jobId)) writeVisitTimesheetLocally(jobId);
  await saveVisitRowsAfterRead(jobId, visitIndex);
}

async function reconcilePendingVisits(): Promise<void> {
  await enqueueVisitTimesheet(() => reconcilePendingVisitsNow());
}

async function reconcilePendingVisitsNow(): Promise<void> {
  const visits = new Map<string, { jobId: string; visitIndex: number }>();
  for (const id of readPendingSaves()) {
    const row = readLocal().entries.find((entry) => entry.id === id);
    if (!row?.jobId || row.source !== "visit") continue;
    const visitIndex = row.visitIndex || 1;
    visits.set(`${row.jobId}:${visitIndex}`, { jobId: row.jobId, visitIndex });
  }
  for (const visit of visits.values()) {
    await settleVisitRowsAfterRead(visit.jobId, visit.visitIndex);
  }
}

/** Send hours still waiting on this phone. Does not change how hours are counted. */
export async function sendPendingTimesheetSaves(): Promise<void> {
  await retryPendingTimesheetSaves();
}

async function retryPendingTimesheetSaves(): Promise<void> {
  await reconcilePendingVisits();
  const pending = readPendingSaves();
  if (!pending.length) return;
  const rows = readLocal().entries.filter(
    (entry) =>
      pending.includes(entry.id) &&
      !rowIsFrozen(entry.status) &&
      deviceMaySaveTimesheet(entry),
  );
  forgetPendingSaves(
    pending.filter((id) => {
      const row = readLocal().entries.find((entry) => entry.id === id);
      return !row;
    }),
  );
  if (!rows.length) return;
  await persistRemoteChanges(rows, []);
}

/** Read timesheet rows from the database. Does not write. */
export async function refreshTimesheetsFromRemote(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !timesheetRemote()) return;
  const remote = await loadRemote(ws.orgId || "local");
  writeLocal(
    { entries: mergePendingDrafts(remote.entries), updatedAt: nowIso() },
    { skipRemote: true },
  );
  hydratedOrgId = ws.orgId;
}

let timesheetRefreshBound = false;

function bindTimesheetRefresh() {
  if (timesheetRefreshBound || typeof window === "undefined") return;
  timesheetRefreshBound = true;
  subscribeSchedule(() => {
    void refreshTimesheetsFromRemote().catch(() => undefined);
  });
  window.addEventListener("online", () => {
    void retryPendingTimesheetSaves().catch((err) => {
      lastSyncError =
        err instanceof Error ? err.message : "Timesheets sync failed";
      window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
    });
  });
}

export async function ensureTimesheetsHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  bindTimesheetRefresh();

  const ws = getWorkspaceState();
  if (!ws.ready || !timesheetRemote()) {
    await retryPendingTimesheetSaves().catch(() => undefined);
    await syncFinishedVisitDrafts().catch(() => undefined);
    return;
  }
  if (hydratePromise) return hydratePromise;

  const orgId = ws.orgId;
  if (hydratedOrgId !== orgId) {
    hydratedOrgId = orgId;
  }

  hydratePromise = (async () => {
    try {
      await refreshTimesheetsFromRemote();
      await retryPendingTimesheetSaves();
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Timesheets could not sync from Postgres";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
      }
    }
    await syncFinishedVisitDrafts().catch(() => undefined);
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
