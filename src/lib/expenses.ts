/** Expenses ledger — receipt OCR → vendor/date/total + optional job attach. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createEntityId, isDemoSeedOrgSlug } from "@/lib/ids";
import {
  flowEmitExpenseCreated,
  flowEmitExpenseUpdated,
} from "@/lib/flow/emitters";
import { formatMoney as formatInvoiceMoney } from "@/lib/invoices";
import { getJob, getScheduleSnapshot } from "@/lib/schedule";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export type ExpenseStatus = "draft" | "saved" | "void";
export type ExpenseQboSyncStatus = "unlinked" | "stubbed" | "synced";

export type ExpenseLineHint = {
  description: string;
  amountCents: number | null;
  quantity: number | null;
  productCode: string;
};

export type Expense = {
  id: string;
  vendor: string;
  expenseDate: string | null;
  totalCents: number;
  currency: string;
  category: string;
  lineHints: ExpenseLineHint[];
  receiptMime: string | null;
  receiptName: string | null;
  rawEntities: Array<{
    type: string;
    mentionText: string;
    confidence: number | null;
  }> | null;
  jobId: string | null;
  status: ExpenseStatus;
  qboSyncStatus: ExpenseQboSyncStatus;
  qboTxnId: string | null;
  notes: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  /** OCR mode when created — live Document AI or local demo parse. */
  ocrMode: "live" | "demo" | "manual" | null;
};

export type ExpensesState = {
  expenses: Expense[];
  updatedAt: string | null;
};

export const EXPENSES_STORAGE_KEY = "proflow.expenses.v1";
export const EXPENSES_CHANGE_EVENT = "proflow-expenses-change";

function nowIso(): string {
  return new Date().toISOString();
}

export function formatMoney(cents: number, currency = "USD"): string {
  if (currency && currency !== "USD") {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
      }).format(cents / 100);
    } catch {
      /* fall through */
    }
  }
  return formatInvoiceMoney(cents);
}

export function createExpenseId(): string {
  return createEntityId("exp");
}

function cloneDefault(): ExpensesState {
  return { expenses: [], updatedAt: null };
}

function demoSeedExpenses(): Expense[] {
  const at = "2026-12-07T18:30:00.000Z";
  return [
    {
      id: "exp-johnstone-filters",
      vendor: "Johnstone Supply",
      expenseDate: "2026-12-07",
      totalCents: 18645,
      currency: "USD",
      category: "Parts",
      lineHints: [
        {
          description: "MERV-13 filter 20x25x2",
          amountCents: 4890,
          quantity: 6,
          productCode: "FLT-M13-2025",
        },
        {
          description: "RTU belt A54",
          amountCents: 2755,
          quantity: 2,
          productCode: "BLT-A54",
        },
      ],
      receiptMime: "image/jpeg",
      receiptName: "johnstone-receipt.jpg",
      rawEntities: null,
      jobId: "job-chen-mow",
      status: "saved",
      qboSyncStatus: "stubbed",
      qboTxnId: null,
      notes: "Filters + belts for Chen RTU PM",
      createdByName: "Greg Edwards",
      createdAt: at,
      updatedAt: at,
      ocrMode: "demo",
    },
    {
      id: "exp-ferguson-valve",
      vendor: "Ferguson HVAC",
      expenseDate: "2026-12-06",
      totalCents: 9420,
      currency: "USD",
      category: "Parts",
      lineHints: [
        {
          description: "Expansion valve 3/8",
          amountCents: 9420,
          quantity: 1,
          productCode: "TXV-38",
        },
      ],
      receiptMime: null,
      receiptName: null,
      rawEntities: null,
      jobId: "job-chen-done",
      status: "saved",
      qboSyncStatus: "unlinked",
      qboTxnId: null,
      notes: "Emergency TXV for completed Chen call",
      createdByName: "Greg Edwards",
      createdAt: "2026-12-06T22:10:00.000Z",
      updatedAt: "2026-12-06T22:10:00.000Z",
      ocrMode: "manual",
    },
    // Unlinked receipt — Exception desk categorize propose (job + category).
    {
      id: "exp-uncategorized-johnstone",
      vendor: "Johnstone Supply",
      expenseDate: "2026-12-08",
      totalCents: 6240,
      currency: "USD",
      category: "",
      lineHints: [
        {
          description: "MERV-13 filter 16x25x1",
          amountCents: 3120,
          quantity: 4,
          productCode: "FLT-M13-1625",
        },
        {
          description: "RTU belt A48",
          amountCents: 3120,
          quantity: 2,
          productCode: "BLT-A48",
        },
      ],
      receiptMime: null,
      receiptName: null,
      rawEntities: null,
      jobId: null,
      status: "saved",
      qboSyncStatus: "unlinked",
      qboTxnId: null,
      notes: "Filters + belt for Chen RTU PM — not linked yet",
      createdByName: "Greg Edwards",
      createdAt: "2026-12-08T16:00:00.000Z",
      updatedAt: "2026-12-08T16:00:00.000Z",
      ocrMode: "demo",
    },
  ];
}

function normalizeLine(raw: unknown): ExpenseLineHint | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<ExpenseLineHint>;
  return {
    description: typeof row.description === "string" ? row.description : "",
    amountCents:
      typeof row.amountCents === "number" && Number.isFinite(row.amountCents)
        ? Math.round(row.amountCents)
        : null,
    quantity:
      typeof row.quantity === "number" && Number.isFinite(row.quantity)
        ? row.quantity
        : null,
    productCode: typeof row.productCode === "string" ? row.productCode : "",
  };
}

function normalizeExpense(raw: unknown): Expense | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<Expense>;
  if (typeof row.id !== "string" || !row.id) return null;
  const status: ExpenseStatus =
    row.status === "draft" || row.status === "void" || row.status === "saved"
      ? row.status
      : "saved";
  const qboSyncStatus: ExpenseQboSyncStatus =
    row.qboSyncStatus === "stubbed" ||
    row.qboSyncStatus === "synced" ||
    row.qboSyncStatus === "unlinked"
      ? row.qboSyncStatus
      : "unlinked";
  const lineHints = Array.isArray(row.lineHints)
    ? row.lineHints
        .map((line) => normalizeLine(line))
        .filter((line): line is ExpenseLineHint => Boolean(line))
    : [];

  return {
    id: row.id,
    vendor: typeof row.vendor === "string" ? row.vendor : "",
    expenseDate: typeof row.expenseDate === "string" ? row.expenseDate : null,
    totalCents:
      typeof row.totalCents === "number" && Number.isFinite(row.totalCents)
        ? Math.round(row.totalCents)
        : 0,
    currency: typeof row.currency === "string" && row.currency ? row.currency : "USD",
    category: typeof row.category === "string" ? row.category : "",
    lineHints,
    receiptMime: typeof row.receiptMime === "string" ? row.receiptMime : null,
    receiptName: typeof row.receiptName === "string" ? row.receiptName : null,
    rawEntities: Array.isArray(row.rawEntities) ? row.rawEntities : null,
    jobId: typeof row.jobId === "string" ? row.jobId : null,
    status,
    qboSyncStatus,
    qboTxnId: typeof row.qboTxnId === "string" ? row.qboTxnId : null,
    notes: typeof row.notes === "string" ? row.notes : "",
    createdByName:
      typeof row.createdByName === "string" ? row.createdByName : "",
    createdAt: typeof row.createdAt === "string" ? row.createdAt : nowIso(),
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : nowIso(),
    ocrMode:
      row.ocrMode === "live" ||
      row.ocrMode === "demo" ||
      row.ocrMode === "manual"
        ? row.ocrMode
        : null,
  };
}

function parseState(raw: string | null): ExpensesState {
  if (!raw) return cloneDefault();
  try {
    const parsed = JSON.parse(raw) as Partial<ExpensesState>;
    const expenses = Array.isArray(parsed.expenses)
      ? parsed.expenses
          .map((row) => normalizeExpense(row))
          .filter((row): row is Expense => Boolean(row))
      : [];
    return { expenses, updatedAt: parsed.updatedAt ?? null };
  } catch {
    return cloneDefault();
  }
}

let memoryState: ExpensesState = cloneDefault();
let cachedRaw: string | null = null;
const SERVER_SNAPSHOT = cloneDefault();
let hydratedFromRemote = false;
let hydratePromise: Promise<void> | null = null;
let lastSyncError: string | null = null;

export function getExpensesSyncError(): string | null {
  return lastSyncError;
}

function readLocal(): ExpensesState {
  if (typeof window === "undefined") return memoryState;
  const raw = window.localStorage.getItem(EXPENSES_STORAGE_KEY);
  if (raw === cachedRaw) return memoryState;
  cachedRaw = raw;
  memoryState = parseState(raw);
  return memoryState;
}

function writeLocal(next: ExpensesState, opts?: { skipRemote?: boolean }) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    window.localStorage.setItem(EXPENSES_STORAGE_KEY, raw);
    window.dispatchEvent(new Event(EXPENSES_CHANGE_EVENT));
  }
  if (!opts?.skipRemote) {
    void persistRemote(memoryState).catch((err) => {
      lastSyncError =
        err instanceof Error ? err.message : "Expenses sync failed";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(EXPENSES_CHANGE_EVENT));
      }
    });
  }
}

const DEMO_EXPENSE_IDS = new Set([
  "exp-johnstone-filters",
  "exp-ferguson-valve",
  "exp-uncategorized-johnstone",
]);

function isRealOrgWorkspace(): boolean {
  const ws = getWorkspaceState();
  return Boolean(ws.orgId && !isDemoSeedOrgSlug(ws.orgSlug));
}

// Same input, same output: getExpensesSnapshot feeds useSyncExternalStore,
// which re-renders forever (React #185) if each read returns a new object.
let demoFilterInput: ExpensesState | null = null;
let demoFilterOutput: ExpensesState | null = null;

function withoutDemoExpenses(state: ExpensesState): ExpensesState {
  if (state === demoFilterInput && demoFilterOutput) return demoFilterOutput;
  const expenses = state.expenses.filter(
    (expense) => !DEMO_EXPENSE_IDS.has(expense.id),
  );
  demoFilterInput = state;
  demoFilterOutput =
    expenses.length === state.expenses.length ? state : { ...state, expenses };
  return demoFilterOutput;
}

function demoExpensesAllowed(): boolean {
  const ws = getWorkspaceState();
  if (!ws.ready) return false;
  if (!ws.orgId) return true;
  return isDemoSeedOrgSlug(ws.orgSlug);
}

export function getExpensesSnapshot(): ExpensesState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  const local = readLocal();
  if (isRealOrgWorkspace()) return withoutDemoExpenses(local);
  return local;
}

export function getServerExpensesSnapshot(): ExpensesState {
  return SERVER_SNAPSHOT;
}

export function subscribeExpenses(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = () => onStoreChange();
  window.addEventListener(EXPENSES_CHANGE_EVENT, onEvent);
  const unsubWs = subscribeWorkspace(() => {
    void ensureExpensesHydrated();
    onStoreChange();
  });
  void ensureExpensesHydrated();
  return () => {
    window.removeEventListener(EXPENSES_CHANGE_EVENT, onEvent);
    unsubWs();
  };
}

function ensureDemoSeed(): void {
  if (!demoExpensesAllowed()) return;
  const state = readLocal();
  if (state.expenses.length > 0) return;
  // Local preview (no org) or a named demo seed org, and only after ready.
  writeLocal(
    { expenses: demoSeedExpenses(), updatedAt: nowIso() },
    { skipRemote: true },
  );
}

export type CreateExpenseInput = {
  vendor: string;
  expenseDate: string | null;
  totalCents: number;
  currency?: string;
  category?: string;
  lineHints?: ExpenseLineHint[];
  receiptMime?: string | null;
  receiptName?: string | null;
  rawEntities?: Expense["rawEntities"];
  jobId?: string | null;
  status?: ExpenseStatus;
  notes?: string;
  createdByName?: string;
  ocrMode?: Expense["ocrMode"];
  qboSyncStatus?: ExpenseQboSyncStatus;
};

export function createExpense(input: CreateExpenseInput): Expense {
  const expense: Expense = {
    id: createExpenseId(),
    vendor: input.vendor.trim(),
    expenseDate: input.expenseDate,
    totalCents: Math.max(0, Math.round(input.totalCents || 0)),
    currency: (input.currency || "USD").trim() || "USD",
    category: (input.category || "").trim(),
    lineHints: input.lineHints ?? [],
    receiptMime: input.receiptMime ?? null,
    receiptName: input.receiptName ?? null,
    rawEntities: input.rawEntities ?? null,
    jobId: input.jobId ?? null,
    status: input.status ?? "saved",
    qboSyncStatus: input.qboSyncStatus ?? "unlinked",
    qboTxnId: null,
    notes: input.notes ?? "",
    createdByName: input.createdByName || "Greg Edwards",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ocrMode: input.ocrMode ?? null,
  };
  const state = readLocal();
  writeLocal({
    expenses: [expense, ...state.expenses],
    updatedAt: nowIso(),
  });
  flowEmitExpenseCreated(expense);
  return expense;
}

export function updateExpense(
  id: string,
  patch: Partial<
    Pick<
      Expense,
      | "vendor"
      | "expenseDate"
      | "totalCents"
      | "currency"
      | "category"
      | "lineHints"
      | "jobId"
      | "status"
      | "notes"
      | "qboSyncStatus"
    >
  >,
): Expense | null {
  const state = readLocal();
  const idx = state.expenses.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const prev = state.expenses[idx];
  const next: Expense = {
    ...prev,
    ...patch,
    totalCents:
      patch.totalCents != null
        ? Math.max(0, Math.round(patch.totalCents))
        : prev.totalCents,
    updatedAt: nowIso(),
  };
  const expenses = [...state.expenses];
  expenses[idx] = next;
  writeLocal({ expenses, updatedAt: nowIso() });
  flowEmitExpenseUpdated(next);
  return next;
}

export function voidExpense(id: string): Expense | null {
  return updateExpense(id, { status: "void" });
}

export function markExpenseQboStubbed(id: string): Expense | null {
  return updateExpense(id, { qboSyncStatus: "stubbed" });
}

export function expensesForJob(jobId: string): Expense[] {
  return readLocal().expenses.filter(
    (e) => e.jobId === jobId && e.status !== "void",
  );
}

export function expensesCostCentsForJob(jobId: string): number {
  return expensesForJob(jobId).reduce((sum, e) => sum + e.totalCents, 0);
}

export function listActiveExpenses(): Expense[] {
  return readLocal()
    .expenses.filter((e) => e.status !== "void")
    .sort((a, b) => {
      const da = a.expenseDate || a.createdAt.slice(0, 10);
      const db = b.expenseDate || b.createdAt.slice(0, 10);
      return db.localeCompare(da);
    });
}

export function statusLabel(status: ExpenseStatus): string {
  if (status === "draft") return "Draft";
  if (status === "void") return "Void";
  return "Saved";
}

export function qboStatusLabel(status: ExpenseQboSyncStatus): string {
  if (status === "stubbed") return "QBO stub";
  if (status === "synced") return "Synced";
  return "Not in QBO";
}

/** Suggest a job when vendor/notes mention a customer or job title. */
export function suggestJobIdForExpense(opts: {
  vendor: string;
  notes?: string;
  lineHints?: ExpenseLineHint[];
}): string | null {
  const hay = [
    opts.vendor,
    opts.notes || "",
    ...(opts.lineHints || []).map((l) => l.description),
  ]
    .join(" ")
    .toLowerCase();

  const { jobs } = getScheduleSnapshot();
  const candidates = jobs.filter(
    (job) => job.kind === "job" && job.status !== "cancelled",
  );

  // Prefer open/recent jobs whose title or notes appear in receipt text.
  for (const job of candidates) {
    const tokens = [job.title, job.service, job.notes, job.internalNotes]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 5);
    if (tokens.some((t) => hay.includes(t))) return job.id;
  }

  // HVAC parts house receipts → attach to active Chen RTU PM when present.
  if (/johnstone|ferguson|carrier|trane|filter|belt|txv|rtu/i.test(hay)) {
    const chen = getJob("job-chen-mow");
    if (chen && chen.status !== "cancelled" && chen.status !== "done") {
      return chen.id;
    }
    const done = getJob("job-chen-done");
    if (done) return done.id;
  }

  return null;
}

type ExpenseRow = {
  id: string;
  organization_id: string;
  vendor: string;
  expense_date: string | null;
  total_cents: number;
  currency: string;
  category: string;
  line_hints: unknown;
  receipt_mime: string | null;
  receipt_name: string | null;
  raw_entities: unknown;
  job_id: string | null;
  status: string;
  qbo_sync_status: string;
  qbo_txn_id: string | null;
  notes: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
};

function expenseToRow(expense: Expense, orgId: string): ExpenseRow {
  return {
    id: expense.id,
    organization_id: orgId,
    vendor: expense.vendor,
    expense_date: expense.expenseDate,
    total_cents: expense.totalCents,
    currency: expense.currency,
    category: expense.category,
    line_hints: expense.lineHints,
    receipt_mime: expense.receiptMime,
    receipt_name: expense.receiptName,
    raw_entities: expense.rawEntities,
    job_id: expense.jobId,
    status: expense.status,
    qbo_sync_status: expense.qboSyncStatus,
    qbo_txn_id: expense.qboTxnId,
    notes: expense.notes,
    created_by_name: expense.createdByName,
    created_at: expense.createdAt,
    updated_at: expense.updatedAt,
  };
}

function expenseFromRow(row: ExpenseRow): Expense | null {
  return normalizeExpense({
    id: row.id,
    vendor: row.vendor,
    expenseDate: row.expense_date,
    totalCents: row.total_cents,
    currency: row.currency,
    category: row.category,
    lineHints: row.line_hints,
    receiptMime: row.receipt_mime,
    receiptName: row.receipt_name,
    rawEntities: row.raw_entities,
    jobId: row.job_id,
    status: row.status,
    qboSyncStatus: row.qbo_sync_status,
    qboTxnId: row.qbo_txn_id,
    notes: row.notes,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ocrMode: null,
  });
}

async function loadRemote(orgId: string): Promise<ExpensesState | null> {
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from("expenses")
      .select("*")
      .eq("organization_id", orgId);
    if (error || !data?.length) return null;
    const expenses = data
      .map((row) => expenseFromRow(row as ExpenseRow))
      .filter((row): row is Expense => Boolean(row));
    if (!expenses.length) return null;
    return { expenses, updatedAt: nowIso() };
  } catch {
    return null;
  }
}

async function persistRemote(state: ExpensesState): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const sb = createClient();
  const { error } = await sb.from("expenses").upsert(
    state.expenses.map((expense) => expenseToRow(expense, ws.orgId!)),
    { onConflict: "id" },
  );
  if (error) throw error;
  lastSyncError = null;
}

export async function ensureExpensesHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready) return;
  ensureDemoSeed();

  if (!ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const remote = await loadRemote(ws.orgId!);
      if (remote && remote.expenses.length) {
        writeLocal(remote, { skipRemote: true });
        hydratedFromRemote = true;
        lastSyncError = null;
        return;
      }
      if (isDemoSeedOrgSlug(ws.orgSlug)) {
        ensureDemoSeed();
        const local = readLocal();
        if (local.expenses.length) {
          await persistRemote(local);
        }
        writeLocal(local, { skipRemote: true });
      } else {
        const local = withoutDemoExpenses(readLocal());
        if (local.expenses.length) {
          await persistRemote(local);
        }
        writeLocal(local, { skipRemote: true });
      }
      hydratedFromRemote = true;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Expenses could not sync from Postgres";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(EXPENSES_CHANGE_EVENT));
      }
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
