/** Flat-rate price book — fixed products & services catalog (Jobber-style). */

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createEntityId, isDemoSeedOrgSlug, orgScopedSeedId } from "@/lib/ids";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceClient,
} from "@/lib/workspace/store";
import { readTable } from "@/lib/workspace/price-free";
import { bookItemForPart, partPriceCents, partPriceItemId } from "@/lib/item-pricing";

export type PriceBookItemType = "labor" | "material" | "other";

/** Provenance — how the row entered the book (#7 ai_draft). */
export type PriceBookItemSource = "manual" | "ai_draft" | "import" | "seed";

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
  /** How the item was created (migration adds DB column). */
  source: PriceBookItemSource;
  /** Own SKU. Blank when linked to a part: the part's SKU is used. */
  sku: string;
  /** Own cost. Null when not set, or when linked: the part's cost is used. */
  costCents: number | null;
  /** The stock part this row prices. At most one row per part. */
  inventoryItemId: string | null;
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
  /** Set when this line was copied from an approved change order. */
  changeOrderId?: string | null;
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
  partial: Omit<
    PriceBookItem,
    | "createdAt"
    | "updatedAt"
    | "archived"
    | "isSeed"
    | "source"
    | "sku"
    | "costCents"
    | "inventoryItemId"
  > & {
    isSeed?: boolean;
    source?: PriceBookItemSource;
    inventoryItemId?: string | null;
    archived?: boolean;
    createdAt?: string;
    updatedAt?: string;
  },
): PriceBookItem {
  const t = partial.createdAt ?? "2026-12-06T06:00:00.000Z";
  const isSeed = partial.isSeed ?? false;
  return {
    ...partial,
    isSeed,
    source: partial.source ?? (isSeed ? "seed" : "manual"),
    sku: "",
    costCents: null,
    inventoryItemId: partial.inventoryItemId ?? null,
    archived: partial.archived ?? false,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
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

/** Prices for the demo stock parts. Never seeded into a real shop. */
const DEMO_PART_PRICE_ITEMS: PriceBookItem[] = (
  [
    ["item-therm-wifi", "Wi‑Fi thermostat", "HVAC", 18900],
    ["item-therm-std", "Standard thermostat", "HVAC", 7900],
    ["item-filter-16", "16×25×1 air filter", "HVAC", 1800],
    ["item-filter-20", "20×25×1 air filter", "HVAC", 2000],
    ["item-contactor", "40A contactor", "HVAC", 4500],
    ["item-capacitor", "45/5 µF dual run capacitor", "HVAC", 3800],
    ["item-pvc-elbow", "¾″ PVC elbow 90°", "Plumbing", 350],
    ["item-ball-valve", "¾″ ball valve", "Plumbing", 1800],
    ["item-pex-coupling", "½″ PEX coupling", "Plumbing", 400],
    ["item-wire-nuts", "Wire nut red (pack)", "Electrical", 650],
    ["item-romex-stub", "Romex stub kit", "Electrical", 2800],
    ["item-silicone", "White silicone tube", "General", 1200],
  ] as const
).map(([partId, name, category, unitCents]) =>
  item({
    id: partPriceItemId(partId),
    name,
    description: "",
    category,
    unitCents,
    itemType: "material",
    source: "import",
    inventoryItemId: partId,
  }),
);

const DEMO_ITEMS = [...DEFAULT_PRICE_BOOK_ITEMS, ...DEMO_PART_PRICE_ITEMS];

function cloneDefault(): PriceBookState {
  return {
    items: DEMO_ITEMS.map((row) => ({ ...row })),
    updatedAt: null,
  };
}

function normalizeItemType(raw: unknown): PriceBookItemType {
  if (raw === "material" || raw === "other" || raw === "labor") return raw;
  return "labor";
}

function normalizeItemSource(
  raw: unknown,
  isSeed: boolean,
): PriceBookItemSource {
  if (
    raw === "manual" ||
    raw === "ai_draft" ||
    raw === "import" ||
    raw === "seed"
  ) {
    return raw;
  }
  return isSeed ? "seed" : "manual";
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
  const isSeed = Boolean(row.isSeed ?? row.is_seed);
  const inventoryRaw = row.inventoryItemId ?? row.inventory_item_id;
  const costRaw = row.costCents ?? row.cost_cents;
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
    isSeed,
    source: normalizeItemSource(row.source, isSeed),
    sku: typeof row.sku === "string" ? row.sku.trim() : "",
    costCents:
      typeof costRaw === "number" && costRaw >= 0 ? Math.round(costRaw) : null,
    inventoryItemId:
      typeof inventoryRaw === "string" && inventoryRaw.trim()
        ? inventoryRaw.trim()
        : null,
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
    changeOrderId:
      typeof row.changeOrderId === "string"
        ? row.changeOrderId
        : typeof row.change_order_id === "string"
          ? row.change_order_id
          : null,
  };
}

export function migrateJobPriceBookLines(raw: unknown): JobPriceBookLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => normalizeJobPriceBookLine(row))
    .filter((row): row is JobPriceBookLine => Boolean(row));
}

function emptyPriceBook(): PriceBookState {
  return { items: [], updatedAt: null };
}

function preferDemoFallback(): boolean {
  const ws = getWorkspaceState();
  if (!ws.orgId) return true;
  return isDemoSeedOrgSlug(ws.orgSlug);
}

function priceBookStorageKey(orgId: string | null | undefined): string {
  return orgId ? `${PRICE_BOOK_STORAGE_KEY}:${orgId}` : PRICE_BOOK_STORAGE_KEY;
}

function parseState(raw: string | null): PriceBookState {
  const fallback = preferDemoFallback() ? cloneDefault() : emptyPriceBook();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<PriceBookState>;
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((row) => normalizePriceBookItem(row))
          .filter((row): row is PriceBookItem => Boolean(row))
      : fallback.items;
    const byId = new Map(items.map((row) => [row.id, row]));
    // Only merge fixed demo PKs for local preview / named demo orgs.
    if (preferDemoFallback()) {
      for (const seed of DEMO_ITEMS) {
        if (!byId.has(seed.id)) byId.set(seed.id, { ...seed });
      }
    }
    return {
      items: Array.from(byId.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return fallback;
  }
}

let memoryState: PriceBookState = cloneDefault();
let cachedRaw: string | null = null;
let cachedStorageKey: string | null = null;
const SERVER_SNAPSHOT = emptyPriceBook();
let hydratedFromRemote = false;
let hydratedOrgId: string | null = null;
let hydratePromise: Promise<void> | null = null;
let lastSyncError: string | null = null;
let bookSaveSeq = 0;
const savedAtSeq = new Map<string, number>();

function notePriceBookSave(itemId: string) {
  bookSaveSeq += 1;
  savedAtSeq.set(itemId, bookSaveSeq);
}

export type PriceBookSaveResult =
  | { ok: true; item: PriceBookItem }
  | { ok: false; reason: string };

/** Fields to change on an existing item. Unlisted fields stay as saved. */
export type PriceBookItemPatch = Partial<PriceBookItem> & { id: string };

function errorText(err: unknown, fallback: string): string {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
}

export function getPriceBookSyncError(): string | null {
  return lastSyncError;
}

function emitPriceBook() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PRICE_BOOK_CHANGE_EVENT));
}

function readLocal(): PriceBookState {
  if (typeof window === "undefined") return memoryState;
  const ws = getWorkspaceState();
  const key = priceBookStorageKey(ws.orgId);
  const raw = window.localStorage.getItem(key);
  if (raw === cachedRaw && key === cachedStorageKey) return memoryState;
  cachedRaw = raw;
  cachedStorageKey = key;
  memoryState = parseState(raw);
  return memoryState;
}

function writeLocal(next: PriceBookState) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const ws = getWorkspaceState();
    const key = priceBookStorageKey(ws.orgId);
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    cachedStorageKey = key;
    window.localStorage.setItem(key, raw);
    emitPriceBook();
  }
}

function saveFailure(err: unknown): PriceBookSaveResult {
  const raw = errorText(err, "Price book didn't save");
  return {
    ok: false,
    reason: /price_book_items_one_per_part_idx/.test(raw)
      ? "That part already has a price book item."
      : /price_book_items_org_sku_idx/.test(raw)
        ? "Another item already uses that SKU."
        : raw,
  };
}

function showSavedItem(row: PriceBookItem) {
  const state = readLocal();
  const known = state.items.some((item) => item.id === row.id);
  writeLocal({
    ...state,
    items: known
      ? state.items.map((item) => (item.id === row.id ? row : item))
      : [...state.items, row],
  });
  notePriceBookSave(row.id);
}

/**
 * Save one row, then show it. Only this row is written, so two people editing
 * different items never overwrite each other, and a failed save never appears
 * on screen as saved.
 */
async function saveRow(row: PriceBookItem): Promise<PriceBookSaveResult> {
  try {
    await persistRemote(row);
  } catch (err) {
    return saveFailure(err);
  }
  showSavedItem(row);
  return { ok: true, item: row };
}

async function saveExisting(
  id: string,
  fields: Record<string, unknown>,
  fallback: PriceBookItem,
): Promise<PriceBookSaveResult> {
  try {
    const saved = await persistRemoteUpdate(id, fields);
    const row = saved ?? fallback;
    showSavedItem(row);
    return { ok: true, item: row };
  } catch (err) {
    return saveFailure(err);
  }
}

export function getPriceBookSnapshot(): PriceBookState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

/** True once this org's price book has been read from Postgres. */
export function isPriceBookHydratedForOrg(orgId: string): boolean {
  return hydratedFromRemote && hydratedOrgId === orgId;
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
    source: "manual",
    sku: "",
    costCents: null,
    inventoryItemId: null,
    archived: false,
    createdAt: t,
    updatedAt: t,
  };
}

/** Wait for this shop's price book. False when it could not be loaded. */
export async function priceBookReady(): Promise<boolean> {
  await ensurePriceBookHydrated();
  const { orgId } = getWorkspaceState();
  return !orgId || !isSupabaseConfigured() || isPriceBookHydratedForOrg(orgId);
}

const NOT_LOADED = {
  ok: false,
  reason: "The price book hasn't loaded. Check your connection and try again.",
} as const;

function patchFields(
  existing: PriceBookItem,
  input: PriceBookItem | PriceBookItemPatch,
): { fields: Record<string, unknown>; next: PriceBookItem } | { error: string } {
  const fields: Record<string, unknown> = {};
  const next = { ...existing };
  const inventoryItemId =
    input.inventoryItemId !== undefined
      ? input.inventoryItemId || null
      : existing.inventoryItemId;
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) return { error: "Name is required." };
    if (name !== existing.name) {
      fields.name = name;
      next.name = name;
    }
  }
  if (input.description !== undefined) {
    const description = input.description.trim();
    if (description !== existing.description) {
      fields.description = description;
      next.description = description;
    }
  }
  if (input.category !== undefined) {
    const category = input.category.trim();
    if (category !== existing.category) {
      fields.category = category;
      next.category = category;
    }
  }
  if (input.unitCents !== undefined) {
    if (!Number.isFinite(input.unitCents) || input.unitCents < 0) {
      return { error: "Unit price must be zero or more." };
    }
    const unitCents = Math.round(input.unitCents);
    if (unitCents !== existing.unitCents) {
      fields.unit_cents = unitCents;
      next.unitCents = unitCents;
    }
  }
  if (input.itemType !== undefined) {
    const itemType = normalizeItemType(input.itemType);
    if (itemType !== existing.itemType) {
      fields.item_type = itemType;
      next.itemType = itemType;
    }
  }
  if (input.inventoryItemId !== undefined && inventoryItemId !== existing.inventoryItemId) {
    fields.inventory_item_id = inventoryItemId;
    next.inventoryItemId = inventoryItemId;
  }
  const linked = Boolean(inventoryItemId);
  if (input.sku !== undefined || input.inventoryItemId !== undefined) {
    const sku = linked ? "" : (input.sku ?? existing.sku).trim();
    if (sku !== existing.sku) {
      fields.sku = sku;
      next.sku = sku;
    }
  }
  if (input.costCents !== undefined || input.inventoryItemId !== undefined) {
    const costCents = linked
      ? null
      : input.costCents !== undefined
        ? input.costCents
        : existing.costCents;
    if (costCents !== existing.costCents) {
      fields.cost_cents = costCents;
      next.costCents = costCents;
    }
  }
  if (input.archived !== undefined && input.archived !== existing.archived) {
    fields.archived = input.archived;
    next.archived = input.archived;
  }
  next.updatedAt = nowIso();
  return { fields, next };
}

/** Screens should call saveBookItem in item-catalog, which also checks part SKUs. */
export async function upsertPriceBookItem(
  input: PriceBookItem | PriceBookItemPatch,
): Promise<PriceBookSaveResult> {
  if (!(await priceBookReady())) return NOT_LOADED;
  const { items } = readLocal();
  const existing = items.find((row) => row.id === input.id);
  const inventoryItemId =
    input.inventoryItemId !== undefined
      ? input.inventoryItemId || null
      : existing?.inventoryItemId ?? null;
  if (inventoryItemId) {
    const linked = bookItemForPart(items, inventoryItemId);
    if (linked && linked.id !== input.id) {
      return {
        ok: false,
        reason: `That part is already linked to “${linked.name}”${linked.archived ? " (archived)" : ""}. A part has one price book item.`,
      };
    }
  }
  if (existing) {
    const patched = patchFields(existing, input);
    if ("error" in patched) return { ok: false, reason: patched.error };
    if (!Object.keys(patched.fields).length) return { ok: true, item: existing };
    return saveExisting(existing.id, patched.fields, patched.next);
  }
  const created = input as PriceBookItem;
  const name = (created.name ?? "").trim();
  if (!name) return { ok: false, reason: "Name is required." };
  if (!Number.isFinite(created.unitCents) || created.unitCents < 0) {
    return { ok: false, reason: "Unit price must be zero or more." };
  }
  return saveRow({
    ...created,
    name,
    description: (created.description ?? "").trim(),
    category: (created.category ?? "").trim(),
    unitCents: Math.round(created.unitCents),
    itemType: normalizeItemType(created.itemType),
    isSeed: created.isSeed ?? false,
    source: created.source ?? "manual",
    sku: inventoryItemId ? "" : (created.sku ?? "").trim(),
    costCents: inventoryItemId ? null : created.costCents ?? null,
    inventoryItemId,
    archived: created.archived ?? false,
    createdAt: created.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  });
}

async function setArchived(
  itemId: string,
  archived: boolean,
): Promise<PriceBookSaveResult> {
  if (!(await priceBookReady())) return NOT_LOADED;
  const row = readLocal().items.find((item) => item.id === itemId);
  if (!row) return { ok: false, reason: "Item not found." };
  if (archived && row.inventoryItemId) {
    return {
      ok: false,
      reason: `“${row.name}” is the selling price for a stock part. Change that price on the part instead of archiving this item.`,
    };
  }
  return saveExisting(
    row.id,
    { archived },
    { ...row, archived, updatedAt: nowIso() },
  );
}

export async function renameLinkedPriceBookItem(
  partId: string,
  name: string,
): Promise<PriceBookSaveResult> {
  if (!(await priceBookReady())) return NOT_LOADED;
  const linked = bookItemForPart(readLocal().items, partId);
  if (!linked || linked.name === name) return { ok: true, item: linked ?? emptyPriceBookItem() };
  return saveExisting(
    linked.id,
    { name },
    { ...linked, name, updatedAt: nowIso() },
  );
}

export async function setLinkedPriceBookArchived(
  partId: string,
  archived: boolean,
): Promise<PriceBookSaveResult> {
  if (!(await priceBookReady())) return NOT_LOADED;
  const linked = bookItemForPart(readLocal().items, partId);
  if (!linked) return { ok: true, item: emptyPriceBookItem() };
  if (linked.archived === archived) return { ok: true, item: linked };
  return saveExisting(
    linked.id,
    { archived },
    { ...linked, archived, updatedAt: nowIso() },
  );
}

export function archivePriceBookItem(
  itemId: string,
): Promise<PriceBookSaveResult> {
  return setArchived(itemId, true);
}

export function restorePriceBookItem(
  itemId: string,
): Promise<PriceBookSaveResult> {
  return setArchived(itemId, false);
}

export async function duplicatePriceBookItem(
  itemId: string,
): Promise<PriceBookSaveResult> {
  if (!(await priceBookReady())) return NOT_LOADED;
  const source = readLocal().items.find((row) => row.id === itemId);
  if (!source) return { ok: false, reason: "Item not found." };
  return saveRow({
    ...source,
    id: createPriceBookItemId(),
    name: `${source.name} (copy)`,
    isSeed: false,
    source: "manual",
    // The part and the SKU stay with the original.
    sku: "",
    inventoryItemId: null,
    archived: false,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
}

/** Price book rows for these parts, read fresh so billing uses today's price. */
export async function loadBookItemsForParts(
  partIds: string[],
): Promise<PriceBookItem[]> {
  const { orgId } = getWorkspaceState();
  if (!orgId || !isSupabaseConfigured()) {
    return readLocal().items.filter(
      (row) => row.inventoryItemId && partIds.includes(row.inventoryItemId),
    );
  }
  const { data, error } = await workspaceClient()
    .from(readTable("price_book_items", getWorkspaceState().membershipRole))
    .select("*")
    .eq("organization_id", orgId)
    .in("inventory_item_id", partIds);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((row) => itemFromRow(row as ItemRow))
    .filter((row): row is PriceBookItem => Boolean(row));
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

/** A part's selling price for display. Never shows a missing price as $0. */
export function partPriceLabel(items: PriceBookItem[], partId: string): string {
  const cents = partPriceCents(items, partId);
  return cents == null ? "No price" : formatPriceBookMoney(cents);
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
  source?: string;
  sku?: string;
  cost_cents?: number | null;
  inventory_item_id?: string | null;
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
    source: bookItem.source,
    sku: bookItem.sku,
    cost_cents: bookItem.costCents,
    inventory_item_id: bookItem.inventoryItemId,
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
    source: row.source,
    sku: row.sku,
    costCents: row.cost_cents,
    inventoryItemId: row.inventory_item_id ?? null,
    archived: row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function stripMissingPriceBookColumns<T extends Record<string, unknown>>(
  rows: T[],
  errorMessage: string,
): T[] | null {
  const missingInventory = /inventory_item_id|column/i.test(errorMessage);
  const missingSource = /source|column/i.test(errorMessage);
  if (
    !/does not exist|schema cache/i.test(errorMessage) ||
    (!missingInventory && !missingSource)
  ) {
    return null;
  }
  return rows.map((row) => {
    const next = { ...row };
    if (missingInventory) delete next.inventory_item_id;
    if (missingSource) delete next.source;
    return next;
  });
}

async function loadRemote(orgId: string): Promise<PriceBookState | null> {
  const sb = workspaceClient();
  const { data, error } = await sb
    .from(readTable("price_book_items", getWorkspaceState().membershipRole))
    .select("*")
    .eq("organization_id", orgId);
  if (error) throw error;
  if (!data?.length) return null;
  const items = data
    .map((row) => itemFromRow(row as ItemRow))
    .filter((row): row is PriceBookItem => Boolean(row));
  if (!items.length) return null;
  return { items, updatedAt: nowIso() };
}

async function seedRemote(orgId: string, orgSlug: string | null): Promise<PriceBookState> {
  const sb = workspaceClient();
  const items = DEFAULT_PRICE_BOOK_ITEMS.map((row) => ({
    ...row,
    id: orgScopedSeedId(row.id, orgId, orgSlug),
  }));
  const rows = items.map((row) => itemToRow(row, orgId));
  let { error } = await sb
    .from("price_book_items")
    .upsert(rows, { onConflict: "id" });
  if (error) {
    const stripped = stripMissingPriceBookColumns(
      rows as unknown as Record<string, unknown>[],
      error.message,
    );
    if (stripped) {
      ({ error } = await sb
        .from("price_book_items")
        .upsert(stripped, { onConflict: "id" }));
    }
  }
  if (error) throw error;
  return { items, updatedAt: nowIso() };
}

async function persistRemote(bookItem: PriceBookItem): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const { error } = await workspaceClient()
    .from("price_book_items")
    .upsert(itemToRow(bookItem, ws.orgId), { onConflict: "id" });
  if (error) throw error;
  lastSyncError = null;
}

async function persistRemoteUpdate(
  id: string,
  fields: Record<string, unknown>,
): Promise<PriceBookItem | null> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return null;
  const { data, error } = await workspaceClient()
    .from("price_book_items")
    .update({ ...fields, updated_at: nowIso() })
    .eq("id", id)
    .eq("organization_id", ws.orgId)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Price book didn't save");
  const row = itemFromRow(data as ItemRow);
  if (!row) throw new Error("Price book didn't save");
  lastSyncError = null;
  return row;
}

async function loadRemoteItems(orgId: string): Promise<PriceBookItem[]> {
  const sb = workspaceClient();
  const { data, error } = await sb
    .from(readTable("price_book_items", getWorkspaceState().membershipRole))
    .select("*")
    .eq("organization_id", orgId);
  if (error) throw error;
  return (data ?? [])
    .map((row) => itemFromRow(row as ItemRow))
    .filter((row): row is PriceBookItem => Boolean(row));
}

/** Force a re-fetch from Postgres (e.g. after server-side AI accept). */
export function invalidatePriceBookHydration(): void {
  hydratedFromRemote = false;
  hydratePromise = null;
}

export async function ensurePriceBookHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote && hydratedOrgId === ws.orgId) return;
  if (hydratePromise) return hydratePromise;

  const orgId = ws.orgId;
  const orgSlug = ws.orgSlug;
  if (hydratedOrgId !== orgId) {
    hydratedFromRemote = false;
    hydratedOrgId = orgId;
  }

  hydratePromise = (async () => {
    try {
      const remote = await loadRemote(orgId);
      if (remote) {
        writeLocal(remote);
        hydratedFromRemote = true;
        hydratedOrgId = orgId;
        lastSyncError = null;
        return;
      }
      // Starter catalog with org-scoped ids (not Greg world customers/jobs).
      const seeded = await seedRemote(orgId, orgSlug);
      writeLocal(seeded);
      hydratedFromRemote = true;
      hydratedOrgId = orgId;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Price book could not sync from Postgres";
      hydratedFromRemote = false;
      emitPriceBook();
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}

/**
 * Read the saved price book again. A failed reload keeps the copy already
 * on screen. A reload that started before a save does not put the old value back.
 */
export async function reloadPriceBook(): Promise<boolean> {
  if (typeof window === "undefined") return true;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return true;
  if (!hydratedFromRemote || hydratedOrgId !== ws.orgId) {
    await ensurePriceBookHydrated();
    return isPriceBookHydratedForOrg(ws.orgId);
  }
  const started = bookSaveSeq;
  try {
    const remote = await loadRemoteItems(ws.orgId);
    const local = readLocal();
    const kept = new Map(remote.map((row) => [row.id, row]));
    for (const row of local.items) {
      if ((savedAtSeq.get(row.id) ?? 0) > started) kept.set(row.id, row);
    }
    writeLocal({
      items: Array.from(kept.values()),
      updatedAt: nowIso(),
    });
    lastSyncError = null;
    return true;
  } catch (err) {
    lastSyncError =
      err instanceof Error
        ? err.message
        : "Price book could not sync from Postgres";
    emitPriceBook();
    return false;
  }
}

/** Reload, or give up after `ms`. False when the saved prices could not be checked. */
export async function reloadPriceBookWithin(ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reloadPriceBook(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
