/** Timesheets + job costing — visit time → entries, OT/pay-period prep, margins. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  findInvoiceForJob,
  formatMoney as formatInvoiceMoney,
  invoiceSubtotalCents,
  laborHoursFromMs,
  laborRateCentsFor,
  type Invoice,
} from "@/lib/invoices";
import {
  formatOnSiteClock,
  getJob,
  getScheduleSnapshot,
  onSiteElapsedMs,
  subscribeSchedule,
  type Job,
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
import { registerVisitHandoffCapture } from "@/lib/visit-handoff-bridge";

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
      timeZone: "America/Los_Angeles",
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

function priorVisitDurationMs(
  entries: TimesheetEntry[],
  job: Job,
  memberId: string | null,
): number {
  const visitIndex = job.currentVisitIndex || 1;
  return visitRowsForJob(entries, job.id, visitIndex)
    .filter((entry) => entry.memberId && entry.memberId !== memberId)
    .reduce((sum, entry) => sum + Math.max(0, entry.durationMs || 0), 0);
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
  const memberId = opts?.memberId ?? existing?.memberId ?? job.assigneeId;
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
  if (entry.memberId && job.assigneeId && entry.memberId !== job.assigneeId) {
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
  const priorMs = priorVisitDurationMs(readLocal().entries, job, entry.memberId);
  const durationMs = Math.max(0, onSiteElapsedMs(job, nowMs) - priorMs);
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
      for (const row of disk.entries) {
        const incoming = byId.get(row.id);
        if (!incoming || row.updatedAt > incoming.updatedAt) byId.set(row.id, row);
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

let lastServerVisitRows: TimesheetEntry[] = [];

async function loadVisitTimesheetRows(
  jobId: string,
  visitIndex: number,
): Promise<void> {
  const remote = timesheetRemote();
  if (!remote) return;
  const rows = await remote.loadVisit(jobId, visitIndex);
  lastServerVisitRows = rows;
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
    if (
      local &&
      readPendingSaves().includes(local.id) &&
      !rowIsFrozen(row.status) &&
      local.updatedAt >= row.updatedAt
    ) {
      continue;
    }
    if (local && readPendingSaves().includes(local.id) && local.updatedAt < row.updatedAt) {
      forgetPendingSaves([local.id]);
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

type PendingVisitHandoff = {
  id: string;
  jobId: string;
  visitIndex: number;
  outgoingMemberId: string;
  incomingMemberId: string | null;
  elapsedMs: number;
  priorElapsedMs: number;
  outgoingStartMs: number;
  incomingStartMs: number;
  outgoingTotalMs: number | null;
  /** True after a successful server read set the outgoing hours. */
  serverReconciled?: boolean;
};

type VisitHandoffCursor = {
  jobId: string;
  visitIndex: number;
  lastHandoffElapsedMs: number;
  segmentStartMs: Record<string, number>;
  /** Tech on the visit after this handoff. */
  assigneeId?: string | null;
  /** Other techs' hours when this note was written. */
  rowMs?: Record<string, number>;
};

const TIMESHEETS_VISIT_PENDING_KEY = "proflow.timesheets.visit-pending.v1";
const TIMESHEETS_VISIT_HANDOFF_KEY = "proflow.timesheets.visit-handoff.v1";

function visitPendingKey(orgId: string | null | undefined): string {
  return orgId
    ? `${TIMESHEETS_VISIT_PENDING_KEY}:${orgId}`
    : TIMESHEETS_VISIT_PENDING_KEY;
}

function visitHandoffKey(orgId: string | null | undefined): string {
  return orgId
    ? `${TIMESHEETS_VISIT_HANDOFF_KEY}:${orgId}`
    : TIMESHEETS_VISIT_HANDOFF_KEY;
}

function readPendingVisits(): PendingVisitHandoff[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(
      visitPendingKey(getWorkspaceState().orgId),
    );
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as PendingVisitHandoff[]) : [];
  } catch {
    return [];
  }
}

function writePendingVisits(rows: PendingVisitHandoff[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    visitPendingKey(getWorkspaceState().orgId),
    JSON.stringify(rows),
  );
}

function readVisitCursors(): VisitHandoffCursor[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(
      visitHandoffKey(getWorkspaceState().orgId),
    );
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as VisitHandoffCursor[]) : [];
  } catch {
    return [];
  }
}

function writeVisitCursors(rows: VisitHandoffCursor[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    visitHandoffKey(getWorkspaceState().orgId),
    JSON.stringify(rows),
  );
}

function visitCursor(jobId: string, visitIndex: number): VisitHandoffCursor | null {
  return (
    readVisitCursors().find(
      (row) => row.jobId === jobId && row.visitIndex === visitIndex,
    ) ?? null
  );
}

function saveVisitCursor(next: VisitHandoffCursor) {
  const rows = readVisitCursors().filter(
    (row) => !(row.jobId === next.jobId && row.visitIndex === next.visitIndex),
  );
  rows.push(next);
  writeVisitCursors(rows);
}

function rememberPendingVisit(handoff: PendingVisitHandoff) {
  const rows = readPendingVisits().filter((row) => row.id !== handoff.id);
  rows.push(handoff);
  writePendingVisits(rows);
}

function forgetPendingHandoff(id: string) {
  writePendingVisits(readPendingVisits().filter((row) => row.id !== id));
}

function deviceMaySaveTimesheet(entry: TimesheetEntry): boolean {
  if (!isFieldTech(getWorkspaceState().membershipRole)) return true;
  const linked = linkedTeamMemberId();
  return Boolean(linked && entry.memberId === linked);
}

/** Hours other techs already had when this handoff happened. Later work on the incoming tech is left out. */
function otherDurationAtHandoff(
  rows: TimesheetEntry[],
  handoff: PendingVisitHandoff,
): number {
  let total = 0;
  for (const entry of rows) {
    if (!entry.memberId || entry.memberId === handoff.outgoingMemberId) continue;
    if (entry.memberId === handoff.incomingMemberId) {
      total += Math.max(0, handoff.incomingStartMs);
      continue;
    }
    // A tech who took the visit later is not part of this handoff.
    if (entry.memberId === getJob(handoff.jobId)?.assigneeId) continue;
    total += Math.max(0, entry.durationMs || 0);
  }
  if (
    handoff.incomingMemberId &&
    !rows.some((entry) => entry.memberId === handoff.incomingMemberId)
  ) {
    total += Math.max(0, handoff.incomingStartMs);
  }
  return total;
}

function outgoingTotalForHandoff(
  handoff: PendingVisitHandoff,
  rows: TimesheetEntry[],
): number {
  if (handoff.outgoingTotalMs != null) return Math.max(0, handoff.outgoingTotalMs);
  return Math.max(0, handoff.elapsedMs - otherDurationAtHandoff(rows, handoff));
}

/** After a server read, the outgoing tech gets the handoff clock minus every other saved row. */
function reconcileHandoffFromRead(
  handoff: PendingVisitHandoff,
  rows: TimesheetEntry[],
): PendingVisitHandoff {
  const incoming = handoff.incomingMemberId
    ? rows.find((entry) => entry.memberId === handoff.incomingMemberId)
    : undefined;
  const job = getJob(handoff.jobId);
  const clockMs = job ? visitDurationMs(job) : handoff.elapsedMs;
  // Hours the incoming tech earned after this handoff are not part of the split.
  const incomingStartMs =
    handoff.incomingMemberId && clockMs <= handoff.elapsedMs + 1_000
      ? Math.max(0, incoming?.durationMs || 0)
      : handoff.incomingStartMs;
  const next: PendingVisitHandoff = {
    ...handoff,
    incomingStartMs,
    serverReconciled: true,
    outgoingTotalMs: null,
  };
  next.outgoingTotalMs = Math.max(
    0,
    next.elapsedMs - otherDurationAtHandoff(rows, next),
  );
  rememberPendingVisit(next);
  applyVisitHandoff(next);
  noteVisitCursorAfterHandoff(next);
  return next;
}

function rowsForHandoffRead(
  jobId: string,
  visitIndex: number,
): TimesheetEntry[] {
  if (timesheetRemote()) {
    const loaded = visitRowsForJob(lastServerVisitRows, jobId, visitIndex);
    if (loaded.length) return loaded;
  }
  return visitRowsForJob(readLocal().entries, jobId, visitIndex);
}

function applyVisitHandoff(handoff: PendingVisitHandoff): void {
  if (!handoff.outgoingMemberId) return;
  const cursor = visitCursor(handoff.jobId, handoff.visitIndex);
  const job = getJob(handoff.jobId);
  // This tech already took the visit back. Their old handoff must not erase the new time.
  if (
    cursor &&
    cursor.lastHandoffElapsedMs > handoff.elapsedMs &&
    job?.assigneeId === handoff.outgoingMemberId
  ) {
    return;
  }
  const state = readLocal();
  const rows = visitRowsForJob(state.entries, handoff.jobId, handoff.visitIndex);
  const outgoing = rows.find(
    (entry) => entry.memberId === handoff.outgoingMemberId,
  );
  if (!outgoing || rowIsFrozen(outgoing.status)) return;
  const durationMs = outgoingTotalForHandoff(handoff, rows);
  if (outgoing.durationMs === durationMs) return;
  const frozen: TimesheetEntry = {
    ...outgoing,
    durationMs,
    hours: durationMs > 0 ? laborHoursFromMs(durationMs) : 0,
    endedAt: outgoing.endedAt || nowIso(),
    updatedAt: nowIso(),
  };
  writeLocal(
    {
      ...state,
      entries: state.entries.map((entry) =>
        entry.id === frozen.id ? frozen : entry,
      ),
    },
    { skipRemote: true },
  );
  if (deviceMaySaveTimesheet(frozen)) rememberPendingSaves([frozen.id]);
}

function snapshotHandoffTotal(
  handoff: PendingVisitHandoff,
  rows: TimesheetEntry[],
): PendingVisitHandoff {
  if (handoff.outgoingTotalMs != null) return handoff;
  const next = {
    ...handoff,
    outgoingTotalMs: outgoingTotalForHandoff(handoff, rows),
  };
  rememberPendingVisit(next);
  return next;
}

function refreshIncomingStart(
  handoff: PendingVisitHandoff,
  rows: TimesheetEntry[],
): PendingVisitHandoff {
  if (!handoff.incomingMemberId || handoff.incomingStartMs > 0) return handoff;
  const job = getJob(handoff.jobId);
  const clockMs = job ? visitDurationMs(job) : handoff.elapsedMs;
  if (clockMs > handoff.elapsedMs + 1_000) return handoff;
  const incoming = rows.find(
    (entry) => entry.memberId === handoff.incomingMemberId,
  );
  if (!incoming) return handoff;
  const next = { ...handoff, incomingStartMs: Math.max(0, incoming.durationMs) };
  rememberPendingVisit(next);
  return next;
}

function cursorStillMatches(
  cursor: VisitHandoffCursor,
  job: Job,
  rows: TimesheetEntry[],
): boolean {
  if (cursor.assigneeId === undefined) return false;
  if ((cursor.assigneeId ?? null) !== (job.assigneeId ?? null)) return false;
  const noted = cursor.rowMs ?? {};
  for (const entry of rows) {
    if (!entry.memberId || entry.memberId === job.assigneeId) continue;
    if (noted[entry.memberId] !== entry.durationMs) return false;
  }
  for (const [memberId, durationMs] of Object.entries(noted)) {
    if (memberId === job.assigneeId) continue;
    const row = rows.find((entry) => entry.memberId === memberId);
    if (!row || row.durationMs !== durationMs) return false;
  }
  return true;
}

function noteVisitCursorAfterHandoff(handoff: PendingVisitHandoff) {
  const rows = visitRowsForJob(
    readLocal().entries,
    handoff.jobId,
    handoff.visitIndex,
  );
  const incomingStart = handoff.incomingMemberId
    ? Math.max(0, handoff.incomingStartMs)
    : 0;
  const cursor = visitCursor(handoff.jobId, handoff.visitIndex) ?? {
    jobId: handoff.jobId,
    visitIndex: handoff.visitIndex,
    lastHandoffElapsedMs: 0,
    segmentStartMs: {},
  };
  const outgoing = rows.find(
    (entry) => entry.memberId === handoff.outgoingMemberId,
  );
  const rowMs: Record<string, number> = {};
  for (const entry of rows) {
    if (entry.memberId) rowMs[entry.memberId] = Math.max(0, entry.durationMs || 0);
  }
  saveVisitCursor({
    ...cursor,
    lastHandoffElapsedMs: handoff.elapsedMs,
    assigneeId: handoff.incomingMemberId,
    rowMs,
    segmentStartMs: {
      ...cursor.segmentStartMs,
      [handoff.outgoingMemberId]:
        handoff.outgoingTotalMs ?? outgoing?.durationMs ?? handoff.outgoingStartMs,
      ...(handoff.incomingMemberId
        ? { [handoff.incomingMemberId]: incomingStart }
        : {}),
    },
  });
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

/** Freeze the outgoing tech at the time since the last handoff. */
async function splitVisitTimesheetOnReassign(
  jobId: string,
  previousMemberId: string | null,
  elapsedMs: number,
  incomingMemberId: string | null,
): Promise<void> {
  if (!previousMemberId) return;
  const job = getJob(jobId);
  if (!job) return;
  const visitIndex = job.currentVisitIndex || 1;
  const elapsed = Math.max(0, Math.round(elapsedMs));
  const storedCursor = visitCursor(jobId, visitIndex);
  const cursor =
    storedCursor &&
    cursorStillMatches(
      storedCursor,
      job,
      visitRowsForJob(readLocal().entries, jobId, visitIndex),
    )
      ? storedCursor
      : null;
  // A later handoff already moved on. Applying this one again rewinds the hours.
  if (cursor && cursor.lastHandoffElapsedMs > elapsed) {
    try {
      await loadVisitTimesheetRows(jobId, visitIndex);
    } catch (err) {
      noteTimesheetSyncFailure(err);
      throw err;
    }
    await saveVisitRowsAfterRead(jobId, visitIndex);
    return;
  }
  const captured = readPendingVisits().find(
    (row) =>
      row.jobId === jobId &&
      row.visitIndex === visitIndex &&
      row.outgoingMemberId === previousMemberId &&
      row.elapsedMs === elapsed,
  );
  // Capture already wrote this handoff. A server read still has to correct it.
  if (!captured && cursor && cursor.lastHandoffElapsedMs === elapsed) {
    try {
      await loadVisitTimesheetRows(jobId, visitIndex);
    } catch (err) {
      noteTimesheetSyncFailure(err);
      throw err;
    }
    const clockMs = visitDurationMs(getJob(jobId) ?? job);
    // A later clock means this handoff was already applied. Replaying it rewinds the hours.
    if (timesheetRemote() && clockMs <= elapsed + 1_000) {
      reconcileHandoffFromRead(
        {
          id: `${jobId}:${visitIndex}:${previousMemberId}:${elapsed}:read`,
          jobId,
          visitIndex,
          outgoingMemberId: previousMemberId,
          incomingMemberId,
          elapsedMs: elapsed,
          priorElapsedMs: cursor.lastHandoffElapsedMs,
          outgoingStartMs: cursor.segmentStartMs[previousMemberId] ?? 0,
          incomingStartMs: 0,
          outgoingTotalMs: null,
        },
        rowsForHandoffRead(jobId, visitIndex),
      );
    }
    await saveVisitRowsAfterRead(jobId, visitIndex);
    for (const handoff of readPendingVisits()) {
      if (handoff.jobId === jobId && handoff.visitIndex === visitIndex) {
        forgetSavedHandoff(handoff);
      }
    }
    forgetSupersededHandoffs(jobId, visitIndex);
    return;
  }
  const priorElapsedMs = cursor?.lastHandoffElapsedMs ?? 0;
  const outgoingStartMs = cursor?.segmentStartMs[previousMemberId] ?? 0;
  const localRows = visitRowsForJob(readLocal().entries, jobId, visitIndex);
  const incomingStartMs = incomingMemberId
    ? (cursor?.segmentStartMs[incomingMemberId] ??
      localRows.find((entry) => entry.memberId === incomingMemberId)?.durationMs ??
      0)
    : 0;
  let handoff: PendingVisitHandoff = captured ?? {
    id: `${jobId}:${visitIndex}:${previousMemberId}:${elapsed}:${Date.now()}`,
    jobId,
    visitIndex,
    outgoingMemberId: previousMemberId,
    incomingMemberId,
    elapsedMs: elapsed,
    priorElapsedMs,
    outgoingStartMs,
    incomingStartMs,
    outgoingTotalMs: null,
  };
  if (!captured) {
    if (cursor) {
      handoff.outgoingTotalMs = Math.max(
        0,
        outgoingStartMs + (elapsed - priorElapsedMs),
      );
    } else if (localRows.some((entry) => entry.memberId === previousMemberId)) {
      handoff.outgoingTotalMs = outgoingTotalForHandoff(handoff, localRows);
    }
    rememberPendingVisit(handoff);
    applyVisitHandoff(handoff);
    noteVisitCursorAfterHandoff(handoff);
  } else {
    applyVisitHandoff(handoff);
  }
  try {
    await loadVisitTimesheetRows(jobId, visitIndex);
  } catch (err) {
    noteTimesheetSyncFailure(err);
    throw err;
  }
  if (timesheetRemote()) {
    handoff = reconcileHandoffFromRead(
      handoff,
      rowsForHandoffRead(jobId, visitIndex),
    );
  }
  await saveVisitRowsAfterRead(jobId, visitIndex);
  forgetSavedHandoff(handoff);
  forgetSupersededHandoffs(jobId, visitIndex);
}

/** Split only a running or paused visit whose assignee actually changed. */
export function noteVisitAssigneeChange(
  before: Job | null | undefined,
  after: Job | null | undefined,
): Promise<void> {
  return enqueueVisitTimesheet(async () => {
    if (!before || !after) return;
    if (before.assigneeId === after.assigneeId) return;
    if (!getJob(after.id)) return;
    const active =
      before.status === "in_progress" || before.status === "paused";
    if (!active) return;
    const elapsedMs =
      before.status === "in_progress"
        ? onSiteElapsedMs(before, Date.now())
        : Math.max(0, before.onSiteAccumulatedMs || 0);
    await splitVisitTimesheetOnReassign(
      after.id,
      before.assigneeId,
      elapsedMs,
      after.assigneeId,
    );
    await syncTimesheetFromJobNow(after.id);
  });
}

function writeVisitTimesheetLocally(
  jobId: string,
  serverRowsRead = false,
): TimesheetEntry | null {
  const job = getJob(jobId);
  if (!job) return null;
  const state = readLocal();
  const visitIndex = job.currentVisitIndex || 1;
  const rows = visitRowsForJob(state.entries, job.id, visitIndex);
  const currentMemberId = job.assigneeId;
  const frozenRows = rows.filter((entry) => rowIsFrozen(entry.status));
  if (
    frozenRows.length &&
    !rows.some((entry) => entry.memberId === currentMemberId && !rowIsFrozen(entry.status)) &&
    !visitClockIsOpen(job)
  ) {
    return (
      frozenRows.find((entry) => entry.memberId === currentMemberId) ??
      frozenRows[0]
    );
  }
  if (!currentMemberId && rows.some((entry) => entry.memberId)) {
    return (
      rows.find((entry) => entry.memberId && !rowIsFrozen(entry.status)) ??
      rows.find((entry) => entry.memberId) ??
      null
    );
  }
  let existing = currentMemberId
    ? rows.find((entry) => entry.memberId === currentMemberId)
    : rows.find((entry) => !entry.memberId);
  if (!existing && currentMemberId) {
    const primary = rows.find(
      (entry) => entry.id === visitTimesheetRowId(job.id, visitIndex),
    );
    if (
      primary &&
      (!primary.memberId || primary.memberId === currentMemberId)
    ) {
      existing = primary;
    }
  }
  if (existing && rowIsFrozen(existing.status)) return existing;
  if (
    existing?.memberId &&
    (!currentMemberId || existing.memberId !== currentMemberId)
  ) {
    existing = undefined;
  }

  const clockMs = visitDurationMs(job);
  const cursor = visitCursor(job.id, visitIndex);
  const useCursor =
    !serverRowsRead &&
    Boolean(cursor && currentMemberId && cursorStillMatches(cursor, job, rows));
  const durationMs =
    useCursor && cursor && currentMemberId
      ? Math.max(
          0,
          (cursor.segmentStartMs[currentMemberId] ?? 0) +
            Math.max(0, clockMs - cursor.lastHandoffElapsedMs),
        )
      : Math.max(
          0,
          clockMs - priorVisitDurationMs(state.entries, job, currentMemberId),
        );
  const primaryId = visitTimesheetRowId(job.id, visitIndex);
  const primaryRow = state.entries.find((entry) => entry.id === primaryId);
  const primaryTakenByOther = Boolean(
    primaryRow?.memberId && primaryRow.memberId !== currentMemberId,
  );
  const nextId =
    existing?.id ??
    (currentMemberId && primaryTakenByOther
      ? visitTimesheetRowId(job.id, visitIndex, currentMemberId, false)
      : primaryTakenByOther
        ? null
        : primaryId);
  if (!nextId) return existing ?? null;
  const nextEntry = entryFromJob(job, existing, {
    durationMs,
    id: nextId,
    memberId: existing?.memberId ?? currentMemberId,
  });
  if (!nextEntry) return existing ?? null;

  const merged = mergeVisitDraft(existing, nextEntry);
  const entries = existing
    ? state.entries.map((entry) =>
        entry.id === merged.id ? merged : entry,
      )
    : [...state.entries, merged];

  writeLocal({ ...state, entries }, { skipRemote: true });
  const changed =
    !existing ||
    existing.durationMs !== merged.durationMs ||
    existing.memberId !== merged.memberId ||
    existing.endedAt !== merged.endedAt;
  if (timesheetRemote() && changed) rememberPendingSaves([merged.id]);
  if (!existing) {
    flowEmitTimesheetCreated(merged);
  }
  return merged;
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

/** Upsert a visit-sourced draft from a user clock action. Submitted, approved, and locked rows stay put. */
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
  for (const pending of readPendingVisits()) {
    if (pending.jobId !== jobId || pending.visitIndex !== visitIndex) continue;
    const cursor = visitCursor(jobId, visitIndex);
    if (cursor && cursor.lastHandoffElapsedMs > pending.elapsedMs) continue;
    if (timesheetRemote()) {
      reconcileHandoffFromRead(pending, rowsForHandoffRead(jobId, visitIndex));
      continue;
    }
    const rows = visitRowsForJob(readLocal().entries, jobId, visitIndex);
    const handoff = snapshotHandoffTotal(
      refreshIncomingStart(pending, rows),
      rows,
    );
    applyVisitHandoff(handoff);
  }
  const saved = writeVisitTimesheetLocally(jobId, Boolean(timesheetRemote())) ?? local;
  try {
    await saveVisitRowsAfterRead(jobId, visitIndex);
    for (const handoff of readPendingVisits()) {
      if (handoff.jobId === jobId && handoff.visitIndex === visitIndex) {
        forgetSavedHandoff(handoff);
      }
    }
    forgetSupersededHandoffs(jobId, visitIndex);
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

/** Open visit clocks that have no timesheet row yet. Shown for office review; not saved on load. */
export function openVisitClocksWithoutTimesheet(): Job[] {
  const { jobs } = getScheduleSnapshot();
  const entries = readLocal().entries;
  return jobs.filter((job) => {
    if (job.kind === "stop" || job.kind === "assessment") return false;
    if (!visitClockIsOpen(job)) return false;
    const visitIndex = job.currentVisitIndex || 1;
    return !visitRowsForJob(entries, job.id, visitIndex).some(
      (entry) => !job.assigneeId || entry.memberId === job.assigneeId,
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
export function reopenTimesheet(entryId: string): boolean {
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
  void persistTimesheetReopen(next).catch((err) => {
    lastSyncError =
      err instanceof Error ? err.message : "Timesheet reopen failed";
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
    }
  });
  return true;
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
    if (!visitTimesheetReviewReady(entry)) return entry;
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
  return inv.movements
    .filter(
      (movement) =>
        movement.movementType === "consume" && movement.jobId === jobId,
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
  let billableCents = 0;
  if (invoice && invoice.status !== "void") {
    billableCents = invoiceSubtotalCents(invoice);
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
  const inPeriod = entriesInPayPeriod(withLiveDurations(entries), period);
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
    if (current && current.updatedAt > entry.updatedAt) {
      forgetPendingSaves([entry.id]);
      continue;
    }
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
    await remote.setStatus(entry.id, entry.status);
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

function forgetSupersededHandoffs(jobId: string, visitIndex: number) {
  const cursor = visitCursor(jobId, visitIndex);
  if (!cursor) return;
  for (const handoff of readPendingVisits()) {
    if (handoff.jobId !== jobId || handoff.visitIndex !== visitIndex) continue;
    if (handoff.elapsedMs < cursor.lastHandoffElapsedMs) {
      forgetPendingHandoff(handoff.id);
    }
  }
}

function forgetSavedHandoff(handoff: PendingVisitHandoff) {
  const rows = visitRowsForJob(
    readLocal().entries,
    handoff.jobId,
    handoff.visitIndex,
  );
  const outgoing = rows.find(
    (entry) => entry.memberId === handoff.outgoingMemberId,
  );
  if (!outgoing) return;
  if (readPendingSaves().includes(outgoing.id)) return;
  if (timesheetRemote() && !handoff.serverReconciled) return;
  if (
    handoff.serverReconciled &&
    handoff.outgoingTotalMs != null &&
    outgoing.durationMs !== handoff.outgoingTotalMs
  ) {
    return;
  }
  forgetPendingHandoff(handoff.id);
}

async function settleVisitRowsAfterRead(
  jobId: string,
  visitIndex: number,
): Promise<void> {
  await loadVisitTimesheetRows(jobId, visitIndex);
  for (const pending of readPendingVisits()) {
    if (pending.jobId !== jobId || pending.visitIndex !== visitIndex) continue;
    const cursor = visitCursor(jobId, visitIndex);
    if (cursor && cursor.lastHandoffElapsedMs > pending.elapsedMs) continue;
    reconcileHandoffFromRead(pending, rowsForHandoffRead(jobId, visitIndex));
  }
  const existing = visitRowsForJob(readLocal().entries, jobId, visitIndex);
  if (existing.length) writeVisitTimesheetLocally(jobId, true);
  await saveVisitRowsAfterRead(jobId, visitIndex);
  for (const handoff of readPendingVisits()) {
    if (handoff.jobId === jobId && handoff.visitIndex === visitIndex) {
      forgetSavedHandoff(handoff);
    }
  }
  forgetSupersededHandoffs(jobId, visitIndex);
}

async function reconcilePendingVisits(): Promise<void> {
  await enqueueVisitTimesheet(() => reconcilePendingVisitsNow());
}

async function reconcilePendingVisitsNow(): Promise<void> {
  const pending = readPendingVisits();
  const visits = new Map<string, { jobId: string; visitIndex: number }>();
  for (const handoff of pending) {
    visits.set(`${handoff.jobId}:${handoff.visitIndex}`, {
      jobId: handoff.jobId,
      visitIndex: handoff.visitIndex,
    });
  }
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

function captureVisitHandoffFromMemory(before: Job, after: Job) {
  if (before.assigneeId === after.assigneeId) return;
  if (!before.assigneeId) return;
  if (before.status !== "in_progress" && before.status !== "paused") return;
  const visitIndex = before.currentVisitIndex || 1;
  const elapsed =
    before.status === "in_progress"
      ? onSiteElapsedMs(before, Date.now())
      : Math.max(0, Math.round(before.onSiteAccumulatedMs || 0));
  const storedCursor = visitCursor(before.id, visitIndex);
  const rows = visitRowsForJob(readLocal().entries, before.id, visitIndex);
  const cursor =
    storedCursor && cursorStillMatches(storedCursor, before, rows)
      ? storedCursor
      : null;
  const priorElapsedMs = cursor?.lastHandoffElapsedMs ?? 0;
  const outgoingStartMs = cursor?.segmentStartMs[before.assigneeId] ?? 0;
  const incomingStartMs = after.assigneeId
    ? (rows.find((entry) => entry.memberId === after.assigneeId)?.durationMs ?? 0)
    : 0;
  const handoff: PendingVisitHandoff = {
    id: `${before.id}:${visitIndex}:${before.assigneeId}:${elapsed}:${Date.now()}`,
    jobId: before.id,
    visitIndex,
    outgoingMemberId: before.assigneeId,
    incomingMemberId: after.assigneeId,
    elapsedMs: elapsed,
    priorElapsedMs,
    outgoingStartMs,
    incomingStartMs,
    outgoingTotalMs: cursor
      ? Math.max(0, outgoingStartMs + (elapsed - priorElapsedMs))
      : rows.some((entry) => entry.memberId === before.assigneeId)
        ? null
        : null,
  };
  if (!cursor && rows.some((entry) => entry.memberId === before.assigneeId)) {
    handoff.outgoingTotalMs = outgoingTotalForHandoff(handoff, rows);
  }
  rememberPendingVisit(handoff);
  if (!rows.some((entry) => entry.memberId === before.assigneeId)) {
    const totalMs =
      handoff.outgoingTotalMs ??
      Math.max(0, elapsed - otherDurationAtHandoff(rows, handoff));
    handoff.outgoingTotalMs = totalMs;
    rememberPendingVisit(handoff);
    const primaryId = visitTimesheetRowId(before.id, visitIndex);
    const primaryTaken = readLocal().entries.some(
      (entry) => entry.id === primaryId && entry.memberId && entry.memberId !== before.assigneeId,
    );
    const created = entryFromJob(before, null, {
      durationMs: totalMs,
      memberId: before.assigneeId,
      id: primaryTaken
        ? visitTimesheetRowId(before.id, visitIndex, before.assigneeId, false)
        : primaryId,
    });
    if (created) {
      const state = readLocal();
      writeLocal(
        { ...state, entries: [...state.entries, created] },
        { skipRemote: true },
      );
      rememberPendingSaves([created.id]);
    }
  }
  applyVisitHandoff(handoff);
  noteVisitCursorAfterHandoff(handoff);
}

registerVisitHandoffCapture((before, after) => {
  captureVisitHandoffFromMemory(before as Job, after as Job);
});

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
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
