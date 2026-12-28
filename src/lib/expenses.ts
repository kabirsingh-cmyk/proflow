/** Expenses ledger — receipt OCR → vendor/date/total + optional job attach. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createEntityId, isDemoSeedOrgSlug } from "@/lib/ids";
import {
  flowEmitExpenseCreated,
  flowEmitExpenseUpdated,
} from "@/lib/flow/emitters";
import { formatMoney as formatInvoiceMoney } from "@/lib/invoices";
import { receiptDateForSave } from "@/lib/expense-month";
import { isFieldTech } from "@/lib/permissions";
import { todayIsoDate } from "@/lib/schedule";
import { linkedTeamMemberId } from "@/lib/timesheets";
import { getTeamSnapshot, memberDisplayName } from "@/lib/team";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  receiptExtension,
  receiptFileAllowed,
  receiptMimeType,
  receiptPath,
} from "@/lib/expense-receipt";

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
  receiptPath: string | null;
  rawEntities: Array<{
    type: string;
    mentionText: string;
    confidence: number | null;
  }> | null;
  jobId: string | null;
  isShopCost: boolean;
  status: ExpenseStatus;
  qboSyncStatus: ExpenseQboSyncStatus;
  qboTxnId: string | null;
  notes: string;
  createdByName: string;
  createdByUserId: string | null;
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

const OFFICE_COLUMNS =
  "id, organization_id, vendor, expense_date, total_cents, currency, category, line_hints, receipt_mime, receipt_name, receipt_path, raw_entities, job_id, is_shop_cost, status, qbo_sync_status, qbo_txn_id, notes, created_by_name, created_by_user_id, created_at, updated_at";
const TECH_COLUMNS =
  "id, organization_id, vendor, expense_date, currency, category, receipt_mime, receipt_name, receipt_path, job_id, is_shop_cost, status, notes, created_by_name, created_by_user_id, created_at, updated_at";

export function expenseLoadColumns(hideAmounts: boolean): string {
  return hideAmounts ? TECH_COLUMNS : OFFICE_COLUMNS;
}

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
      receiptPath: null,
      rawEntities: null,
      jobId: "job-chen-mow",
      isShopCost: false,
      status: "saved",
      qboSyncStatus: "stubbed",
      qboTxnId: null,
      notes: "Filters + belts for Chen RTU PM",
      createdByName: "Greg Edwards",
      createdByUserId: null,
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
      receiptPath: null,
      rawEntities: null,
      jobId: "job-chen-done",
      isShopCost: false,
      status: "saved",
      qboSyncStatus: "unlinked",
      qboTxnId: null,
      notes: "Emergency TXV for completed Chen call",
      createdByName: "Greg Edwards",
      createdByUserId: null,
      createdAt: "2026-12-06T22:10:00.000Z",
      updatedAt: "2026-12-06T22:10:00.000Z",
      ocrMode: "manual",
    },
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
      receiptPath: null,
      rawEntities: null,
      jobId: null,
      isShopCost: false,
      status: "saved",
      qboSyncStatus: "unlinked",
      qboTxnId: null,
      notes: "Filters + belt for Chen RTU PM — not linked yet",
      createdByName: "Greg Edwards",
      createdByUserId: null,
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
    receiptPath: typeof row.receiptPath === "string" ? row.receiptPath : null,
    rawEntities: Array.isArray(row.rawEntities) ? row.rawEntities : null,
    jobId: typeof row.jobId === "string" ? row.jobId : null,
    isShopCost: row.isShopCost === true,
    status,
    qboSyncStatus,
    qboTxnId: typeof row.qboTxnId === "string" ? row.qboTxnId : null,
    notes: typeof row.notes === "string" ? row.notes : "",
    createdByName:
      typeof row.createdByName === "string" ? row.createdByName : "",
    createdByUserId:
      typeof row.createdByUserId === "string" ? row.createdByUserId : null,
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
let cachedKey: string | null = null;
const SERVER_SNAPSHOT = cloneDefault();
let hydratePromise: Promise<void> | null = null;
let lastSyncError: string | null = null;
let loadedOrgId: string | null | undefined;
let listEpoch = 0;
let reloadAfterHydrate = false;

function noteExpenseListChanged() {
  listEpoch += 1;
}

export function getExpensesSyncError(): string | null {
  return lastSyncError;
}

export type ExpensesLoadState = {
  phase: "loading" | "ready" | "error";
  error: string | null;
  hasSavedCopy: boolean;
};

const SERVER_LOAD: ExpensesLoadState = {
  phase: "loading",
  error: null,
  hasSavedCopy: false,
};
let loadSnapshot: ExpensesLoadState = SERVER_LOAD;

function expensesNeedRemote(): boolean {
  const ws = getWorkspaceState();
  return Boolean(ws.orgId && (isSupabaseConfigured() || testRemote));
}

/** Load state for the Expenses screens. A new object is published when it changes. */
export function getExpensesLoadState(): ExpensesLoadState {
  if (typeof window === "undefined") return SERVER_LOAD;
  const ws = getWorkspaceState();
  const hasSavedCopy =
    ws.ready && getExpensesSnapshot().expenses.length > 0;
  let phase: ExpensesLoadState["phase"] = "ready";
  if (!ws.ready) phase = "loading";
  else if (expensesNeedRemote() && lastSyncError) phase = "error";
  else if (expensesNeedRemote() && loadedOrgId !== ws.orgId) phase = "loading";
  const error = phase === "error" ? lastSyncError : null;
  if (
    loadSnapshot.phase === phase &&
    loadSnapshot.error === error &&
    loadSnapshot.hasSavedCopy === hasSavedCopy
  ) {
    return loadSnapshot;
  }
  loadSnapshot = { phase, error, hasSavedCopy };
  return loadSnapshot;
}

export function getServerExpensesLoadState(): ExpensesLoadState {
  return SERVER_LOAD;
}

function storageKey(): string {
  const orgId = getWorkspaceState().orgId;
  return orgId ? `${EXPENSES_STORAGE_KEY}.${orgId}` : EXPENSES_STORAGE_KEY;
}

function readLocal(): ExpensesState {
  if (typeof window === "undefined") return memoryState;
  const key = storageKey();
  const raw = window.localStorage.getItem(key);
  if (key === cachedKey && raw === cachedRaw) return memoryState;
  cachedKey = key;
  cachedRaw = raw;
  memoryState = parseState(raw);
  return memoryState;
}

function writeLocal(next: ExpensesState) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(memoryState);
    cachedKey = storageKey();
    cachedRaw = raw;
    window.localStorage.setItem(cachedKey, raw);
    window.dispatchEvent(new Event(EXPENSES_CHANGE_EVENT));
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

export function expenseSamplesAllowed(): boolean {
  return demoExpensesAllowed();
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
    const orgId = getWorkspaceState().orgId;
    if (loadedOrgId !== undefined && loadedOrgId !== orgId) {
      memoryState = cloneDefault();
      cachedRaw = null;
      cachedKey = null;
      lastSyncError = null;
    }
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
  writeLocal({ expenses: demoSeedExpenses(), updatedAt: nowIso() });
}

export type CreateExpenseInput = {
  id?: string;
  vendor: string;
  expenseDate: string | null;
  totalCents: number;
  currency?: string;
  category?: string;
  lineHints?: ExpenseLineHint[];
  receiptMime?: string | null;
  receiptName?: string | null;
  receiptPath?: string | null;
  rawEntities?: Expense["rawEntities"];
  jobId?: string | null;
  isShopCost?: boolean;
  status?: ExpenseStatus;
  notes?: string;
  createdByName?: string;
  ocrMode?: Expense["ocrMode"];
  qboSyncStatus?: ExpenseQboSyncStatus;
};

export type ExpensePatch = Partial<
  Pick<
    Expense,
    | "vendor"
    | "expenseDate"
    | "totalCents"
    | "currency"
    | "category"
    | "lineHints"
    | "jobId"
    | "isShopCost"
    | "status"
    | "notes"
    | "qboSyncStatus"
    | "receiptPath"
    | "receiptMime"
    | "receiptName"
  >
>;

type ExpenseRow = {
  id: string;
  organization_id: string;
  vendor: string;
  expense_date: string | null;
  total_cents?: number;
  currency: string;
  category: string;
  line_hints?: unknown;
  receipt_mime: string | null;
  receipt_name: string | null;
  receipt_path?: string | null;
  raw_entities?: unknown;
  job_id: string | null;
  is_shop_cost?: boolean;
  status: string;
  qbo_sync_status?: string;
  qbo_txn_id?: string | null;
  notes: string;
  created_by_name: string;
  created_by_user_id?: string | null;
  created_at: string;
  updated_at: string;
};

function signedInName(): string {
  const memberId = linkedTeamMemberId();
  if (!memberId) return "";
  const member = getTeamSnapshot().members.find((row) => row.id === memberId);
  return member ? memberDisplayName(member) : "";
}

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
    receipt_path: expense.receiptPath,
    raw_entities: expense.rawEntities,
    job_id: expense.jobId,
    is_shop_cost: expense.isShopCost,
    status: expense.status,
    qbo_sync_status: expense.qboSyncStatus,
    qbo_txn_id: expense.qboTxnId,
    notes: expense.notes,
    created_by_name: expense.createdByName,
    created_by_user_id: expense.createdByUserId,
    created_at: expense.createdAt,
    updated_at: expense.updatedAt,
  };
}

function expenseFromRow(row: ExpenseRow): Expense | null {
  return normalizeExpense({
    id: row.id,
    vendor: row.vendor,
    expenseDate: row.expense_date,
    totalCents: row.total_cents ?? 0,
    currency: row.currency,
    category: row.category,
    lineHints: row.line_hints,
    receiptMime: row.receipt_mime,
    receiptName: row.receipt_name,
    receiptPath: row.receipt_path ?? null,
    rawEntities: row.raw_entities,
    jobId: row.job_id,
    isShopCost: row.is_shop_cost === true,
    status: row.status,
    qboSyncStatus: row.qbo_sync_status,
    qboTxnId: row.qbo_txn_id ?? null,
    notes: row.notes,
    createdByName: row.created_by_name,
    createdByUserId: row.created_by_user_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ocrMode: null,
  });
}

export type ExpenseRemote = {
  load: (orgId: string, hideAmounts: boolean) => Promise<Expense[]>;
  insert: (orgId: string, expense: Expense) => Promise<void>;
  update: (
    orgId: string,
    id: string,
    patch: Record<string, unknown>,
  ) => Promise<number>;
  upload: (path: string, file: Blob, mimeType: string) => Promise<void>;
  assignJobIfUnset?: (
    orgId: string,
    id: string,
    jobId: string,
  ) => Promise<number>;
  signUrl?: (path: string, expiresIn: number) => Promise<string>;
};

let testRemote: ExpenseRemote | null = null;

export function setExpenseRemoteForTests(remote: ExpenseRemote | null) {
  testRemote = remote;
  loadedOrgId = undefined;
  lastSyncError = null;
  loadSnapshot = SERVER_LOAD;
}

function remoteStore(): ExpenseRemote | null {
  if (testRemote) return testRemote;
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return null;
  return {
    async load(orgId, hideAmounts) {
      const sb = createClient();
      const { data, error } = await sb
        .from("expenses")
        .select(expenseLoadColumns(hideAmounts))
        .eq("organization_id", orgId)
        .neq("status", "void");
      if (error) throw error;
      return (data ?? [])
        .map((row) => expenseFromRow(row as unknown as ExpenseRow))
        .filter((row): row is Expense => Boolean(row));
    },
    async insert(orgId, expense) {
      const sb = createClient();
      const { error } = await sb.from("expenses").insert(expenseToRow(expense, orgId));
      if (error) throw error;
    },
    async update(orgId, id, patch) {
      const sb = createClient();
      const { data, error } = await sb
        .from("expenses")
        .update(patch)
        .eq("organization_id", orgId)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      return data?.length ?? 0;
    },
    async upload(path, file, mimeType) {
      const sb = createClient();
      const { error } = await sb.storage.from("expense-receipts").upload(path, file, {
        contentType: mimeType,
        upsert: false,
      });
      if (error) throw error;
    },
    async assignJobIfUnset(orgId, id, jobId) {
      const sb = createClient();
      const { data, error } = await sb
        .from("expenses")
        .update({
          job_id: jobId,
          is_shop_cost: false,
          updated_at: nowIso(),
        })
        .eq("organization_id", orgId)
        .eq("id", id)
        .is("job_id", null)
        .eq("is_shop_cost", false)
        .neq("status", "void")
        .select("id");
      if (error) throw error;
      return data?.length ?? 0;
    },
    async signUrl(path, expiresIn) {
      const sb = createClient();
      const { data, error } = await sb.storage
        .from("expense-receipts")
        .createSignedUrl(path, expiresIn);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error("This receipt photo could not be opened.");
      return data.signedUrl;
    },
  };
}

function patchToRow(patch: ExpensePatch, hideAmounts: boolean): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.vendor !== undefined) row.vendor = patch.vendor;
  if (patch.expenseDate !== undefined) row.expense_date = patch.expenseDate;
  if (!hideAmounts && patch.totalCents !== undefined) {
    row.total_cents = Math.max(0, Math.round(patch.totalCents));
  }
  if (patch.currency !== undefined) row.currency = patch.currency;
  if (patch.category !== undefined) row.category = patch.category;
  if (!hideAmounts && patch.lineHints !== undefined) row.line_hints = patch.lineHints;
  if (patch.jobId !== undefined) row.job_id = patch.jobId;
  if (patch.isShopCost !== undefined) row.is_shop_cost = patch.isShopCost;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.notes !== undefined) row.notes = patch.notes;
  if (patch.qboSyncStatus !== undefined) row.qbo_sync_status = patch.qboSyncStatus;
  if (patch.receiptPath !== undefined) row.receipt_path = patch.receiptPath;
  if (patch.receiptMime !== undefined) row.receipt_mime = patch.receiptMime;
  if (patch.receiptName !== undefined) row.receipt_name = patch.receiptName;
  row.updated_at = nowIso();
  return row;
}

export async function uploadExpenseReceipt(opts: {
  expenseId: string;
  file: File;
}): Promise<string> {
  const ws = getWorkspaceState();
  const remote = remoteStore();
  if (!ws.orgId || !ws.userId || !remote) {
    throw new Error("Sign in to save the receipt photo.");
  }
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const blocked = receiptFileAllowed(opts.file);
  if (blocked) throw new Error(blocked);
  const mimeType = receiptMimeType(opts.file.name, opts.file.type);
  const path = receiptPath({
    workspaceId: ws.orgId,
    userId: ws.userId,
    expenseId: opts.expenseId,
    random,
    ext: receiptExtension(opts.file.name, mimeType),
  });
  // supabase-js sends the File's own type and ignores contentType.
  const uploadFile = opts.file.type
    ? opts.file
    : new File([opts.file], opts.file.name, { type: mimeType });
  await remote.upload(path, uploadFile, mimeType);
  return path;
}

function createRetryRow(expense: Expense): Record<string, unknown> {
  return {
    vendor: expense.vendor,
    expense_date: expense.expenseDate,
    total_cents: expense.totalCents,
    currency: expense.currency,
    category: expense.category,
    line_hints: expense.lineHints,
    raw_entities: expense.rawEntities,
    receipt_mime: expense.receiptMime,
    receipt_name: expense.receiptName,
    receipt_path: expense.receiptPath,
    job_id: expense.jobId,
    is_shop_cost: expense.isShopCost,
    status: expense.status,
    notes: expense.notes,
    qbo_sync_status: expense.qboSyncStatus,
    updated_at: nowIso(),
  };
}

async function recoverLostCreate(
  remote: ExpenseRemote,
  orgId: string,
  expense: Expense,
  hideAmounts: boolean,
): Promise<boolean> {
  const rows = await remote.load(orgId, hideAmounts);
  const existing = rows.find((row) => row.id === expense.id);
  if (!existing || existing.createdByUserId !== expense.createdByUserId) {
    return false;
  }
  const changed = await remote.update(orgId, expense.id, createRetryRow(expense));
  return changed > 0;
}

export async function createExpense(input: CreateExpenseInput): Promise<Expense> {
  const ws = getWorkspaceState();
  const expense: Expense = {
    id: input.id || createExpenseId(),
    vendor: input.vendor.trim(),
    expenseDate: input.expenseDate
      ? receiptDateForSave(input.expenseDate, todayIsoDate())
      : input.expenseDate,
    totalCents: Math.max(0, Math.round(input.totalCents || 0)),
    currency: (input.currency || "USD").trim() || "USD",
    category: (input.category || "").trim(),
    lineHints: input.lineHints ?? [],
    receiptMime: input.receiptMime ?? null,
    receiptName: input.receiptName ?? null,
    receiptPath: input.receiptPath ?? null,
    rawEntities: input.rawEntities ?? null,
    jobId: input.jobId ?? null,
    isShopCost: input.isShopCost === true,
    status: input.status ?? "saved",
    qboSyncStatus: input.qboSyncStatus ?? "unlinked",
    qboTxnId: null,
    notes: input.notes ?? "",
    createdByName: input.createdByName ?? signedInName(),
    createdByUserId: ws.userId,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ocrMode: input.ocrMode ?? null,
  };
  const orgId = ws.orgId;
  const hideAmounts = isFieldTech(ws.membershipRole);
  const remote = remoteStore();
  if (remote && orgId) {
    try {
      await remote.insert(orgId, expense);
    } catch (error) {
      const recovered = await recoverLostCreate(
        remote,
        orgId,
        expense,
        hideAmounts,
      ).catch(() => false);
      if (!recovered) throw error;
    }
  }
  noteExpenseListChanged();
  if (orgId && getWorkspaceState().orgId !== orgId) {
    return expense;
  }
  const state = readLocal();
  writeLocal({
    expenses: [expense, ...state.expenses.filter((row) => row.id !== expense.id)],
    updatedAt: nowIso(),
  });
  flowEmitExpenseCreated(expense);
  await reloadExpensesAfterFailedLoad();
  return expense;
}

export async function updateExpense(
  id: string,
  patch: ExpensePatch,
): Promise<Expense | null> {
  const state = readLocal();
  const idx = state.expenses.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const prev = state.expenses[idx];
  const hideAmounts = isFieldTech(getWorkspaceState().membershipRole);
  const safePatch = hideAmounts
    ? { ...patch, totalCents: undefined, lineHints: undefined }
    : patch;
  const next: Expense = {
    ...prev,
    ...safePatch,
    totalCents:
      !hideAmounts && safePatch.totalCents != null
        ? Math.max(0, Math.round(safePatch.totalCents))
        : prev.totalCents,
    updatedAt: nowIso(),
  };
  const ws = getWorkspaceState();
  const orgId = ws.orgId;
  const remote = remoteStore();
  if (remote && orgId) {
    const changed = await remote.update(orgId, id, patchToRow(safePatch, hideAmounts));
    if (changed === 0) throw new Error("This receipt was not saved.");
  }
  noteExpenseListChanged();
  if (orgId && getWorkspaceState().orgId !== orgId) {
    return next;
  }
  const latest = readLocal();
  const current = latest.expenses.find((row) => row.id === id) ?? prev;
  const applied: Expense = { ...current, updatedAt: next.updatedAt };
  for (const key of Object.keys(safePatch) as Array<keyof ExpensePatch>) {
    const value = safePatch[key];
    if (value !== undefined) {
      (applied as Record<string, unknown>)[key] = value;
    }
  }
  if (!hideAmounts && safePatch.totalCents != null) {
    applied.totalCents = Math.max(0, Math.round(safePatch.totalCents));
  }
  const expenses = latest.expenses.some((row) => row.id === id)
    ? latest.expenses.map((row) => (row.id === id ? applied : row))
    : [applied, ...latest.expenses];
  writeLocal({ expenses, updatedAt: nowIso() });
  flowEmitExpenseUpdated(applied);
  await reloadExpensesAfterFailedLoad();
  return applied;
}

export async function voidExpense(id: string): Promise<Expense | null> {
  return updateExpense(id, { status: "void" });
}

export const EXPENSE_JOB_ALREADY_SET =
  "This receipt already has a job or is a shop cost.";

/**
 * Save the suggested job only while the server row still has no job and is not a shop cost.
 * The job id is the one the button showed.
 */
export async function assignSuggestedExpenseJob(
  id: string,
  jobId: string,
): Promise<Expense> {
  const ws = getWorkspaceState();
  const orgId = ws.orgId;
  const remote = remoteStore();
  const hideAmounts = isFieldTech(ws.membershipRole);

  const stillOpen = (row: Expense | undefined) =>
    Boolean(row && row.status !== "void" && !row.jobId && !row.isShopCost);

  if (remote && orgId) {
    const rows = await remote.load(orgId, hideAmounts);
    const current = rows.find((row) => row.id === id);
    if (!stillOpen(current)) {
      throw new Error(EXPENSE_JOB_ALREADY_SET);
    }
    const changed = remote.assignJobIfUnset
      ? await remote.assignJobIfUnset(orgId, id, jobId)
      : await remote.update(orgId, id, {
          job_id: jobId,
          is_shop_cost: false,
          updated_at: nowIso(),
        });
    if (changed === 0) throw new Error(EXPENSE_JOB_ALREADY_SET);
  } else {
    const current = readLocal().expenses.find((row) => row.id === id);
    if (!stillOpen(current)) throw new Error(EXPENSE_JOB_ALREADY_SET);
  }

  noteExpenseListChanged();
  const latest = readLocal();
  const prev = latest.expenses.find((row) => row.id === id);
  if (!prev) throw new Error("This receipt was not saved.");
  const applied: Expense = {
    ...prev,
    jobId,
    isShopCost: false,
    updatedAt: nowIso(),
  };
  writeLocal({
    expenses: latest.expenses.map((row) => (row.id === id ? applied : row)),
    updatedAt: nowIso(),
  });
  flowEmitExpenseUpdated(applied);
  await reloadExpensesAfterFailedLoad();
  return applied;
}

/** One-hour link, made when the receipt is opened. */
export async function signedExpenseReceiptUrl(path: string): Promise<string> {
  const remote = remoteStore();
  if (!remote?.signUrl) {
    throw new Error("This receipt photo could not be opened.");
  }
  return remote.signUrl(path, 60 * 60);
}

export async function markExpenseQboStubbed(id: string): Promise<Expense | null> {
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

/** After a save that followed a failed load, try the list again. Only a successful load clears the error. */
async function reloadExpensesAfterFailedLoad(): Promise<void> {
  if (!lastSyncError) return;
  await ensureExpensesHydrated();
}

export async function ensureExpensesHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready) return;
  ensureDemoSeed();

  if (!ws.orgId || (!isSupabaseConfigured() && !testRemote)) return;
  if (hydratePromise) {
    await hydratePromise;
    const current = getWorkspaceState();
    if (
      current.orgId &&
      (reloadAfterHydrate || loadedOrgId !== current.orgId)
    ) {
      return ensureExpensesHydrated();
    }
    return;
  }

  const orgId = ws.orgId;
  const epoch = listEpoch;
  hydratePromise = (async () => {
    try {
      const remote = remoteStore();
      if (!remote) return;
      const hideAmounts = isFieldTech(getWorkspaceState().membershipRole);
      const expenses = await remote.load(orgId, hideAmounts);
      if (getWorkspaceState().orgId !== orgId || listEpoch !== epoch) {
        reloadAfterHydrate = true;
        return;
      }
      writeLocal({ expenses, updatedAt: nowIso() });
      loadedOrgId = orgId;
      lastSyncError = null;
      reloadAfterHydrate = false;
    } catch {
      if (getWorkspaceState().orgId !== orgId) {
        reloadAfterHydrate = true;
        return;
      }
      lastSyncError = "Couldn't load receipts";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(EXPENSES_CHANGE_EVENT));
      }
    }
  })().finally(() => {
    hydratePromise = null;
  });

  await hydratePromise;
  if (reloadAfterHydrate) {
    reloadAfterHydrate = false;
    return ensureExpensesHydrated();
  }
}
