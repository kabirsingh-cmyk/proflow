/** Parts request → shop fulfill → quote → return visit on the same WO. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  ensureTechStockLocations,
  getInventorySnapshot,
  qtyAt,
  saveStockMovements,
  truckForMember,
  warehouseLocation,
  type InventoryItem,
  type InventoryMovement,
  type InventoryState,
} from "@/lib/inventory";
import {
  emptyQuote,
  upsertQuote,
  type Quote,
  type QuoteService,
  createQuoteId,
  createServiceId,
  getQuotesSnapshot,
  appendActivity,
  isChangeOrder,
} from "@/lib/quotes";
import {
  emptyJob,
  ensureJobVisits,
  getJob,
  getScheduleSnapshot,
  hasWaitingReturnVisit,
  scheduleReturnVisitOnJob,
  WAITING_RETURN_VISIT_REASON,
  setWorkOrderPhase,
  upsertJob,
  type Job,
  type WorkOrderPhase,
} from "@/lib/schedule";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceWritesSettled,
} from "@/lib/workspace/store";
import { createEntityId, isDemoSeedOrgSlug } from "@/lib/ids";
import { bookItemForPart, partPriceCents } from "@/lib/item-pricing";
import { isFieldTech, type MembershipRole } from "@/lib/permissions";
import { getPriceBookSnapshot } from "@/lib/price-book";

/** Price book price of a part. 0 means no price yet: the office sets it. */
function sellPriceCents(partId: string): number {
  return partPriceCents(getPriceBookSnapshot().items, partId) ?? 0;
}

export type PartsRequestStatus =
  | "draft"
  | "submitted"
  | "in_shop"
  | "ready"
  | "fulfilled_on_return"
  | "cancelled";

export type PartsLineStatus =
  | "needed"
  | "pulled"
  | "ordered"
  | "received"
  | "staged"
  | "consumed"
  | "cancelled";

export type PartsFulfillMode = "none" | "pull" | "order";

export type PartsRequestLine = {
  id: string;
  requestId: string;
  itemId: string | null;
  freeTextName: string;
  skuSnapshot: string;
  qty: number;
  status: PartsLineStatus;
  fulfillMode: PartsFulfillMode;
  partnerName: string;
  partnerOrderNote: string;
  stagedLocationId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type PartsRequest = {
  id: string;
  jobId: string;
  status: PartsRequestStatus;
  problemNotes: string;
  quoteId: string | null;
  requestedByName: string;
  requestedByRole: "tech" | "office";
  submittedAt: string | null;
  readyAt: string | null;
  fulfilledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PartsRequestsState = {
  requests: PartsRequest[];
  lines: PartsRequestLine[];
  updatedAt: string | null;
};

export const PARTS_REQUESTS_STORAGE_KEY = "proflow.parts-requests.v1";
export const PARTS_REQUESTS_CHANGE_EVENT = "proflow-parts-requests-change";

export const PARTS_REQUEST_STATUS_LABELS: Record<PartsRequestStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  in_shop: "In shop",
  ready: "Parts ready",
  fulfilled_on_return: "Fulfilled on return",
  cancelled: "Cancelled",
};

export const PARTS_LINE_STATUS_LABELS: Record<PartsLineStatus, string> = {
  needed: "Needed",
  pulled: "Pulled",
  ordered: "Ordered",
  received: "Received",
  staged: "Staged",
  consumed: "Consumed",
  cancelled: "Cancelled",
};

const MAX_VISITS = 5;

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createPartsRequestId(): string {
  return id("preq");
}

export function createPartsLineId(): string {
  return id("preql");
}

function nowIso(): string {
  return new Date().toISOString();
}

function cloneDefault(): PartsRequestsState {
  return {
    requests: [
      {
        id: "preq-chen-capacitor",
        jobId: "job-parts-demo-capacitor",
        status: "submitted",
        problemNotes:
          "Unit short-cycles; dual run cap swollen. Need 45/5 µF replacement + contactor if scorched.",
        quoteId: "quo-parts-demo-capacitor",
        requestedByName: "Priya Nair",
        requestedByRole: "tech",
        submittedAt: "2026-12-05T17:20:00.000Z",
        readyAt: null,
        fulfilledAt: null,
        createdAt: "2026-12-05T17:15:00.000Z",
        updatedAt: "2026-12-05T17:20:00.000Z",
      },
    ],
    lines: [
      {
        id: "preql-cap",
        requestId: "preq-chen-capacitor",
        itemId: "item-capacitor",
        freeTextName: "",
        skuSnapshot: "HVAC-CAP-45",
        qty: 1,
        status: "needed",
        fulfillMode: "none",
        partnerName: "",
        partnerOrderNote: "",
        stagedLocationId: null,
        sortOrder: 0,
        createdAt: "2026-12-05T17:15:00.000Z",
        updatedAt: "2026-12-05T17:15:00.000Z",
      },
      {
        id: "preql-cont",
        requestId: "preq-chen-capacitor",
        itemId: "item-contactor",
        freeTextName: "",
        skuSnapshot: "HVAC-CNT-40",
        qty: 1,
        status: "needed",
        fulfillMode: "none",
        partnerName: "",
        partnerOrderNote: "",
        stagedLocationId: null,
        sortOrder: 1,
        createdAt: "2026-12-05T17:15:00.000Z",
        updatedAt: "2026-12-05T17:15:00.000Z",
      },
      {
        id: "preql-free",
        requestId: "preq-chen-capacitor",
        itemId: null,
        freeTextName: "OEM board jumper harness (unmatched)",
        skuSnapshot: "",
        qty: 1,
        status: "needed",
        fulfillMode: "none",
        partnerName: "",
        partnerOrderNote: "",
        stagedLocationId: null,
        sortOrder: 2,
        createdAt: "2026-12-05T17:15:00.000Z",
        updatedAt: "2026-12-05T17:15:00.000Z",
      },
    ],
    updatedAt: "2026-12-05T17:20:00.000Z",
  };
}

const DEFAULT_PARTS_REQUESTS = cloneDefault();
const SERVER_SNAPSHOT: PartsRequestsState = emptyPartsRequests();

let memoryState: PartsRequestsState = {
  requests: DEFAULT_PARTS_REQUESTS.requests.map((r) => ({ ...r })),
  lines: DEFAULT_PARTS_REQUESTS.lines.map((l) => ({ ...l })),
  updatedAt: DEFAULT_PARTS_REQUESTS.updatedAt,
};
let cachedRaw: string | null = null;
let cachedStorageKey: string | null = null;
let hydratedOrgId: string | null = null;

function emptyPartsRequests(): PartsRequestsState {
  return { requests: [], lines: [], updatedAt: null };
}

function preferDemoFallback(): boolean {
  const ws = getWorkspaceState();
  if (!ws.orgId) return true;
  return isDemoSeedOrgSlug(ws.orgSlug);
}

function partsStorageKey(orgId: string | null | undefined): string {
  return orgId
    ? `${PARTS_REQUESTS_STORAGE_KEY}:${orgId}`
    : PARTS_REQUESTS_STORAGE_KEY;
}

function parseState(raw: string | null): PartsRequestsState {
  const fallback = preferDemoFallback() ? cloneDefault() : emptyPartsRequests();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<PartsRequestsState>;
    if (!Array.isArray(parsed.requests) || !Array.isArray(parsed.lines)) {
      return fallback;
    }
    return {
      requests: parsed.requests as PartsRequest[],
      lines: parsed.lines as PartsRequestLine[],
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return fallback;
  }
}

function readLocal(): PartsRequestsState {
  if (typeof window === "undefined") return memoryState;
  const ws = getWorkspaceState();
  const key = partsStorageKey(ws.orgId);
  const raw = window.localStorage.getItem(key);
  if (raw === cachedRaw && key === cachedStorageKey) return memoryState;
  if (!raw) {
    const seed = preferDemoFallback() ? cloneDefault() : emptyPartsRequests();
    const encoded = JSON.stringify(seed);
    cachedRaw = encoded;
    cachedStorageKey = key;
    memoryState = seed;
    window.localStorage.setItem(key, encoded);
    return memoryState;
  }
  cachedRaw = raw;
  cachedStorageKey = key;
  memoryState = parseState(raw);
  return memoryState;
}

function writeLocal(state: PartsRequestsState): PartsRequestsState {
  memoryState = { ...state, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const ws = getWorkspaceState();
    const key = partsStorageKey(ws.orgId);
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    cachedStorageKey = key;
    window.localStorage.setItem(key, raw);
    window.dispatchEvent(new Event(PARTS_REQUESTS_CHANGE_EVENT));
  }
  return memoryState;
}

export function getPartsRequestsSnapshot(): PartsRequestsState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

export function getServerPartsRequestsSnapshot(): PartsRequestsState {
  return SERVER_SNAPSHOT;
}

export function subscribePartsRequests(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(PARTS_REQUESTS_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  const unsubWs = subscribeWorkspace(() => {
    void ensurePartsRequestsHydrated();
    ensurePartsDemoSeeds();
    onStoreChange();
  });
  return () => {
    window.removeEventListener(PARTS_REQUESTS_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
    unsubWs();
  };
}

export function linesForRequest(
  state: PartsRequestsState,
  requestId: string,
): PartsRequestLine[] {
  return state.lines
    .filter((line) => line.requestId === requestId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function requestForJob(
  state: PartsRequestsState,
  jobId: string,
): PartsRequest | undefined {
  return state.requests.find(
    (r) => r.jobId === jobId && r.status !== "cancelled",
  );
}

export function lineDisplayName(
  line: PartsRequestLine,
  items?: InventoryItem[],
): string {
  if (line.itemId && items) {
    const item = items.find((i) => i.id === line.itemId);
    if (item) return `${item.sku} · ${item.name}`;
  }
  if (line.skuSnapshot && line.freeTextName) {
    return `${line.skuSnapshot} · ${line.freeTextName}`;
  }
  if (line.freeTextName) return line.freeTextName;
  if (line.skuSnapshot) return line.skuSnapshot;
  return "Part line";
}

/**
 * Warehouse-only cover (shop pull UI). Pulled/received/staged count as covered.
 * Free-text unmatched lines do not block while needed; ordered blocks until received.
 */
export function warehouseCanCoverLine(
  inv: InventoryState,
  line: PartsRequestLine,
): boolean {
  if (line.status === "cancelled" || line.status === "consumed") return true;
  if (
    line.status === "pulled" ||
    line.status === "received" ||
    line.status === "staged"
  ) {
    return true;
  }
  if (line.status === "ordered") return false;
  if (!line.itemId) return true;
  const wh = warehouseLocation(inv);
  if (!wh) return false;
  return qtyAt(inv, wh.id, line.itemId) >= line.qty;
}

/** Tech-truck cover for a catalog line (assigned truck when known, else any truck). */
export function truckCanCoverLine(
  inv: InventoryState,
  line: PartsRequestLine,
  techMemberId?: string | null,
): boolean {
  if (line.status === "cancelled" || line.status === "consumed") return true;
  if (
    line.status === "pulled" ||
    line.status === "received" ||
    line.status === "staged"
  ) {
    return true;
  }
  if (line.status === "ordered") return false;
  if (!line.itemId) return true;
  const assigned = truckForMember(inv, techMemberId);
  if (assigned && qtyAt(inv, assigned.id, line.itemId) >= line.qty) {
    return true;
  }
  return inv.locations.some(
    (loc) =>
      loc.locationType === "truck" &&
      loc.active &&
      qtyAt(inv, loc.id, line.itemId!) >= line.qty,
  );
}

/**
 * Parts-ready cover = warehouse **or** tech truck (locked product rule).
 * Shop may still pull from WH; truck stock alone can flip the WO ready flag.
 */
export function partsCanCoverLine(
  inv: InventoryState,
  line: PartsRequestLine,
  techMemberId?: string | null,
): boolean {
  return (
    warehouseCanCoverLine(inv, line) ||
    truckCanCoverLine(inv, line, techMemberId)
  );
}

export function requestPartsReady(
  inv: InventoryState,
  lines: PartsRequestLine[],
  techMemberId?: string | null,
): boolean {
  const active = lines.filter((l) => l.status !== "cancelled");
  if (!active.length) return false;
  return active.every((line) => partsCanCoverLine(inv, line, techMemberId));
}

export type MutationResult =
  | { ok: true; state: PartsRequestsState; request: PartsRequest }
  | { ok: false; reason: string };

export type DraftLineInput = {
  itemId?: string | null;
  freeTextName?: string;
  qty: number;
};

export function createPartsRequest(opts: {
  jobId: string;
  problemNotes: string;
  lines: DraftLineInput[];
  requestedByName?: string;
  requestedByRole?: "tech" | "office";
  submit?: boolean;
}): MutationResult {
  const job = getJob(opts.jobId);
  if (!job) return { ok: false, reason: "Job not found" };
  if (job.kind !== "job") {
    return { ok: false, reason: "Parts requests only on service jobs" };
  }
  if (!opts.lines.length) {
    return { ok: false, reason: "Add at least one part line" };
  }

  const state = readLocal();
  const existing = requestForJob(state, opts.jobId);
  if (existing && existing.status !== "draft") {
    return { ok: false, reason: "This WO already has an open parts request" };
  }

  const inv = getInventorySnapshot();
  const now = nowIso();
  const requestId = existing?.id ?? createPartsRequestId();
  const submit = opts.submit !== false;

  const lines: PartsRequestLine[] = opts.lines.map((input, index) => {
    const item = input.itemId
      ? inv.items.find((i) => i.id === input.itemId)
      : undefined;
    const freeText = (input.freeTextName || "").trim();
    return {
      id: createPartsLineId(),
      requestId,
      itemId: item?.id ?? null,
      freeTextName: item ? "" : freeText,
      skuSnapshot: item?.sku ?? "",
      qty: Math.max(1, input.qty || 1),
      status: "needed" as const,
      fulfillMode: "none" as const,
      partnerName: "",
      partnerOrderNote: "",
      stagedLocationId: null,
      sortOrder: index,
      createdAt: now,
      updatedAt: now,
    };
  });

  if (lines.some((l) => !l.itemId && !l.freeTextName)) {
    return { ok: false, reason: "Each line needs a catalog part or free text" };
  }

  const request: PartsRequest = {
    id: requestId,
    jobId: opts.jobId,
    status: submit ? "submitted" : "draft",
    problemNotes: opts.problemNotes.trim(),
    quoteId: existing?.quoteId ?? null,
    requestedByName: opts.requestedByName || "Tech",
    requestedByRole: opts.requestedByRole || "tech",
    submittedAt: submit ? now : null,
    readyAt: null,
    fulfilledAt: null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const next: PartsRequestsState = {
    requests: existing
      ? state.requests.map((r) => (r.id === requestId ? request : r))
      : [request, ...state.requests],
    lines: [
      ...state.lines.filter((l) => l.requestId !== requestId),
      ...lines,
    ],
    updatedAt: now,
  };
  writeLocal(next);
  queuePersistRemote(next, { requests: [request], lines });

  // Techs have no prices, so the office drafts the quote for their requests.
  if (submit && !isFieldTech(getWorkspaceState().membershipRole)) {
    const quoted = draftQuoteForRequest(request.id);
    if (quoted.ok) return quoted;
  }

  const withVisits = ensureJobVisits(job);
  upsertJob({
    ...withVisits,
    partsRequestId: request.id,
    diagnoseNotes: request.problemNotes || withVisits.diagnoseNotes,
    updatedAt: nowIso(),
  });

  return { ok: true, state: next, request };
}

/** Draft the quote for a submitted request at price book prices. Office only. */
export function draftQuoteForRequest(requestId: string): MutationResult {
  const state = readLocal();
  const request = state.requests.find((r) => r.id === requestId);
  if (!request) return { ok: false, reason: "Request not found" };
  const job = getJob(request.jobId);
  if (!job) return { ok: false, reason: "Job not found" };
  const quoted = ensureQuoteForRequest(
    request,
    linesForRequest(state, request.id),
    job,
  );
  if (!quoted.ok) return quoted;

  const withQuote: PartsRequest = {
    ...request,
    quoteId: quoted.quote.id,
    updatedAt: nowIso(),
  };
  const next: PartsRequestsState = {
    ...state,
    requests: state.requests.map((r) => (r.id === withQuote.id ? withQuote : r)),
  };
  writeLocal(next);
  queuePersistRemote(next, { requests: [withQuote] });

  const withVisits = ensureJobVisits(job);
  upsertJob({
    ...withVisits,
    partsRequestId: withQuote.id,
    partsQuoteId: quoted.quote.id,
    diagnoseNotes: withQuote.problemNotes || withVisits.diagnoseNotes,
    updatedAt: nowIso(),
  });
  return { ok: true, state: next, request: withQuote };
}

/**
 * Append catalog lines to a draft / open parts request, or create a draft
 * when the WO has none. Never duplicates an existing non-cancelled itemId.
 * Does not auto-submit — office still reviews the request.
 */
export function appendPartsRequestLines(opts: {
  jobId: string;
  lines: DraftLineInput[];
  problemNotes?: string;
  requestedByName?: string;
  requestedByRole?: "tech" | "office";
}): MutationResult {
  const job = getJob(opts.jobId);
  if (!job) return { ok: false, reason: "Job not found" };
  if (job.kind !== "job") {
    return { ok: false, reason: "Parts requests only on service jobs" };
  }
  const inputs = opts.lines.filter((l) => l.itemId || (l.freeTextName || "").trim());
  if (!inputs.length) return { ok: false, reason: "Add at least one part line" };

  const state = readLocal();
  const existing = requestForJob(state, opts.jobId);
  if (!existing) {
    return createPartsRequest({
      jobId: opts.jobId,
      problemNotes:
        (opts.problemNotes || "").trim() ||
        "Backoffice Agent part picks — review before submit",
      lines: inputs,
      requestedByName: opts.requestedByName || "Office (Backoffice Agent)",
      requestedByRole: opts.requestedByRole || "office",
      submit: false,
    });
  }
  if (
    existing.status === "ready" ||
    existing.status === "fulfilled_on_return" ||
    existing.status === "cancelled"
  ) {
    return {
      ok: false,
      reason: `Parts request is ${existing.status} — cannot append lines`,
    };
  }

  const inv = getInventorySnapshot();
  const now = nowIso();
  const current = linesForRequest(state, existing.id);
  const have = new Set(
    current.filter((l) => l.status !== "cancelled" && l.itemId).map((l) => l.itemId!),
  );
  const maxSort = current.reduce((m, l) => Math.max(m, l.sortOrder), -1);
  const added: PartsRequestLine[] = [];
  let sort = maxSort + 1;
  for (const input of inputs) {
    if (input.itemId && have.has(input.itemId)) continue;
    const item = input.itemId
      ? inv.items.find((i) => i.id === input.itemId)
      : undefined;
    const freeText = (input.freeTextName || "").trim();
    if (!item && !freeText) continue;
    if (item) have.add(item.id);
    added.push({
      id: createPartsLineId(),
      requestId: existing.id,
      itemId: item?.id ?? null,
      freeTextName: item ? "" : freeText,
      skuSnapshot: item?.sku ?? "",
      qty: Math.max(1, input.qty || 1),
      status: "needed",
      fulfillMode: "none",
      partnerName: "",
      partnerOrderNote: "",
      stagedLocationId: null,
      sortOrder: sort++,
      createdAt: now,
      updatedAt: now,
    });
  }
  if (!added.length) {
    return { ok: false, reason: "Suggested parts are already on the request" };
  }

  const notes = (opts.problemNotes || "").trim();
  const nextRequest: PartsRequest = {
    ...existing,
    problemNotes: notes && !existing.problemNotes ? notes : existing.problemNotes,
    updatedAt: now,
  };
  const next: PartsRequestsState = {
    ...state,
    requests: state.requests.map((r) =>
      r.id === nextRequest.id ? nextRequest : r,
    ),
    lines: [...state.lines, ...added],
    updatedAt: now,
  };
  writeLocal(next);
  queuePersistRemote(next, { requests: [nextRequest], lines: added });
  return { ok: true, state: next, request: nextRequest };
}

/**
 * Bind a free-text / unmatched line to a catalog item (after catalogize Confirm).
 * Clears freeTextName once linked; snapshots the SKU.
 */
export function linkPartsRequestLineToItem(opts: {
  requestId: string;
  lineId: string;
  itemId: string;
}): MutationResult {
  const state = readLocal();
  const request = state.requests.find((r) => r.id === opts.requestId);
  if (!request) return { ok: false, reason: "Request not found" };
  if (
    request.status === "cancelled" ||
    request.status === "fulfilled_on_return"
  ) {
    return { ok: false, reason: `Request is ${request.status}` };
  }
  const line = state.lines.find((l) => l.id === opts.lineId);
  if (!line || line.requestId !== opts.requestId) {
    return { ok: false, reason: "Line not found" };
  }
  if (line.status === "cancelled" || line.status === "consumed") {
    return { ok: false, reason: `Line is ${line.status}` };
  }
  const inv = getInventorySnapshot();
  const item = inv.items.find((i) => i.id === opts.itemId && i.active);
  if (!item) return { ok: false, reason: "Inventory item not found" };

  const now = nowIso();
  const updatedLine: PartsRequestLine = {
    ...line,
    itemId: item.id,
    freeTextName: "",
    skuSnapshot: item.sku,
    updatedAt: now,
  };
  const nextRequest: PartsRequest = {
    ...request,
    updatedAt: now,
  };
  const next: PartsRequestsState = {
    ...state,
    requests: state.requests.map((r) =>
      r.id === nextRequest.id ? nextRequest : r,
    ),
    lines: state.lines.map((l) => (l.id === updatedLine.id ? updatedLine : l)),
    updatedAt: now,
  };
  writeLocal(next);
  queuePersistRemote(next, { requests: [nextRequest], lines: [updatedLine] });
  return { ok: true, state: next, request: nextRequest };
}

export function ensureQuoteForRequest(
  request: PartsRequest,
  lines: PartsRequestLine[],
  job: Job,
): { ok: true; quote: Quote } | { ok: false; reason: string } {
  if (!job.customerId) {
    return { ok: false, reason: "Job needs a customer before quoting parts" };
  }

  const existingId = request.quoteId;
  if (existingId) {
    const found = getQuotesSnapshot().quotes.find((q) => q.id === existingId);
    if (found) return { ok: true, quote: found };
  }

  const inv = getInventorySnapshot();
  const services: QuoteService[] = lines
    .filter((l) => l.status !== "cancelled")
    .map((line) => {
      const item = line.itemId
        ? inv.items.find((i) => i.id === line.itemId)
        : undefined;
      const name = item
        ? `Parts — ${item.name}`
        : `Parts — ${line.freeTextName || "Unmatched part"}`;
      const unit = item ? sellPriceCents(item.id) : 0;
      return {
        id: createServiceId(),
        name,
        description: item
          ? `SKU ${item.sku} · from parts request`
          : "Free-text / unmatched — confirm price",
        quantity: line.qty,
        unitCents: unit,
        scheduleNote: "Return visit after approval",
        priceBookItemId: item
          ? (bookItemForPart(getPriceBookSnapshot().items, item.id)?.id ?? null)
          : null,
        itemType: "material" as const,
        optional: false,
      };
    });

  if (!services.length) {
    return { ok: false, reason: "No lines to quote" };
  }

  const sourceQuote = getQuotesSnapshot().quotes.find(
    (quote) =>
      quote.convertedJobId === job.id &&
      quote.id !== job.partsQuoteId &&
      !isChangeOrder(quote),
  );
  const quote = emptyQuote({
    id: existingId || createQuoteId(),
    customerId: job.customerId,
    siteId: job.siteId || "",
    status: "draft",
    title: `Parts for ${job.title || "job"}`,
    services,
    privateNotes: `Auto-created from parts request ${request.id} on WO ${job.id}`,
    customerMessage:
      "Parts proposal for the follow-up repair visit. Approve to unlock scheduling.",
    convertedJobId: job.id,
    ...(sourceQuote && Number.isFinite(sourceQuote.taxRateBps)
      ? { taxRateBps: sourceQuote.taxRateBps }
      : {}),
  });

  upsertQuote(
    appendActivity(quote, "Drafted from parts request at price book prices"),
  );
  return { ok: true, quote };
}

export async function pullLineFromWarehouse(opts: {
  requestId: string;
  lineId: string;
  actorName?: string;
}): Promise<MutationResult> {
  const state = readLocal();
  const request = state.requests.find((r) => r.id === opts.requestId);
  if (!request) return { ok: false, reason: "Request not found" };
  const line = state.lines.find((l) => l.id === opts.lineId);
  if (!line || line.requestId !== opts.requestId) {
    return { ok: false, reason: "Line not found" };
  }
  if (!line.itemId) {
    return {
      ok: false,
      reason: "Unmatched free-text lines must be ordered from a partner",
    };
  }
  if (line.status === "pulled" && line.stagedLocationId) {
    return { ok: true, state, request };
  }

  await ensureTechStockLocations();
  const techId = getJob(request.jobId)?.assigneeId;
  if (!techId) return { ok: false, reason: "Assign a tech first." };
  const inv = getInventorySnapshot();
  const tech = truckForMember(inv, techId);
  if (!tech) return { ok: false, reason: "Assign a tech first." };
  const wh = warehouseLocation(inv);
  if (!wh) return { ok: false, reason: "No warehouse location" };
  const available = qtyAt(inv, wh.id, line.itemId);
  if (available < line.qty) {
    return {
      ok: false,
      reason: `Warehouse has ${available} ea — need ${line.qty}. Receive stock or mark order-from-partner.`,
    };
  }

  const movement: InventoryMovement = {
    id: `pull-${line.id}`,
    movementType: "transfer",
    itemId: line.itemId,
    fromLocationId: wh.id,
    toLocationId: tech.id,
    qty: line.qty,
    jobId: request.jobId,
    transferId: null,
    countId: null,
    purchaseOrderId: null,
    actorName: opts.actorName || "Shop",
    note: "Pulled for job",
    shortageReason: "",
    createdAt: nowIso(),
  };
  const moved = await saveStockMovements([movement]);
  if (!moved.ok) return { ok: false, reason: moved.reason };

  const now = nowIso();
  const updatedLine: PartsRequestLine = {
    ...line,
    status: "pulled",
    fulfillMode: "pull",
    stagedLocationId: tech.id,
    updatedAt: now,
  };
  let nextRequest: PartsRequest = {
    ...request,
    status: request.status === "submitted" ? "in_shop" : request.status,
    updatedAt: now,
  };

  let next: PartsRequestsState = {
    ...state,
    requests: state.requests.map((r) =>
      r.id === nextRequest.id ? nextRequest : r,
    ),
    lines: state.lines.map((l) => (l.id === updatedLine.id ? updatedLine : l)),
  };

  const allLines = linesForRequest(next, nextRequest.id);
  if (requestPartsReady(inv, allLines, techId)) {
    nextRequest = {
      ...nextRequest,
      status: "ready",
      readyAt: now,
      updatedAt: now,
    };
    next = {
      ...next,
      requests: next.requests.map((r) =>
        r.id === nextRequest.id ? nextRequest : r,
      ),
    };
    setWorkOrderPhase(nextRequest.jobId, "parts_ready");
  } else if (nextRequest.status === "submitted") {
    setWorkOrderPhase(nextRequest.jobId, "parts_running");
  }

  writeLocal(next);
  queuePersistRemote(next, {
    requests: [nextRequest],
    lines: [updatedLine],
  });
  return { ok: true, state: next, request: nextRequest };
}

export function markLineOrderFromPartner(opts: {
  requestId: string;
  lineId: string;
  partnerName: string;
  note?: string;
}): MutationResult {
  const state = readLocal();
  const request = state.requests.find((r) => r.id === opts.requestId);
  if (!request) return { ok: false, reason: "Request not found" };
  const line = state.lines.find((l) => l.id === opts.lineId);
  if (!line || line.requestId !== opts.requestId) {
    return { ok: false, reason: "Line not found" };
  }
  const partner = opts.partnerName.trim();
  if (!partner) return { ok: false, reason: "Partner name required" };

  const now = nowIso();
  const updatedLine: PartsRequestLine = {
    ...line,
    status: "ordered",
    fulfillMode: "order",
    partnerName: partner,
    partnerOrderNote: (opts.note || "").trim(),
    updatedAt: now,
  };
  const nextRequest: PartsRequest = {
    ...request,
    status: request.status === "ready" ? "in_shop" : "in_shop",
    readyAt: null,
    updatedAt: now,
  };

  const next: PartsRequestsState = {
    ...state,
    requests: state.requests.map((r) =>
      r.id === nextRequest.id ? nextRequest : r,
    ),
    lines: state.lines.map((l) => (l.id === updatedLine.id ? updatedLine : l)),
  };
  writeLocal(next);
  queuePersistRemote(next, {
    requests: [nextRequest],
    lines: [updatedLine],
  });
  setWorkOrderPhase(nextRequest.jobId, "parts_running");
  return { ok: true, state: next, request: nextRequest };
}

/** Manual stub: partner order arrived → treat as warehouse-received. */
export async function markLineReceived(opts: {
  requestId: string;
  lineId: string;
}): Promise<MutationResult> {
  const state = readLocal();
  const request = state.requests.find((r) => r.id === opts.requestId);
  if (!request) return { ok: false, reason: "Request not found" };
  const line = state.lines.find((l) => l.id === opts.lineId);
  if (!line || line.requestId !== opts.requestId) {
    return { ok: false, reason: "Line not found" };
  }
  if (line.status === "received" && line.stagedLocationId) {
    return { ok: true, state, request };
  }

  let stagedLocationId = line.stagedLocationId;
  if (line.itemId) {
    await ensureTechStockLocations();
    const techId = getJob(request.jobId)?.assigneeId;
    if (!techId) return { ok: false, reason: "Assign a tech first." };
    const inv = getInventorySnapshot();
    const tech = truckForMember(inv, techId);
    if (!tech) return { ok: false, reason: "Assign a tech first." };
    const movement: InventoryMovement = {
      id: `recv-${line.id}`,
      movementType: "receive",
      itemId: line.itemId,
      fromLocationId: null,
      toLocationId: tech.id,
      qty: line.qty,
      jobId: request.jobId,
      transferId: null,
      countId: null,
      purchaseOrderId: null,
      actorName: "Shop",
      note: "Received for job",
      shortageReason: "",
      createdAt: nowIso(),
    };
    const moved = await saveStockMovements([movement]);
    if (!moved.ok) return { ok: false, reason: moved.reason };
    stagedLocationId = tech.id;
  }

  const inv = getInventorySnapshot();
  const now = nowIso();
  const updatedLine: PartsRequestLine = {
    ...line,
    status: "received",
    stagedLocationId,
    updatedAt: now,
  };

  let nextRequest: PartsRequest = {
    ...request,
    status: "in_shop",
    updatedAt: now,
  };
  let next: PartsRequestsState = {
    ...state,
    requests: state.requests.map((r) =>
      r.id === nextRequest.id ? nextRequest : r,
    ),
    lines: state.lines.map((l) => (l.id === updatedLine.id ? updatedLine : l)),
  };

  const allLines = linesForRequest(next, nextRequest.id);
  const techId = getJob(nextRequest.jobId)?.assigneeId;
  if (requestPartsReady(inv, allLines, techId)) {
    nextRequest = {
      ...nextRequest,
      status: "ready",
      readyAt: now,
      updatedAt: now,
    };
    next = {
      ...next,
      requests: next.requests.map((r) =>
        r.id === nextRequest.id ? nextRequest : r,
      ),
    };
    setWorkOrderPhase(nextRequest.jobId, "parts_ready");
  }

  writeLocal(next);
  queuePersistRemote(next, {
    requests: [nextRequest],
    lines: [updatedLine],
  });
  return { ok: true, state: next, request: nextRequest };
}

export function recomputePartsReady(requestId: string): MutationResult {
  const state = readLocal();
  const request = state.requests.find((r) => r.id === requestId);
  if (!request) return { ok: false, reason: "Request not found" };
  const inv = getInventorySnapshot();
  const allLines = linesForRequest(state, requestId);
  const techId = getJob(request.jobId)?.assigneeId;
  const ready = requestPartsReady(inv, allLines, techId);
  const now = nowIso();

  if (ready && request.status !== "ready" && request.status !== "fulfilled_on_return") {
    const nextRequest: PartsRequest = {
      ...request,
      status: "ready",
      readyAt: now,
      updatedAt: now,
    };
    const next = {
      ...state,
      requests: state.requests.map((r) =>
        r.id === nextRequest.id ? nextRequest : r,
      ),
    };
    writeLocal(next);
    queuePersistRemote(next, { requests: [nextRequest] });
    setWorkOrderPhase(nextRequest.jobId, "parts_ready");
    return { ok: true, state: next, request: nextRequest };
  }

  if (!ready && request.status === "ready") {
    const nextRequest: PartsRequest = {
      ...request,
      status: "in_shop",
      readyAt: null,
      updatedAt: now,
    };
    const next = {
      ...state,
      requests: state.requests.map((r) =>
        r.id === nextRequest.id ? nextRequest : r,
      ),
    };
    writeLocal(next);
    queuePersistRemote(next, { requests: [nextRequest] });
    setWorkOrderPhase(nextRequest.jobId, "parts_running");
    return { ok: true, state: next, request: nextRequest };
  }

  return { ok: true, state, request };
}

export type ReturnVisitGateChecks = {
  hasRequest: boolean;
  visit1PartsNeeded: boolean;
  partsReady: boolean;
  quoteApproved: boolean;
  slotsAvailable: boolean;
};

export type ReturnVisitGate = {
  ok: boolean;
  reason?: string;
  checks: ReturnVisitGateChecks;
  quoteId: string | null;
  quoteStatus: string | null;
};

export function returnVisitGate(jobId: string): ReturnVisitGate {
  const emptyChecks: ReturnVisitGateChecks = {
    hasRequest: false,
    visit1PartsNeeded: false,
    partsReady: false,
    quoteApproved: false,
    slotsAvailable: true,
  };
  const job = getJob(jobId);
  if (!job) {
    return {
      ok: false,
      reason: "Job not found",
      checks: emptyChecks,
      quoteId: null,
      quoteStatus: null,
    };
  }
  const state = readLocal();
  const request = requestForJob(state, jobId);
  const visit1 =
    (job.visits || []).find((v) => v.index === 1) || (job.visits || [])[0];
  const quote = request?.quoteId
    ? getQuotesSnapshot().quotes.find((q) => q.id === request.quoteId)
    : undefined;

  const checks: ReturnVisitGateChecks = {
    hasRequest: Boolean(request),
    visit1PartsNeeded: Boolean(visit1 && visit1.outcome === "parts_needed"),
    partsReady: Boolean(
      request &&
        (request.status === "ready" ||
          request.status === "fulfilled_on_return"),
    ),
    quoteApproved: Boolean(quote && quote.status === "accepted"),
    slotsAvailable: (job.currentVisitIndex || 1) < MAX_VISITS,
  };

  if (!checks.hasRequest) {
    return {
      ok: false,
      reason: "No parts request on this WO",
      checks,
      quoteId: null,
      quoteStatus: null,
    };
  }
  if (!checks.visit1PartsNeeded) {
    return {
      ok: false,
      reason: "Close Visit 1 as parts needed before scheduling return",
      checks,
      quoteId: request?.quoteId ?? null,
      quoteStatus: quote?.status ?? null,
    };
  }
  if (!checks.partsReady) {
    return {
      ok: false,
      reason: "Parts are not ready yet (warehouse or tech stock)",
      checks,
      quoteId: request?.quoteId ?? null,
      quoteStatus: quote?.status ?? null,
    };
  }
  if (!request?.quoteId) {
    return {
      ok: false,
      reason: "Parts quote missing",
      checks,
      quoteId: null,
      quoteStatus: null,
    };
  }
  if (!checks.quoteApproved) {
    return {
      ok: false,
      reason: "Return visit locked until the parts quote is approved",
      checks,
      quoteId: request.quoteId,
      quoteStatus: quote?.status ?? null,
    };
  }
  if (hasWaitingReturnVisit(job)) {
    return {
      ok: false,
      reason: WAITING_RETURN_VISIT_REASON,
      checks,
      quoteId: request.quoteId,
      quoteStatus: quote?.status ?? null,
    };
  }
  if (!checks.slotsAvailable) {
    return {
      ok: false,
      reason: "Max visit slots (5) reached",
      checks,
      quoteId: request.quoteId,
      quoteStatus: quote?.status ?? null,
    };
  }

  return {
    ok: true,
    checks,
    quoteId: request.quoteId,
    quoteStatus: quote?.status ?? null,
  };
}

export function canScheduleReturnVisit(jobId: string): {
  ok: boolean;
  reason?: string;
  checks?: ReturnVisitGateChecks;
} {
  const gate = returnVisitGate(jobId);
  return { ok: gate.ok, reason: gate.reason, checks: gate.checks };
}

export function scheduleReturnVisit(opts: {
  jobId: string;
  date: string;
  startTime: string;
  durationMinutes?: number;
  assigneeId?: string | null;
}): { ok: true; job: Job } | { ok: false; reason: string } {
  const gate = canScheduleReturnVisit(opts.jobId);
  if (!gate.ok) return { ok: false, reason: gate.reason || "Locked" };
  return scheduleReturnVisitOnJob(opts);
}

export function requestLineUseId(lineId: string): string {
  return `use-${lineId}`;
}

/** Lines to fill on Complete for the stock location being used. */
export function completePartsDraft(opts: {
  jobId: string;
  locationId: string;
  visitIndex: number;
  returnScheduled?: boolean;
}): Array<{ itemId: string; qty: number; lineId: string; movementId: string }> {
  if (!opts.locationId) return [];
  const state = readLocal();
  const request = requestForJob(state, opts.jobId);
  if (!request) return [];
  const inv = getInventorySnapshot();
  const usedIds = new Set(
    inv.movements
      .filter((row) => row.jobId === opts.jobId && row.movementType === "consume")
      .map((row) => row.id),
  );
  const returnVisit = opts.visitIndex > 1 || Boolean(opts.returnScheduled);
  const out: Array<{
    itemId: string;
    qty: number;
    lineId: string;
    movementId: string;
  }> = [];
  for (const line of linesForRequest(state, request.id)) {
    if (!line.itemId || line.status === "cancelled" || line.status === "consumed") {
      continue;
    }
    const staged = line.stagedLocationId
      ? inv.locations.find((row) => row.id === line.stagedLocationId)
      : undefined;
    const stagedAtWarehouse = staged?.locationType === "warehouse";
    if (
      line.stagedLocationId &&
      line.stagedLocationId !== opts.locationId &&
      !(returnVisit && stagedAtWarehouse)
    ) {
      continue;
    }
    const movementId = requestLineUseId(line.id);
    if (usedIds.has(movementId)) continue;
    const pulledHere =
      (line.status === "pulled" ||
        line.status === "received" ||
        line.status === "staged") &&
      (!line.stagedLocationId ||
        line.stagedLocationId === opts.locationId ||
        (returnVisit && stagedAtWarehouse));
    const unpulled =
      line.status !== "pulled" &&
      line.status !== "received" &&
      line.status !== "staged";
    if (pulledHere || (returnVisit && unpulled)) {
      out.push({
        itemId: line.itemId,
        qty: line.qty,
        lineId: line.id,
        movementId,
      });
    }
  }
  return out;
}

/** Mark lines used on this visit consumed, and close the request when nothing is left. */
export function markUsedRequestLinesConsumed(jobId: string): void {
  const state = readLocal();
  const request = requestForJob(state, jobId);
  if (!request) return;
  const usedIds = new Set(
    getInventorySnapshot()
      .movements.filter(
        (row) => row.jobId === jobId && row.movementType === "consume",
      )
      .map((row) => row.id),
  );
  const now = nowIso();
  const usedLines = state.lines
    .filter(
      (line) =>
        line.requestId === request.id &&
        line.status !== "cancelled" &&
        usedIds.has(requestLineUseId(line.id)),
    )
    .map((line) =>
      line.status === "consumed"
        ? line
        : { ...line, status: "consumed" as const, updatedAt: now },
    );
  const usedLineIds = new Set(usedLines.map((line) => line.id));
  const nextLines = state.lines.map((line) =>
    usedLineIds.has(line.id)
      ? (usedLines.find((row) => row.id === line.id) ?? line)
      : line,
  );
  const remaining = nextLines.filter((line) => line.requestId === request.id);
  const done =
    remaining.length > 0 &&
    remaining.every(
      (line) => line.status === "consumed" || line.status === "cancelled",
    );
  const nextRequest: PartsRequest = done
    ? {
        ...request,
        status: "fulfilled_on_return",
        fulfilledAt: now,
        updatedAt: now,
      }
    : request;
  const next = {
    ...state,
    requests: state.requests.map((row) =>
      row.id === nextRequest.id ? nextRequest : row,
    ),
    lines: nextLines,
  };
  writeLocal(next);
  const { orgId } = getWorkspaceState();
  if (orgId && isSupabaseConfigured()) {
    if (done) trackSync(() => persistFulfilled(nextRequest, orgId));
    else if (usedLines.length) {
      queuePersistRemote(next, { lines: usedLines });
    }
  }
  if (done) {
    void workspaceWritesSettled().then(() => {
      const job = getJob(jobId);
      if (job?.status === "done" && job.workOrderPhase !== "completed") {
        setWorkOrderPhase(jobId, "completed");
      }
    });
  }
}

/** After a visit is finished, close the parts request a return visit served. */
export function closePartsRequestOnReturn(job: Job): void {
  markUsedRequestLinesConsumed(job.id);
  const isReturnRepair =
    (job.currentVisitIndex || 1) > 1 || job.workOrderPhase === "return_scheduled";
  if (!isReturnRepair || !job.partsRequestId) return;
  const { orgId } = getWorkspaceState();
  if (!orgId || !isSupabaseConfigured() || (hydratedFromRemote && hydratedOrgId === orgId)) {
    markRequestFulfilledOnReturn(job.id);
    return;
  }
  // The board may not have loaded parts requests yet.
  void ensurePartsRequestsHydrated().then(() => markRequestFulfilledOnReturn(job.id));
}

export function markRequestFulfilledOnReturn(jobId: string): MutationResult {
  const state = readLocal();
  const request = requestForJob(state, jobId);
  if (!request) return { ok: false, reason: "No parts request" };
  const now = nowIso();
  const nextRequest: PartsRequest = {
    ...request,
    status: "fulfilled_on_return",
    fulfilledAt: now,
    updatedAt: now,
  };
  const nextLines = state.lines.map((line) =>
    line.requestId === request.id && line.status !== "cancelled"
      ? { ...line, status: "consumed" as const, updatedAt: now }
      : line,
  );
  const next = {
    ...state,
    requests: state.requests.map((r) =>
      r.id === nextRequest.id ? nextRequest : r,
    ),
    lines: nextLines,
  };
  writeLocal(next);
  const { orgId } = getWorkspaceState();
  if (orgId && isSupabaseConfigured()) {
    trackSync(() => persistFulfilled(nextRequest, orgId));
  }
  setWorkOrderPhase(jobId, "completed");
  return { ok: true, state: next, request: nextRequest };
}

/** Hook after quote accepted — no-op if not a parts quote. */
export function onPartsQuoteAccepted(quoteId: string): void {
  const state = readLocal();
  const request = state.requests.find((r) => r.quoteId === quoteId);
  if (!request) return;
  // Unlock is evaluated by canScheduleReturnVisit; refresh ready flag.
  recomputePartsReady(request.id);
}

export function openShopQueue(state?: PartsRequestsState): PartsRequest[] {
  const snap = state ?? readLocal();
  return snap.requests
    .filter((r) =>
      ["submitted", "in_shop", "ready"].includes(r.status),
    )
    .sort((a, b) => (b.submittedAt || b.createdAt).localeCompare(a.submittedAt || a.createdAt));
}

export function phaseLabel(phase: WorkOrderPhase): string {
  switch (phase) {
    case "open":
      return "Open";
    case "parts_running":
      return "Parts running";
    case "parts_ready":
      return "Parts ready";
    case "return_scheduled":
      return "Return scheduled";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    default:
      return phase;
  }
}

/* —— Supabase hydrate / persist —— */

type Row = Record<string, unknown>;

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}
function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function requestFromRow(row: Row): PartsRequest {
  const status = str(row.status);
  const role = str(row.requested_by_role);
  return {
    id: str(row.id),
    jobId: str(row.job_id),
    status: (
      [
        "draft",
        "submitted",
        "in_shop",
        "ready",
        "fulfilled_on_return",
        "cancelled",
      ] as PartsRequestStatus[]
    ).includes(status as PartsRequestStatus)
      ? (status as PartsRequestStatus)
      : "draft",
    problemNotes: str(row.problem_notes),
    quoteId: row.quote_id ? str(row.quote_id) : null,
    requestedByName: str(row.requested_by_name),
    requestedByRole: role === "office" ? "office" : "tech",
    submittedAt: row.submitted_at ? str(row.submitted_at) : null,
    readyAt: row.ready_at ? str(row.ready_at) : null,
    fulfilledAt: row.fulfilled_at ? str(row.fulfilled_at) : null,
    createdAt: str(row.created_at, nowIso()),
    updatedAt: str(row.updated_at, nowIso()),
  };
}

function lineFromRow(row: Row): PartsRequestLine {
  const status = str(row.status);
  const mode = str(row.fulfill_mode);
  return {
    id: str(row.id),
    requestId: str(row.request_id),
    itemId: row.item_id ? str(row.item_id) : null,
    freeTextName: str(row.free_text_name),
    skuSnapshot: str(row.sku_snapshot),
    qty: num(row.qty, 1),
    status: (
      [
        "needed",
        "pulled",
        "ordered",
        "received",
        "staged",
        "consumed",
        "cancelled",
      ] as PartsLineStatus[]
    ).includes(status as PartsLineStatus)
      ? (status as PartsLineStatus)
      : "needed",
    fulfillMode: (
      ["none", "pull", "order"] as PartsFulfillMode[]
    ).includes(mode as PartsFulfillMode)
      ? (mode as PartsFulfillMode)
      : "none",
    partnerName: str(row.partner_name),
    partnerOrderNote: str(row.partner_order_note),
    stagedLocationId: row.staged_location_id
      ? str(row.staged_location_id)
      : null,
    sortOrder: num(row.sort_order),
    createdAt: str(row.created_at, nowIso()),
    updatedAt: str(row.updated_at, nowIso()),
  };
}

export function requestToRow(
  r: PartsRequest,
  orgId: string,
  role: MembershipRole | null,
): Row {
  return {
    id: r.id,
    organization_id: orgId,
    job_id: r.jobId,
    status: r.status,
    problem_notes: r.problemNotes,
    // The office drafts the quote, so a tech's old copy must not clear the link.
    ...(isFieldTech(role) ? {} : { quote_id: r.quoteId }),
    requested_by_name: r.requestedByName,
    requested_by_role: r.requestedByRole,
    submitted_at: r.submittedAt,
    ready_at: r.readyAt,
    fulfilled_at: r.fulfilledAt,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
  };
}

function lineToRow(l: PartsRequestLine, orgId: string): Row {
  return {
    id: l.id,
    organization_id: orgId,
    request_id: l.requestId,
    item_id: l.itemId,
    free_text_name: l.freeTextName,
    sku_snapshot: l.skuSnapshot,
    qty: l.qty,
    status: l.status,
    fulfill_mode: l.fulfillMode,
    partner_name: l.partnerName,
    partner_order_note: l.partnerOrderNote,
    staged_location_id: l.stagedLocationId,
    sort_order: l.sortOrder,
    created_at: l.createdAt,
    updated_at: l.updatedAt,
  };
}

async function loadRemote(orgId: string): Promise<PartsRequestsState | null> {
  if (!isSupabaseConfigured()) return null;
  const sb = createClient();
  const [reqRes, lineRes] = await Promise.all([
    sb
      .from("parts_requests")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    sb
      .from("parts_request_lines")
      .select("*")
      .eq("organization_id", orgId),
  ]);
  if (reqRes.error || lineRes.error) {
    throw reqRes.error || lineRes.error;
  }
  if (!(reqRes.data?.length || lineRes.data?.length)) return null;
  return {
    requests: (reqRes.data ?? []).map((r) => requestFromRow(r as Row)),
    lines: (lineRes.data ?? []).map((r) => lineFromRow(r as Row)),
    updatedAt: nowIso(),
  };
}

let lastSyncError: string | null = null;

export function getPartsRequestsSyncError(): string | null {
  return lastSyncError;
}

async function persistRemote(
  state: PartsRequestsState,
  orgId: string,
  role: MembershipRole | null,
  patch?: { requests?: PartsRequest[]; lines?: PartsRequestLine[] },
) {
  const sb = createClient();
  const requests = patch?.requests ?? state.requests;
  const lines = patch?.lines ?? state.lines;
  if (requests.length) {
    const { error } = await sb.from("parts_requests").upsert(
      requests.map((r) => requestToRow(r, orgId, role)),
      { onConflict: "id" },
    );
    if (error) throw error;
  }
  if (lines.length) {
    const { error } = await sb.from("parts_request_lines").upsert(
      lines.map((l) => lineToRow(l, orgId)),
      { onConflict: "id" },
    );
    if (error) throw error;
  }
  lastSyncError = null;
}

/**
 * Saves only that the parts were used. This device may hold an old copy, so
 * the office's item match, supplier and order notes are left alone.
 */
async function persistFulfilled(request: PartsRequest, orgId: string) {
  const sb = createClient();
  const { error } = await sb
    .from("parts_requests")
    .update({
      status: request.status,
      fulfilled_at: request.fulfilledAt,
      updated_at: request.updatedAt,
    })
    .eq("id", request.id)
    .eq("organization_id", orgId);
  if (error) throw error;
  const { error: lineError } = await sb
    .from("parts_request_lines")
    .update({ status: "consumed", updated_at: request.updatedAt })
    .eq("request_id", request.id)
    .eq("organization_id", orgId)
    .neq("status", "cancelled");
  if (lineError) throw lineError;
  lastSyncError = null;
}

function queuePersistRemote(
  state: PartsRequestsState,
  patch?: { requests?: PartsRequest[]; lines?: PartsRequestLine[] },
) {
  const { orgId, membershipRole } = getWorkspaceState();
  if (!orgId || !isSupabaseConfigured()) return;
  trackSync(() => persistRemote(state, orgId, membershipRole, patch));
}

let syncTail: Promise<void> = Promise.resolve();

/** Runs saves one at a time, in the order they were made. */
function trackSync(work: () => Promise<void>) {
  syncTail = syncTail.then(work).catch((err) => {
    lastSyncError =
      err instanceof Error ? err.message : "Parts requests sync failed";
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(PARTS_REQUESTS_CHANGE_EVENT));
    }
  });
}

let hydratedFromRemote = false;
let hydratePromise: Promise<void> | null = null;
const jobPartsReloadSeq = new Map<string, number>();

/** Drop a parts-request read that is still in flight for this job. */
export function abandonJobPartsReload(jobId: string): void {
  jobPartsReloadSeq.set(jobId, (jobPartsReloadSeq.get(jobId) ?? 0) + 1);
}

export function invalidatePartsRequestsHydration() {
  hydratedFromRemote = false;
  hydratedOrgId = null;
}

/** Reload one job's parts request. Offline or a failed read keeps the phone copy. */
export async function reloadJobPartsRequest(jobId: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  const seq = (jobPartsReloadSeq.get(jobId) ?? 0) + 1;
  jobPartsReloadSeq.set(jobId, seq);
  try {
    const sb = createClient();
    const reqRes = await sb
      .from("parts_requests")
      .select("*")
      .eq("organization_id", ws.orgId)
      .eq("job_id", jobId);
    if (jobPartsReloadSeq.get(jobId) !== seq) return;
    if (reqRes.error) return;
    const requests = (reqRes.data ?? []).map((row) => requestFromRow(row as Row));
    const requestIds = requests.map((row) => row.id);
    const lineRes = requestIds.length
      ? await sb
          .from("parts_request_lines")
          .select("*")
          .eq("organization_id", ws.orgId)
          .in("request_id", requestIds)
      : { data: [], error: null };
    if (jobPartsReloadSeq.get(jobId) !== seq) return;
    if (lineRes.error) return;
    const lines = (lineRes.data ?? []).map((row) => lineFromRow(row as Row));
    const state = readLocal();
    const requestIdSet = new Set([
      ...state.requests.filter((row) => row.jobId === jobId).map((row) => row.id),
      ...requestIds,
    ]);
    writeLocal({
      ...state,
      requests: [
        ...requests,
        ...state.requests.filter((row) => row.jobId !== jobId),
      ],
      lines: [
        ...lines,
        ...state.lines.filter((row) => !requestIdSet.has(row.requestId)),
      ],
    });
  } catch {
    // Keep the copy already on the phone.
  }
}

export async function ensurePartsRequestsHydrated(): Promise<void> {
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
      // Empty remote is valid — do not force demo seed for non-demo orgs.
      if (isDemoSeedOrgSlug(orgSlug)) {
        const seed = cloneDefault();
        writeLocal(seed);
        const seeded = syncTail.then(() => persistRemote(seed, orgId, ws.membershipRole));
        syncTail = seeded.catch(() => undefined);
        await seeded;
      } else {
        writeLocal(emptyPartsRequests());
      }
      hydratedFromRemote = true;
      hydratedOrgId = orgId;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Parts requests could not sync from Postgres";
      hydratedFromRemote = false;
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(PARTS_REQUESTS_CHANGE_EVENT));
      }
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}

/** Ensure demo job + quote exist in local schedule/quotes for seeded request. */
export function ensurePartsDemoSeeds(): void {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready) return;
  if (ws.orgId && !isDemoSeedOrgSlug(ws.orgSlug)) return;
  const schedule = getScheduleSnapshot();
  if (!schedule.jobs.some((j) => j.id === "job-parts-demo-capacitor")) {
    const demo = emptyJob({
      id: "job-parts-demo-capacitor",
      title: "AC diagnose — short cycle",
      service: "HVAC Diagnostic",
      customerId: "cus-chen",
      siteId: "site-chen-1",
      address: "412 Valencia St, San Francisco, CA",
      assigneeId: "mem-priya",
      crewId: null,
      date: "2026-12-05",
      startTime: "10:30",
      durationMinutes: 75,
      status: "done",
      priority: "high",
      priceCents: 9500,
      lat: 37.7649,
      lng: -122.4218,
      notes: "Customer reports short-cycling since weekend heat.",
      diagnoseNotes:
        "Unit short-cycles; dual run cap swollen. Need 45/5 µF replacement + contactor if scorched.",
      workOrderPhase: "parts_running",
      currentVisitIndex: 1,
      partsRequestId: "preq-chen-capacitor",
      partsQuoteId: "quo-parts-demo-capacitor",
      completedAt: "2026-12-05T17:25:00.000Z",
      priceBookLines: [
        {
          id: "jpbl-parts-demo-diag",
          priceBookItemId: "pbi-diagnostic",
          name: "Diagnostic visit",
          description:
            "On-site diagnose — flat rate, waived if repair booked same trip.",
          quantity: 1,
          unitCents: 9500,
          itemType: "labor",
        },
      ],
      visits: [
        {
          index: 1,
          kind: "diagnose",
          status: "done",
          date: "2026-12-05",
          startTime: "10:30",
          durationMinutes: 75,
          completedAt: "2026-12-05T17:25:00.000Z",
          outcome: "parts_needed",
          notes: "Diagnose complete — parts running.",
          invoiceId: null,
        },
      ],
      charges: [
        {
          id: "chg-diag-fee",
          label: "Diagnostic visit",
          amountCents: 9500,
          kind: "charge",
          priceBookItemId: null,
        },
      ],
      createdAt: "2026-12-05T16:00:00.000Z",
      updatedAt: "2026-12-05T17:25:00.000Z",
    });
    // Seed bootstrap — do not emit Flow job.created (avoid Strict Mode duplicates).
    upsertJob(ensureJobVisits(demo), { skipFlow: true });
  }

  const quotes = getQuotesSnapshot();
  if (!quotes.quotes.some((q) => q.id === "quo-parts-demo-capacitor")) {
    const quote = emptyQuote({
      id: "quo-parts-demo-capacitor",
      number: 1088,
      customerId: "cus-chen",
      siteId: "site-chen-1",
      status: "sent",
      title: "Parts for AC diagnose — short cycle",
      services: [
        {
          id: "svc-parts-cap",
          name: "Parts — 45/5 µF dual run capacitor",
          description: "SKU HVAC-CAP-45 · from parts request",
          quantity: 1,
          unitCents: 3800,
          scheduleNote: "Return visit after approval",
          priceBookItemId: null,
          itemType: "material" as const,
          optional: false,
        },
        {
          id: "svc-parts-cont",
          name: "Parts — 40A contactor",
          description: "SKU HVAC-CNT-40 · from parts request",
          quantity: 1,
          unitCents: 4500,
          scheduleNote: "Return visit after approval",
          priceBookItemId: null,
          itemType: "material" as const,
          optional: false,
        },
        {
          id: "svc-parts-free",
          name: "Parts — OEM board jumper harness (unmatched)",
          description: "Free-text / unmatched — confirm price",
          quantity: 1,
          unitCents: 0,
          scheduleNote: "Return visit after approval",
          priceBookItemId: null,
          itemType: "material" as const,
          optional: false,
        },
      ],
      privateNotes:
        "Auto-created from parts request preq-chen-capacitor on WO job-parts-demo-capacitor",
      customerMessage:
        "Parts proposal for the follow-up repair visit. Approve to unlock scheduling.",
      convertedJobId: "job-parts-demo-capacitor",
      sentAt: "2026-12-05T17:22:00.000Z",
      sentVia: "email",
      activity: [
        {
          id: "act-parts-created",
          at: "2026-12-05T17:20:00.000Z",
          label: "Drafted from parts request at inventory sell prices",
        },
        {
          id: "act-parts-sent",
          at: "2026-12-05T17:22:00.000Z",
          label: "Sent by email (stub)",
        },
      ],
      createdAt: "2026-12-05T17:20:00.000Z",
      updatedAt: "2026-12-05T17:22:00.000Z",
    });
    upsertQuote(quote);
  }
}
