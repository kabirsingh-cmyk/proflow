/** Flat-rate price book — fixed products & services catalog (Jobber-style). */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createEntityId, orgScopedSeedId } from "@/lib/ids";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export type PriceBookItemType = "labor" | "material" | "other";

export type PriceBookItem = {
  id: string;
  name: string;
  description: string;
  /** Optional grouping label (e.g. Service calls, Materials). */
  category: string;
  /** Unit price in cents. */
  unitCents: number;
  itemType: PriceBookItemType;
  /** Seeded starter — shops may edit freely. */
  isSeed: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Snapshotted book line on a job (qty + price frozen at attach). */
export type JobPriceBookLine = {
  id: string;
  priceBookItemId: string;
  name: string;
  description: string;
  quantity: number;
  unitCents: number;
  itemType: PriceBookItemType;
};

export type JobBillingType = "flat_rate" | "time_and_materials";

export type PriceBookState = {
  items: PriceBookItem[];
  updatedAt: string | null;
};

export const PRICE_BOOK_STORAGE_KEY = "proflow.price-book.v1";
export const PRICE_BOOK_CHANGE_EVENT = "proflow-price-book-change";

export const ITEM_TYPE_LABELS: Record<PriceBookItemType, string> = {
  labor: "Labor",
  material: "Material",
  other: "Other",
};

export const BILLING_TYPE_LABELS: Record<JobBillingType, string> = {
  flat_rate: "Flat rate",
  time_and_materials: "Time & materials",
};

/** Compact chip copy for schedule cards / jobs index. */
export const BILLING_TYPE_SHORT_LABELS: Record<JobBillingType, string> = {
  flat_rate: "Flat",
  time_and_materials: "T&M",
};

export function normalizeBillingType(raw: unknown): JobBillingType {
  return raw === "flat_rate" ? "flat_rate" : "time_and_materials";
}

/** Invoice / complete copy — what lines get drafted for this mode. */
export function billingInvoiceHint(billingType: JobBillingType): string {
  return billingType === "flat_rate"
    ? "flat-rate book / fixed price (not visit labor hours)"
    : "visit labor hours + materials / charges";
}

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createPriceBookItemId(prefix = "pbi"): string {
  return id(prefix);
}

export function createPriceBookLineId(): string {
  return id("pbl");
}

function nowIso(): string {
  return new Date().toISOString();
}

function item(
  partial: Omit<PriceBookItem, "createdAt" | "updatedAt" | "archived" | "isSeed"> & {
    isSeed?: boolean;
    archived?: boolean;
    createdAt?: string;
    updatedAt?: string;
  },
): PriceBookItem {
  const t = partial.createdAt ?? "2026-12-06T06:00:00.000Z";
  return {
    isSeed: partial.isSeed ?? false,
    archived: partial.archived ?? false,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
    ...partial,
  };
}

/** Five vertical-agnostic starters for demo denser than ad-hoc cents. */
export const DEFAULT_PRICE_BOOK_ITEMS: PriceBookItem[] = [
  item({
    id: "pbi-diagnostic",
    name: "Diagnostic visit",
    description:
      "On-site diagnose — flat rate, waived if repair booked same trip.",
    category: "Service calls",
    unitCents: 9500,
    itemType: "labor",
    isSeed: true,
  }),
  item({
    id: "pbi-standard-service",
    name: "Standard service call",
    description:
      "First hour on site for routine service — materials billed separate.",
    category: "Service calls",
    unitCents: 18500,
    itemType: "labor",
    isSeed: true,
  }),
  item({
    id: "pbi-after-hours",
    name: "After-hours surcharge",
    description: "Flat add-on for nights / weekends / holidays.",
    category: "Surcharges",
    unitCents: 7500,
    itemType: "other",
    isSeed: true,
  }),
  item({
    id: "pbi-filter-replacement",
    name: "Filter replacement",
    description: "Standard filter change — each.",
    category: "Materials",
    unitCents: 4500,
    itemType: "material",
    isSeed: true,
  }),
  item({
    id: "pbi-flat-repair",
    name: "Flat-rate repair package",
    description: "Quoted repair package — labor + common parts included.",
    category: "Packages",
    unitCents: 34900,
    itemType: "labor",
    isSeed: true,
  }),
];

function cloneDefault(): PriceBookState {
  return {
    items: DEFAULT_PRICE_BOOK_ITEMS.map((row) => ({ ...row })),
    updatedAt: null,
  };
}

function normalizeItemType(raw: unknown): PriceBookItemType {
  if (raw === "material" || raw === "other" || raw === "labor") return raw;
  return "labor";
}

export function normalizePriceBookItem(raw: unknown): PriceBookItem | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) return null;
  const unitCents =
    typeof row.unitCents === "number"
      ? Math.round(row.unitCents)
      : typeof row.unit_cents === "number"
        ? Math.round(row.unit_cents)
        : 0;
  return {
    id:
      typeof row.id === "string" && row.id
        ? row.id
        : createPriceBookItemId(),
    name,
    description:
      typeof row.description === "string" ? row.description : "",
    category: typeof row.category === "string" ? row.category.trim() : "",
    unitCents: Number.isFinite(unitCents) ? Math.max(0, unitCents) : 0,
    itemType: normalizeItemType(row.itemType ?? row.item_type),
    isSeed: Boolean(row.isSeed ?? row.is_seed),
    archived: Boolean(row.archived),
    createdAt:
      typeof row.createdAt === "string"
        ? row.createdAt
        : typeof row.created_at === "string"
          ? row.created_at
          : nowIso(),
    updatedAt:
      typeof row.updatedAt === "string"
        ? row.updatedAt
        : typeof row.updated_at === "string"
          ? row.updated_at
          : nowIso(),
  };
}

export function normalizeJobPriceBookLine(raw: unknown): JobPriceBookLine | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) return null;
  const quantity =
    typeof row.quantity === "number" && Number.isFinite(row.quantity)
      ? row.quantity
      : 1;
  const unitCents =
    typeof row.unitCents === "number"
      ? Math.round(row.unitCents)
      : typeof row.unit_cents === "number"
        ? Math.round(row.unit_cents)
        : 0;
  return {
    id:
      typeof row.id === "string" && row.id
        ? row.id
        : createPriceBookLineId(),
    priceBookItemId:
      typeof row.priceBookItemId === "string"
        ? row.priceBookItemId
        : typeof row.price_book_item_id === "string"
          ? row.price_book_item_id
          : "",
    name,
    description:
      typeof row.description === "string" ? row.description : "",
    quantity,
    unitCents: Number.isFinite(unitCents) ? unitCents : 0,
    itemType: normalizeItemType(row.itemType ?? row.item_type),
  };
}

export function migrateJobPriceBookLines(raw: unknown): JobPriceBookLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => normalizeJobPriceBookLine(row))
    .filter((row): row is JobPriceBookLine => Boolean(row));
}

function parseState(raw: string | null): PriceBookState {
  if (!raw) return cloneDefault();
  try {
    const parsed = JSON.parse(raw) as Partial<PriceBookState>;
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((row) => normalizePriceBookItem(row))
          .filter((row): row is PriceBookItem => Boolean(row))
      : cloneDefault().items;
    const byId = new Map(items.map((row) => [row.id, row]));
    for (const seed of DEFAULT_PRICE_BOOK_ITEMS) {
      if (!byId.has(seed.id)) byId.set(seed.id, { ...seed });
    }
    return {
      items: Array.from(byId.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return cloneDefault();
  }
}

let memoryState: PriceBookState = cloneDefault();
let cachedRaw: string | null = null;
const SERVER_SNAPSHOT = cloneDefault();
let hydratedFromRemote = false;
let hydratePromise: Promise<void> | null = null;
let lastSyncError: string | null = null;

export function getPriceBookSyncError(): string | null {
  return lastSyncError;
}

function emitPriceBook() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PRICE_BOOK_CHANGE_EVENT));
}

function readLocal(): PriceBookState {
  if (typeof window === "undefined") return memoryState;
  const raw = window.localStorage.getItem(PRICE_BOOK_STORAGE_KEY);
  if (raw === cachedRaw) return memoryState;
  cachedRaw = raw;
  memoryState = parseState(raw);
  return memoryState;
}

function writeLocal(next: PriceBookState, opts?: { skipRemote?: boolean }) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    window.localStorage.setItem(PRICE_BOOK_STORAGE_KEY, raw);
    emitPriceBook();
  }
  if (!opts?.skipRemote) {
    void persistRemote(memoryState).catch((err) => {
      lastSyncError =
        err instanceof Error ? err.message : "Price book sync failed";
      emitPriceBook();
    });
  }
}

export function getPriceBookSnapshot(): PriceBookState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  return readLocal();
}

export function getServerPriceBookSnapshot(): PriceBookState {
  return SERVER_SNAPSHOT;
}

export function subscribePriceBook(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(PRICE_BOOK_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  const unsubWs = subscribeWorkspace(() => {
    void ensurePriceBookHydrated();
    onStoreChange();
  });
  return () => {
    window.removeEventListener(PRICE_BOOK_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
    unsubWs();
  };
}

export function activePriceBookItems(state: PriceBookState): PriceBookItem[] {
  return state.items
    .filter((row) => !row.archived)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getPriceBookItem(
  state: PriceBookState,
  itemId: string,
): PriceBookItem | undefined {
  return state.items.find((row) => row.id === itemId);
}

export function emptyPriceBookItem(): PriceBookItem {
  const t = nowIso();
  return {
    id: createPriceBookItemId(),
    name: "",
    description: "",
    category: "",
    unitCents: 0,
    itemType: "labor",
    isSeed: false,
    archived: false,
    createdAt: t,
    updatedAt: t,
  };
}

export function upsertPriceBookItem(
  input: PriceBookItem,
): { ok: true; item: PriceBookItem } | { ok: false; reason: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "Name is required." };
  if (!Number.isFinite(input.unitCents) || input.unitCents < 0) {
    return { ok: false, reason: "Unit price must be zero or more." };
  }
  const itemType = normalizeItemType(input.itemType);
  const state = readLocal();
  const existing = state.items.find((row) => row.id === input.id);
  const next: PriceBookItem = {
    ...input,
    name,
    description: input.description.trim(),
    category: input.category.trim(),
    unitCents: Math.round(input.unitCents),
    itemType,
    isSeed: existing?.isSeed ?? input.isSeed,
    archived: existing?.archived ?? false,
    createdAt: existing?.createdAt ?? input.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };
  const items = existing
    ? state.items.map((row) => (row.id === next.id ? next : row))
    : [...state.items, next];
  writeLocal({ ...state, items });
  return { ok: true, item: next };
}

export function archivePriceBookItem(itemId: string): boolean {
  const state = readLocal();
  if (!state.items.some((row) => row.id === itemId)) return false;
  writeLocal({
    ...state,
    items: state.items.map((row) =>
      row.id === itemId
        ? { ...row, archived: true, updatedAt: nowIso() }
        : row,
    ),
  });
  return true;
}

export function restorePriceBookItem(itemId: string): boolean {
  const state = readLocal();
  if (!state.items.some((row) => row.id === itemId)) return false;
  writeLocal({
    ...state,
    items: state.items.map((row) =>
      row.id === itemId
        ? { ...row, archived: false, updatedAt: nowIso() }
        : row,
    ),
  });
  return true;
}

export function duplicatePriceBookItem(itemId: string): PriceBookItem | null {
  const state = readLocal();
  const source = state.items.find((row) => row.id === itemId);
  if (!source) return null;
  const copy: PriceBookItem = {
    ...source,
    id: createPriceBookItemId(),
    name: `${source.name} (copy)`,
    isSeed: false,
    archived: false,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  writeLocal({ ...state, items: [...state.items, copy] });
  return copy;
}

export function snapshotJobLine(
  bookItem: PriceBookItem,
  quantity = 1,
): JobPriceBookLine {
  return {
    id: createPriceBookLineId(),
    priceBookItemId: bookItem.id,
    name: bookItem.name,
    description: bookItem.description,
    quantity,
    unitCents: bookItem.unitCents,
    itemType: bookItem.itemType,
  };
}

export function priceBookLineSubtotalCents(line: JobPriceBookLine): number {
  const qty = Number.isFinite(line.quantity) ? line.quantity : 0;
  const unit = Number.isFinite(line.unitCents) ? line.unitCents : 0;
  return Math.round(qty * unit);
}

export function priceBookLinesTotalCents(lines: JobPriceBookLine[]): number {
  return lines.reduce((sum, line) => sum + priceBookLineSubtotalCents(line), 0);
}

export function formatPriceBookMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/* —— Remote sync — Postgres is source of truth when org is online —— */

type ItemRow = {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  category: string;
  unit_cents: number;
  item_type: string;
  is_seed: boolean;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

function itemToRow(bookItem: PriceBookItem, organizationId: string): ItemRow {
  return {
    id: bookItem.id,
    organization_id: organizationId,
    name: bookItem.name,
    description: bookItem.description,
    category: bookItem.category,
    unit_cents: bookItem.unitCents,
    item_type: bookItem.itemType,
    is_seed: bookItem.isSeed,
    archived: bookItem.archived,
    created_at: bookItem.createdAt,
    updated_at: bookItem.updatedAt,
  };
}

function itemFromRow(row: ItemRow): PriceBookItem | null {
  return normalizePriceBookItem({
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    unitCents: row.unit_cents,
    itemType: row.item_type,
    isSeed: row.is_seed,
    archived: row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function loadRemote(orgId: string): Promise<PriceBookState | null> {
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from("price_book_items")
      .select("*")
      .eq("organization_id", orgId);
    if (error || !data?.length) return null;
    const items = data
      .map((row) => itemFromRow(row as ItemRow))
      .filter((row): row is PriceBookItem => Boolean(row));
    if (!items.length) return null;
    return { items, updatedAt: nowIso() };
  } catch {
    return null;
  }
}

async function seedRemote(orgId: string, orgSlug: string | null): Promise<PriceBookState> {
  const sb = createClient();
  const items = DEFAULT_PRICE_BOOK_ITEMS.map((row) => ({
    ...row,
    id: orgScopedSeedId(row.id, orgId, orgSlug),
  }));
  const { error } = await sb.from("price_book_items").upsert(
    items.map((row) => itemToRow(row, orgId)),
    { onConflict: "id" },
  );
  if (error) throw error;
  return { items, updatedAt: nowIso() };
}

async function persistRemote(state: PriceBookState): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const sb = createClient();
  const { error } = await sb.from("price_book_items").upsert(
    state.items.map((row) => itemToRow(row, ws.orgId!)),
    { onConflict: "id" },
  );
  if (error) throw error;
  lastSyncError = null;
}

export async function ensurePriceBookHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const remote = await loadRemote(ws.orgId!);
      if (remote) {
        writeLocal(remote, { skipRemote: true });
        hydratedFromRemote = true;
        lastSyncError = null;
        return;
      }
      const seeded = await seedRemote(ws.orgId!, ws.orgSlug);
      writeLocal(seeded, { skipRemote: true });
      hydratedFromRemote = true;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Price book could not sync from Postgres";
      emitPriceBook();
      // Do not claim remote truth — keep cache but surface the error.
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
