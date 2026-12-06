/** Timesheets + job costing — visit time → entries, labor cost from team rates. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  DEFAULT_LABOR_RATE_CENTS,
  findInvoiceForJob,
  formatMoney as formatInvoiceMoney,
  invoiceSubtotalCents,
  laborHoursFromMs,
  type Invoice,
} from "@/lib/invoices";
import {
  formatOnSiteClock,
  getJob,
  getScheduleSnapshot,
  type Job,
} from "@/lib/schedule";
import {
  getInventorySnapshot,
  type InventoryItem,
  type InventoryMovement,
} from "@/lib/inventory";
import {
  getTeamSnapshot,
  memberDisplayName,
  type TeamMember,
} from "@/lib/team";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { createEntityId } from "@/lib/ids";

export type TimesheetSource = "visit" | "manual";
export type TimesheetStatus = "draft" | "approved" | "locked";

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
  totalCostCents: number;
  billableCents: number;
  marginCents: number;
  marginPct: number | null;
  entries: TimesheetEntry[];
  invoice: Invoice | null;
  missingCostRate: boolean;
};

export const TIMESHEETS_STORAGE_KEY = "proflow.timesheets.v1";
export const TIMESHEETS_CHANGE_EVENT = "proflow-timesheets-change";

/** Re-export for UI convenience. */
export const DEFAULT_BILL_RATE_CENTS = DEFAULT_LABOR_RATE_CENTS;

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

export function billableLaborCents(
  hours: number,
  billRateCents: number | null | undefined = DEFAULT_BILL_RATE_CENTS,
): number {
  const rate = billRateCents ?? DEFAULT_BILL_RATE_CENTS;
  if (!hours || rate <= 0) return 0;
  return Math.round(hours * rate);
}

function workDateFromJob(job: Job): string {
  if (job.date) return job.date;
  if (job.completedAt) {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Los_Angeles",
      }).format(new Date(job.completedAt));
    } catch {
      return job.completedAt.slice(0, 10);
    }
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date());
}

function findMember(memberId: string | null | undefined): TeamMember | null {
  if (!memberId) return null;
  return (
    getTeamSnapshot().members.find((member) => member.id === memberId) ?? null
  );
}

function entryFromJob(job: Job): TimesheetEntry | null {
  if (job.kind === "stop" || job.kind === "assessment") return null;
  const durationMs = Math.max(0, Math.round(job.onSiteAccumulatedMs || 0));
  if (durationMs <= 0 && job.status !== "done") return null;
  if (durationMs <= 0) return null;

  const hours = laborHoursFromMs(durationMs);
  const member = findMember(job.assigneeId);
  const costRate = hourlyCostRateCents(member);
  const now = nowIso();
  const visitIndex = job.currentVisitIndex || 1;

  return {
    id: `ts-visit-${job.id}-v${visitIndex}`,
    memberId: job.assigneeId,
    jobId: job.id,
    visitIndex,
    workDate: workDateFromJob(job),
    startedAt: job.startedAt,
    endedAt: job.completedAt,
    durationMs,
    hours,
    source: "visit",
    status: job.status === "done" ? "draft" : "draft",
    notes: job.service
      ? `On-site — ${job.service}`
      : `On-site — ${job.title || "Visit"}`,
    costRateCents: costRate,
    billRateCents: DEFAULT_BILL_RATE_CENTS,
    createdAt: now,
    updatedAt: now,
  };
}

function cloneDefault(): TimesheetsState {
  return { entries: [], updatedAt: null };
}

function normalizeEntry(raw: unknown): TimesheetEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const durationMs =
    typeof row.durationMs === "number"
      ? Math.max(0, Math.round(row.durationMs))
      : 0;
  const hours =
    typeof row.hours === "number" && row.hours > 0
      ? row.hours
      : laborHoursFromMs(durationMs);
  const source: TimesheetSource =
    row.source === "manual" ? "manual" : "visit";
  const status: TimesheetStatus =
    row.status === "approved" || row.status === "locked"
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
      typeof row.billRateCents === "number"
        ? row.billRateCents
        : DEFAULT_BILL_RATE_CENTS,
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
const SERVER_SNAPSHOT = cloneDefault();
let hydratedFromRemote = false;
let hydratePromise: Promise<void> | null = null;
let backfillDone = false;

function readLocal(): TimesheetsState {
  if (typeof window === "undefined") return memoryState;
  const raw = window.localStorage.getItem(TIMESHEETS_STORAGE_KEY);
  if (raw === cachedRaw) return memoryState;
  cachedRaw = raw;
  memoryState = parseState(raw);
  return memoryState;
}

let lastSyncError: string | null = null;

export function getTimesheetsSyncError(): string | null {
  return lastSyncError;
}

function writeLocal(next: TimesheetsState, opts?: { skipRemote?: boolean }) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    window.localStorage.setItem(TIMESHEETS_STORAGE_KEY, raw);
    window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
  }
  if (!opts?.skipRemote) {
    void persistRemote(memoryState).catch((err) => {
      lastSyncError =
        err instanceof Error ? err.message : "Timesheets sync failed";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(TIMESHEETS_CHANGE_EVENT));
      }
    });
  }
}

export function getTimesheetsSnapshot(): TimesheetsState {
  return readLocal();
}

export function getServerTimesheetsSnapshot(): TimesheetsState {
  return SERVER_SNAPSHOT;
}

export function subscribeTimesheets(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = () => onStoreChange();
  window.addEventListener(TIMESHEETS_CHANGE_EVENT, onEvent);
  const unsubWs = subscribeWorkspace(() => onStoreChange());
  return () => {
    window.removeEventListener(TIMESHEETS_CHANGE_EVENT, onEvent);
    unsubWs();
  };
}

/** Upsert a visit-sourced entry from a completed (or timed) job. Preserves approval. */
export function syncTimesheetFromJob(jobId: string): TimesheetEntry | null {
  const job = getJob(jobId);
  if (!job) return null;
  const nextEntry = entryFromJob(job);
  if (!nextEntry) return null;

  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === nextEntry.id);
  const merged: TimesheetEntry = existing
    ? {
        ...nextEntry,
        status: existing.status === "locked" ? "locked" : existing.status,
        notes: existing.source === "manual" ? existing.notes : nextEntry.notes,
        createdAt: existing.createdAt,
        updatedAt: nowIso(),
        // Keep approved rates if locked; otherwise refresh snapshots.
        costRateCents:
          existing.status === "locked"
            ? existing.costRateCents
            : nextEntry.costRateCents,
        billRateCents:
          existing.status === "locked"
            ? existing.billRateCents
            : nextEntry.billRateCents,
      }
    : nextEntry;

  const entries = existing
    ? state.entries.map((entry) =>
        entry.id === merged.id ? merged : entry,
      )
    : [...state.entries, merged];

  writeLocal({ ...state, entries });
  return merged;
}

/** Called after visit Complete — fire-and-forget safe. */
export function syncTimesheetFromCompletedJob(jobId: string): TimesheetEntry | null {
  return syncTimesheetFromJob(jobId);
}

/** Backfill entries for done jobs that have on-site time but no timesheet yet. */
export function backfillTimesheetsFromJobs(): number {
  const { jobs } = getScheduleSnapshot();
  const state = readLocal();
  const byId = new Map(state.entries.map((entry) => [entry.id, entry]));
  let added = 0;

  for (const job of jobs) {
    if (job.status !== "done") continue;
    if (!job.onSiteAccumulatedMs || job.onSiteAccumulatedMs <= 0) continue;
    const draft = entryFromJob(job);
    if (!draft) continue;
    if (byId.has(draft.id)) {
      const existing = byId.get(draft.id)!;
      if (existing.status === "locked") continue;
      // Refresh duration/rates for unlocked entries.
      byId.set(draft.id, {
        ...draft,
        status: existing.status,
        createdAt: existing.createdAt,
        updatedAt: nowIso(),
      });
      continue;
    }
    byId.set(draft.id, draft);
    added += 1;
  }

  const entries = Array.from(byId.values()).sort((a, b) =>
    b.workDate.localeCompare(a.workDate) || b.updatedAt.localeCompare(a.updatedAt),
  );
  writeLocal({ ...state, entries });
  backfillDone = true;
  return added;
}

export function ensureTimesheetsBackfilled(): void {
  if (typeof window === "undefined") return;
  if (backfillDone && readLocal().entries.length > 0) return;
  backfillTimesheetsFromJobs();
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

  const member = findMember(input.memberId ?? null);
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

  const entry: TimesheetEntry = {
    id: existing?.id ?? createTimesheetId("ts-man"),
    memberId: input.memberId ?? existing?.memberId ?? null,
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
      DEFAULT_BILL_RATE_CENTS,
    createdAt: existing?.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };

  const entries = existing
    ? state.entries.map((row) => (row.id === entry.id ? entry : row))
    : [...state.entries, entry];
  writeLocal({ ...state, entries });
  return { ok: true, entry };
}

export function setTimesheetStatus(
  entryId: string,
  status: TimesheetStatus,
): boolean {
  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === entryId);
  if (!existing) return false;
  if (existing.status === "locked" && status !== "locked") return false;
  const entries = state.entries.map((entry) =>
    entry.id === entryId
      ? { ...entry, status, updatedAt: nowIso() }
      : entry,
  );
  writeLocal({ ...state, entries });
  return true;
}

export function approveTimesheet(entryId: string): boolean {
  return setTimesheetStatus(entryId, "approved");
}

export function lockTimesheet(entryId: string): boolean {
  return setTimesheetStatus(entryId, "locked");
}

export function deleteTimesheet(entryId: string): boolean {
  const state = readLocal();
  const existing = state.entries.find((entry) => entry.id === entryId);
  if (!existing || existing.status === "locked") return false;
  if (existing.source === "visit") {
    // Soft-delete visit rows only when draft; prefer keep audit.
    if (existing.status !== "draft") return false;
  }
  writeLocal({
    ...state,
    entries: state.entries.filter((entry) => entry.id !== entryId),
  });
  return true;
}

export function entriesForJob(jobId: string): TimesheetEntry[] {
  return readLocal().entries.filter((entry) => entry.jobId === jobId);
}

export function entriesForMember(memberId: string): TimesheetEntry[] {
  return readLocal().entries.filter((entry) => entry.memberId === memberId);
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

export function partsCostBreakdown(jobId: string): {
  movement: InventoryMovement;
  item: InventoryItem | null;
  costCents: number;
}[] {
  const inv = getInventorySnapshot();
  const byItem = new Map(inv.items.map((item) => [item.id, item]));
  return inv.movements
    .filter(
      (movement) =>
        movement.movementType === "consume" && movement.jobId === jobId,
    )
    .map((movement) => {
      const item = byItem.get(movement.itemId) ?? null;
      return {
        movement,
        item,
        costCents: Math.round(movement.qty * (item?.costCents ?? 0)),
      };
    });
}

export function computeJobCosting(jobId: string): JobCosting {
  const job = getJob(jobId) ?? null;
  const entries = entriesForJob(jobId);
  // If no entries yet but job has on-site time, use live job clock for preview.
  let hours = entries.reduce((sum, entry) => sum + entry.hours, 0);
  let durationMs = entries.reduce((sum, entry) => sum + entry.durationMs, 0);
  let laborCost = entries.reduce(
    (sum, entry) => sum + laborCostCents(entry.hours, entry.costRateCents),
    0,
  );
  let missingCostRate = entries.some(
    (entry) => entry.hours > 0 && (entry.costRateCents == null || entry.costRateCents <= 0),
  );

  if (entries.length === 0 && job && (job.onSiteAccumulatedMs || 0) > 0) {
    durationMs = job.onSiteAccumulatedMs || 0;
    hours = laborHoursFromMs(durationMs);
    const member = findMember(job.assigneeId);
    const rate = hourlyCostRateCents(member);
    laborCost = laborCostCents(hours, rate);
    missingCostRate = hours > 0 && (rate == null || rate <= 0);
  }

  const partsCostCents = partsCostForJob(jobId);
  const invoice = findInvoiceForJob(jobId);
  let billableCents = 0;
  if (invoice && invoice.status !== "void") {
    billableCents = invoiceSubtotalCents(invoice);
  } else if (job?.priceCents && job.priceCents > 0) {
    billableCents = job.priceCents;
  } else {
    // Fallback: visit-sourced billable labor + charges on job.
    const billRate = entries[0]?.billRateCents ?? DEFAULT_BILL_RATE_CENTS;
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

  const totalCostCents = laborCost + partsCostCents;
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
    totalCostCents,
    billableCents,
    marginCents,
    marginPct,
    entries,
    invoice,
    missingCostRate,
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
        row.billableCents > 0 ||
        row.partsCostCents > 0 ||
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
  approvedCount: number;
};

export function rollupEntries(entries: TimesheetEntry[]): TimesheetRollup {
  return {
    hours: entries.reduce((sum, entry) => sum + entry.hours, 0),
    laborCostCents: entries.reduce(
      (sum, entry) => sum + laborCostCents(entry.hours, entry.costRateCents),
      0,
    ),
    billableLaborCents: entries.reduce(
      (sum, entry) =>
        sum + billableLaborCents(entry.hours, entry.billRateCents),
      0,
    ),
    entryCount: entries.length,
    draftCount: entries.filter((entry) => entry.status === "draft").length,
    approvedCount: entries.filter(
      (entry) => entry.status === "approved" || entry.status === "locked",
    ).length,
  };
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

async function loadRemote(orgId: string): Promise<TimesheetsState | null> {
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from("timesheet_entries")
      .select("*")
      .eq("organization_id", orgId);
    if (error || !data?.length) return null;
    const entries = data
      .map((row) => entryFromRow(row as EntryRow))
      .filter((entry): entry is TimesheetEntry => Boolean(entry));
    if (!entries.length) return null;
    return { entries, updatedAt: nowIso() };
  } catch {
    return null;
  }
}

async function persistRemote(state: TimesheetsState): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const sb = createClient();
  const { error } = await sb.from("timesheet_entries").upsert(
    state.entries.map((entry) => entryToRow(entry, ws.orgId!)),
    { onConflict: "id" },
  );
  if (error) throw error;
  lastSyncError = null;
}

export async function ensureTimesheetsHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  ensureTimesheetsBackfilled();

  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const remote = await loadRemote(ws.orgId!);
      if (remote && remote.entries.length) {
        writeLocal(
          { entries: remote.entries, updatedAt: nowIso() },
          { skipRemote: true },
        );
        backfillTimesheetsFromJobs();
        // Push any job-backfill rows that were missing remotely.
        await persistRemote(readLocal());
        hydratedFromRemote = true;
        lastSyncError = null;
        return;
      }
      backfillTimesheetsFromJobs();
      const local = readLocal();
      await persistRemote(local);
      writeLocal(local, { skipRemote: true });
      hydratedFromRemote = true;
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
