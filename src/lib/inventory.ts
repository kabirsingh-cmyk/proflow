/** Inventory — multi-location ledger (warehouse + trucks), not a SKU spreadsheet. */

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isFieldTech, isOfficeOrAbove } from "@/lib/permissions";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceClient,
} from "@/lib/workspace/store";
import { readTable } from "@/lib/workspace/price-free";
import { createEntityId, isDemoSeedOrgSlug, orgScopedSeedId } from "@/lib/ids";
import { inventoryReplayWritesWholeCatalog } from "@/lib/inventory-replay";

export type LocationType = "warehouse" | "truck" | "online";

export type InventoryLocation = {
  id: string;
  locationType: LocationType;
  name: string;
  techMemberId: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type InventoryItem = {
  id: string;
  sku: string;
  name: string;
  unit: "ea";
  category: string;
  costCents: number;
  reorderAt: number;
  supplierId: string | null;
  supplierSku: string;
  /** Optional scan code (UPC/EAN/Code128/QR payload) → findItemByCode. */
  barcode: string;
  /** Last unit cost recorded on a PO receive (cents). */
  lastCostCents: number;
  lastReceivedAt: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type InventorySupplier = {
  id: string;
  name: string;
  accountCode: string;
  phone: string;
  email: string;
  notes: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PurchaseOrderLine = {
  itemId: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostCents: number;
  supplierSku: string;
};

export type PurchaseOrderStatus =
  | "draft"
  | "ordered"
  | "partial"
  | "received"
  | "cancelled";

export type InventoryPurchaseOrder = {
  id: string;
  poNumber: string;
  supplierId: string | null;
  status: PurchaseOrderStatus;
  locationId: string;
  lines: PurchaseOrderLine[];
  note: string;
  expectedAt: string | null;
  orderedAt: string | null;
  receivedAt: string | null;
  createdByName: string;
  receivedByName: string;
  createdAt: string;
  updatedAt: string;
};

export type InventoryBalance = {
  locationId: string;
  itemId: string;
  qty: number;
  updatedAt: string;
};

export type MovementType =
  | "receive"
  | "transfer"
  | "adjust"
  | "consume"
  | "count_variance";

export type InventoryMovement = {
  id: string;
  movementType: MovementType;
  itemId: string;
  fromLocationId: string | null;
  toLocationId: string | null;
  qty: number;
  jobId: string | null;
  transferId: string | null;
  countId: string | null;
  purchaseOrderId: string | null;
  actorName: string;
  note: string;
  shortageReason: string;
  createdAt: string;
};

export type TransferLine = {
  itemId: string;
  qty: number;
};

export type TransferStatus = "requested" | "fulfilled" | "cancelled";

export type InventoryTransfer = {
  id: string;
  status: TransferStatus;
  fromLocationId: string;
  toLocationId: string;
  lines: TransferLine[];
  note: string;
  requestedByName: string;
  fulfilledByName: string;
  requestedAt: string;
  fulfilledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CountLine = {
  itemId: string;
  systemQty: number;
  countedQty: number;
  /** True when someone typed or scanned this line. Untouched lines stay unmarked. */
  typed?: boolean;
};

export type CountStatus = "draft" | "posted";

export type InventoryCount = {
  id: string;
  locationId: string;
  status: CountStatus;
  lines: CountLine[];
  note: string;
  countedByName: string;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type InventoryState = {
  locations: InventoryLocation[];
  items: InventoryItem[];
  balances: InventoryBalance[];
  movements: InventoryMovement[];
  transfers: InventoryTransfer[];
  counts: InventoryCount[];
  suppliers: InventorySupplier[];
  purchaseOrders: InventoryPurchaseOrder[];
  updatedAt: string | null;
};

export const INVENTORY_STORAGE_KEY = "proflow.inventory.v2";
export const INVENTORY_CHANGE_EVENT = "proflow-inventory-change";

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createInventoryId(prefix: string): string {
  return id(prefix);
}

function nowIso(): string {
  return new Date().toISOString();
}

function loc(
  partial: Omit<InventoryLocation, "createdAt" | "updatedAt" | "active"> & {
    active?: boolean;
    createdAt?: string;
    updatedAt?: string;
  },
): InventoryLocation {
  const t = partial.createdAt ?? "2026-12-01T16:00:00.000Z";
  return {
    active: partial.active ?? true,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
    ...partial,
  };
}

function item(
  partial: Omit<
    InventoryItem,
    | "createdAt"
    | "updatedAt"
    | "unit"
    | "active"
    | "supplierSku"
    | "supplierId"
    | "barcode"
    | "lastCostCents"
    | "lastReceivedAt"
  > & {
    unit?: "ea";
    active?: boolean;
    supplierSku?: string;
    supplierId?: string | null;
    barcode?: string;
    lastCostCents?: number;
    lastReceivedAt?: string | null;
    createdAt?: string;
    updatedAt?: string;
  },
): InventoryItem {
  const t = partial.createdAt ?? "2026-12-01T16:00:00.000Z";
  return {
    unit: "ea",
    active: partial.active ?? true,
    supplierSku: partial.supplierSku ?? "",
    supplierId: partial.supplierId ?? null,
    barcode: partial.barcode ?? "",
    lastCostCents: partial.lastCostCents ?? partial.costCents ?? 0,
    lastReceivedAt: partial.lastReceivedAt ?? null,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
    ...partial,
  };
}

function supplier(
  partial: Omit<InventorySupplier, "createdAt" | "updatedAt" | "active"> & {
    active?: boolean;
    createdAt?: string;
    updatedAt?: string;
  },
): InventorySupplier {
  const t = partial.createdAt ?? "2026-12-01T16:00:00.000Z";
  return {
    active: partial.active ?? true,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
    ...partial,
  };
}

function bal(
  locationId: string,
  itemId: string,
  qty: number,
): InventoryBalance {
  return {
    locationId,
    itemId,
    qty,
    updatedAt: "2026-12-01T16:00:00.000Z",
  };
}

export const DEFAULT_LOCATIONS: InventoryLocation[] = [
  loc({
    id: "loc-wh",
    locationType: "warehouse",
    name: "Main warehouse",
    techMemberId: null,
  }),
  loc({
    id: "loc-truck-priya",
    locationType: "truck",
    name: "Van 1 · Sprinter · #N-14",
    techMemberId: "mem-priya",
  }),
  loc({
    id: "loc-truck-diego",
    locationType: "truck",
    name: "Van 2 · ProMaster · #B-07",
    techMemberId: "mem-diego",
  }),
  loc({
    id: "loc-truck-casey",
    locationType: "truck",
    name: "Van 6 · Transit · #S-02",
    techMemberId: "mem-casey",
  }),
];

export const DEFAULT_SUPPLIERS: InventorySupplier[] = [
  supplier({
    id: "sup-ferguson",
    name: "Ferguson",
    accountCode: "F-4412",
    phone: "(512) 555-0144",
    email: "orders@ferguson.example",
    notes: "Branch counter + will-call",
  }),
  supplier({
    id: "sup-supplyhouse",
    name: "SupplyHouse",
    accountCode: "SH-9081",
    phone: "",
    email: "pro@supplyhouse.example",
    notes: "Online catalog — enter costs by hand",
  }),
  supplier({
    id: "sup-johnstone",
    name: "Johnstone Supply",
    accountCode: "JS-220",
    phone: "(512) 555-0198",
    email: "",
    notes: "HVAC wholesaler — walk-in",
  }),
];

export const DEFAULT_ITEMS: InventoryItem[] = [
  item({
    id: "item-therm-wifi",
    sku: "HVAC-TH-WIFI",
    name: "Wi‑Fi thermostat",
    category: "HVAC",
    costCents: 8900,
    reorderAt: 4,
    supplierId: "sup-ferguson",
    supplierSku: "FER-T900",
    barcode: "BC-HVAC-TH-WIFI",
    lastCostCents: 8900,
  }),
  item({
    id: "item-therm-std",
    sku: "HVAC-TH-STD",
    name: "Standard thermostat",
    category: "HVAC",
    costCents: 3200,
    reorderAt: 6,
    supplierId: "sup-ferguson",
    supplierSku: "FER-T100",
    barcode: "BC-HVAC-TH-STD",
    lastCostCents: 3200,
  }),
  item({
    id: "item-filter-16",
    sku: "HVAC-FLT-16",
    name: "16×25×1 air filter",
    category: "HVAC",
    costCents: 450,
    reorderAt: 24,
    supplierId: "sup-supplyhouse",
    supplierSku: "SUP-F1625",
    barcode: "BC-HVAC-FLT-16",
    lastCostCents: 450,
  }),
  item({
    id: "item-filter-20",
    sku: "HVAC-FLT-20",
    name: "20×25×1 air filter",
    category: "HVAC",
    costCents: 520,
    reorderAt: 18,
    supplierId: "sup-supplyhouse",
    supplierSku: "SUP-F2025",
    barcode: "BC-HVAC-FLT-20",
    lastCostCents: 520,
  }),
  item({
    id: "item-contactor",
    sku: "HVAC-CNT-40",
    name: "40A contactor",
    category: "HVAC",
    costCents: 1800,
    reorderAt: 6,
    supplierId: "sup-johnstone",
    supplierSku: "JOH-C40",
    barcode: "BC-HVAC-CNT-40",
    lastCostCents: 1800,
  }),
  item({
    id: "item-capacitor",
    sku: "HVAC-CAP-45",
    name: "45/5 µF dual run capacitor",
    category: "HVAC",
    costCents: 1400,
    reorderAt: 8,
    supplierId: "sup-johnstone",
    supplierSku: "JOH-CAP45",
    barcode: "BC-HVAC-CAP-45",
    lastCostCents: 1400,
  }),
  item({
    id: "item-pvc-elbow",
    sku: "PLB-PVC-90",
    name: "¾″ PVC elbow 90°",
    category: "Plumbing",
    costCents: 85,
    reorderAt: 40,
    barcode: "BC-PLB-PVC-90",
  }),
  item({
    id: "item-ball-valve",
    sku: "PLB-BV-34",
    name: "¾″ ball valve",
    category: "Plumbing",
    costCents: 620,
    reorderAt: 12,
    barcode: "BC-PLB-BV-34",
  }),
  item({
    id: "item-pex-coupling",
    sku: "PLB-PEX-C",
    name: "½″ PEX coupling",
    category: "Plumbing",
    costCents: 95,
    reorderAt: 50,
    barcode: "BC-PLB-PEX-C",
  }),
  item({
    id: "item-wire-nuts",
    sku: "ELE-WN-R",
    name: "Wire nut red (pack)",
    category: "Electrical",
    costCents: 220,
    reorderAt: 20,
    barcode: "BC-ELE-WN-R",
  }),
  item({
    id: "item-romex-stub",
    sku: "ELE-RM-STUB",
    name: "Romex stub kit",
    category: "Electrical",
    costCents: 1100,
    reorderAt: 8,
    barcode: "BC-ELE-RM-STUB",
  }),
  item({
    id: "item-silicone",
    sku: "GEN-SIL-W",
    name: "White silicone tube",
    category: "General",
    costCents: 380,
    reorderAt: 15,
    barcode: "BC-GEN-SIL-W",
  }),
];

export const DEFAULT_PURCHASE_ORDERS: InventoryPurchaseOrder[] = [
  {
    id: "po-seed-open-1",
    poNumber: "PO-1042",
    supplierId: "sup-ferguson",
    status: "ordered",
    locationId: "loc-wh",
    lines: [
      {
        itemId: "item-therm-wifi",
        qtyOrdered: 6,
        qtyReceived: 0,
        unitCostCents: 9100,
        supplierSku: "FER-T900",
      },
      {
        itemId: "item-therm-std",
        qtyOrdered: 10,
        qtyReceived: 0,
        unitCostCents: 3350,
        supplierSku: "FER-T100",
      },
      {
        itemId: "item-filter-16",
        qtyOrdered: 48,
        qtyReceived: 0,
        unitCostCents: 460,
        supplierSku: "SUP-F1625",
      },
    ],
    note: "Will-call Friday — confirm counter pricing on receive",
    expectedAt: "2026-12-08T17:00:00.000Z",
    orderedAt: "2026-12-04T15:30:00.000Z",
    receivedAt: null,
    createdByName: "Greg Edwards",
    receivedByName: "",
    createdAt: "2026-12-04T15:30:00.000Z",
    updatedAt: "2026-12-04T15:30:00.000Z",
  },
];

export const DEFAULT_BALANCES: InventoryBalance[] = [
  bal("loc-wh", "item-therm-wifi", 12),
  bal("loc-wh", "item-therm-std", 20),
  bal("loc-wh", "item-filter-16", 80),
  bal("loc-wh", "item-filter-20", 60),
  bal("loc-wh", "item-contactor", 18),
  bal("loc-wh", "item-capacitor", 22),
  bal("loc-wh", "item-pvc-elbow", 120),
  bal("loc-wh", "item-ball-valve", 36),
  bal("loc-wh", "item-pex-coupling", 90),
  bal("loc-wh", "item-wire-nuts", 48),
  bal("loc-wh", "item-romex-stub", 14),
  bal("loc-wh", "item-silicone", 30),
  bal("loc-truck-priya", "item-therm-wifi", 2),
  bal("loc-truck-priya", "item-filter-16", 8),
  bal("loc-truck-priya", "item-capacitor", 3),
  bal("loc-truck-priya", "item-silicone", 4),
  bal("loc-truck-diego", "item-therm-std", 3),
  bal("loc-truck-diego", "item-filter-20", 6),
  bal("loc-truck-diego", "item-contactor", 2),
  bal("loc-truck-diego", "item-wire-nuts", 6),
  bal("loc-truck-casey", "item-therm-wifi", 1),
  bal("loc-truck-casey", "item-therm-std", 2),
  bal("loc-truck-casey", "item-filter-16", 4),
  bal("loc-truck-casey", "item-capacitor", 2),
];

export const DEFAULT_MOVEMENTS: InventoryMovement[] = [
  {
    id: "mov-seed-recv-1",
    movementType: "receive",
    itemId: "item-therm-wifi",
    fromLocationId: null,
    toLocationId: "loc-wh",
    qty: 12,
    jobId: null,
    transferId: null,
    countId: null,
    purchaseOrderId: null,
    actorName: "System seed",
    note: "Opening warehouse stock",
    shortageReason: "",
    createdAt: "2026-12-01T16:00:00.000Z",
  },
  {
    id: "mov-seed-xfer-1",
    movementType: "transfer",
    itemId: "item-therm-wifi",
    fromLocationId: "loc-wh",
    toLocationId: "loc-truck-priya",
    qty: 2,
    jobId: null,
    transferId: null,
    countId: null,
    purchaseOrderId: null,
    actorName: "System seed",
    note: "Load Van 1",
    shortageReason: "",
    createdAt: "2026-12-02T15:00:00.000Z",
  },
  {
    id: "mov-seed-xfer-2",
    movementType: "transfer",
    itemId: "item-therm-wifi",
    fromLocationId: "loc-wh",
    toLocationId: "loc-truck-casey",
    qty: 1,
    jobId: null,
    transferId: null,
    countId: null,
    purchaseOrderId: null,
    actorName: "System seed",
    note: "Load Van 6",
    shortageReason: "",
    createdAt: "2026-12-02T15:05:00.000Z",
  },
];

export const DEFAULT_INVENTORY: InventoryState = {
  locations: DEFAULT_LOCATIONS,
  items: DEFAULT_ITEMS,
  balances: DEFAULT_BALANCES,
  movements: DEFAULT_MOVEMENTS,
  transfers: [],
  counts: [],
  suppliers: DEFAULT_SUPPLIERS,
  purchaseOrders: DEFAULT_PURCHASE_ORDERS,
  updatedAt: null,
};

const SERVER_SNAPSHOT: InventoryState = emptyInventory();

let memoryState: InventoryState = { ...DEFAULT_INVENTORY };
let cachedRaw: string | null = null;
let cachedStorageKey: string | null = null;
let hydratedFromRemote = false;
let hydratedOrgId: string | null = null;
let hydratePromise: Promise<void> | null = null;

function cloneDefault(): InventoryState {
  return {
    locations: DEFAULT_LOCATIONS.map((l) => ({ ...l })),
    items: DEFAULT_ITEMS.map((i) => ({ ...i })),
    balances: DEFAULT_BALANCES.map((b) => ({ ...b })),
    movements: DEFAULT_MOVEMENTS.map((m) => ({ ...m })),
    transfers: [],
    counts: [],
    suppliers: DEFAULT_SUPPLIERS.map((s) => ({ ...s })),
    purchaseOrders: DEFAULT_PURCHASE_ORDERS.map((p) => ({
      ...p,
      lines: p.lines.map((line) => ({ ...line })),
    })),
    updatedAt: null,
  };
}

/** Empty Postgres truth for non-demo tenants (no Greg / Simply Simp stock). */
function emptyInventory(): InventoryState {
  return {
    locations: [],
    items: [],
    balances: [],
    movements: [],
    transfers: [],
    counts: [],
    suppliers: [],
    purchaseOrders: [],
    updatedAt: null,
  };
}

function preferDemoFallback(): boolean {
  const ws = getWorkspaceState();
  if (!ws.orgId) return true;
  return isDemoSeedOrgSlug(ws.orgSlug);
}

function inventoryStorageKey(orgId: string | null | undefined): string {
  return orgId ? `${INVENTORY_STORAGE_KEY}:${orgId}` : INVENTORY_STORAGE_KEY;
}

function normalizeItem(raw: Partial<InventoryItem> & { id: string }): InventoryItem {
  const costCents = typeof raw.costCents === "number" ? raw.costCents : 0;
  return {
    id: raw.id,
    sku: raw.sku ?? "",
    name: raw.name ?? "",
    unit: "ea",
    category: raw.category ?? "",
    costCents,
    reorderAt: typeof raw.reorderAt === "number" ? raw.reorderAt : 0,
    supplierId: raw.supplierId ?? null,
    supplierSku: raw.supplierSku ?? "",
    barcode: raw.barcode ?? "",
    lastCostCents:
      typeof raw.lastCostCents === "number" ? raw.lastCostCents : costCents,
    lastReceivedAt: raw.lastReceivedAt ?? null,
    active: raw.active ?? true,
    createdAt: raw.createdAt ?? nowIso(),
    updatedAt: raw.updatedAt ?? nowIso(),
  };
}

function normalizeMovement(
  raw: Partial<InventoryMovement> & { id: string },
): InventoryMovement {
  const mt = raw.movementType;
  return {
    id: raw.id,
    movementType: (
      ["receive", "transfer", "adjust", "consume", "count_variance"] as MovementType[]
    ).includes(mt as MovementType)
      ? (mt as MovementType)
      : "adjust",
    itemId: raw.itemId ?? "",
    fromLocationId: raw.fromLocationId ?? null,
    toLocationId: raw.toLocationId ?? null,
    qty: typeof raw.qty === "number" ? raw.qty : 0,
    jobId: raw.jobId ?? null,
    transferId: raw.transferId ?? null,
    countId: raw.countId ?? null,
    purchaseOrderId: raw.purchaseOrderId ?? null,
    actorName: raw.actorName ?? "",
    note: raw.note ?? "",
    shortageReason: raw.shortageReason ?? "",
    createdAt: raw.createdAt ?? nowIso(),
  };
}

function parseState(raw: string | null): InventoryState {
  const fallback = preferDemoFallback() ? cloneDefault() : emptyInventory();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<InventoryState>;
    return {
      locations: Array.isArray(parsed.locations)
        ? (parsed.locations as InventoryLocation[])
        : fallback.locations,
      items: Array.isArray(parsed.items)
        ? (parsed.items as Partial<InventoryItem>[]).map((i) =>
            normalizeItem({ ...i, id: i.id || createInventoryId("item") }),
          )
        : fallback.items,
      balances: Array.isArray(parsed.balances)
        ? (parsed.balances as InventoryBalance[])
        : fallback.balances,
      movements: Array.isArray(parsed.movements)
        ? (parsed.movements as Partial<InventoryMovement>[]).map((m) =>
            normalizeMovement({ ...m, id: m.id || createInventoryId("mov") }),
          )
        : fallback.movements,
      transfers: Array.isArray(parsed.transfers)
        ? (parsed.transfers as InventoryTransfer[])
        : [],
      counts: Array.isArray(parsed.counts)
        ? (parsed.counts as InventoryCount[])
        : [],
      suppliers: Array.isArray(parsed.suppliers)
        ? (parsed.suppliers as InventorySupplier[])
        : fallback.suppliers,
      purchaseOrders: Array.isArray(parsed.purchaseOrders)
        ? (parsed.purchaseOrders as InventoryPurchaseOrder[])
        : fallback.purchaseOrders,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return fallback;
  }
}

function readLocal(): InventoryState {
  if (typeof window === "undefined") return memoryState;
  const ws = getWorkspaceState();
  const key = inventoryStorageKey(ws.orgId);
  const raw = window.localStorage.getItem(key);
  if (raw === cachedRaw && key === cachedStorageKey) return memoryState;
  cachedRaw = raw;
  cachedStorageKey = key;
  memoryState = parseState(raw);
  return memoryState;
}

let lastSyncError: string | null = null;

export function getInventorySyncError(): string | null {
  return lastSyncError;
}

let lastRefusal: string | null = null;

export function getInventoryRefusalMessage(): string | null {
  return lastRefusal;
}

export function dismissInventoryRefusal() {
  if (!lastRefusal) return;
  lastRefusal = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
  }
}

function rememberStockRefusal() {
  lastRefusal = "A stock change was refused";
}

function writeLocal(next: InventoryState) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const ws = getWorkspaceState();
    const key = inventoryStorageKey(ws.orgId);
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    cachedStorageKey = key;
    window.localStorage.setItem(key, raw);
    window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
  }
}

export function getInventorySnapshot(): InventoryState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

export function getServerInventorySnapshot(): InventoryState {
  return SERVER_SNAPSHOT;
}

export function subscribeInventory(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(INVENTORY_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  const unsubWs = subscribeWorkspace(() => {
    void ensureInventoryHydrated().then(() => ensureTechStockLocations());
    onStoreChange();
  });
  return () => {
    window.removeEventListener(INVENTORY_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
    unsubWs();
  };
}

/* —— Queries —— */

export function qtyAt(
  state: InventoryState,
  locationId: string,
  itemId: string,
): number {
  const row = state.balances.find(
    (b) => b.locationId === locationId && b.itemId === itemId,
  );
  return row?.qty ?? 0;
}

export function totalQty(state: InventoryState, itemId: string): number {
  return state.balances
    .filter((b) => b.itemId === itemId)
    .reduce((sum, b) => sum + b.qty, 0);
}

export function warehouseLocation(
  state: InventoryState,
): InventoryLocation | undefined {
  return state.locations.find(
    (l) => l.locationType === "warehouse" && l.active,
  );
}

export function techStockLocationId(memberId: string): string {
  return `loc-tech-${memberId}`;
}

export function stockLocationLabel(
  location: InventoryLocation | undefined,
  members = getWorkspaceState().members,
): string {
  if (!location) return "—";
  if (location.locationType === "truck" && location.techMemberId) {
    const member = members.find((row) => row.id === location.techMemberId);
    if (member?.fullName) return member.fullName;
  }
  return location.name;
}

export function visibleStockLocations(state: InventoryState): InventoryLocation[] {
  return state.locations.filter((location) => {
    if (location.active) return true;
    return (
      location.locationType === "truck" &&
      state.balances.some(
        (row) => row.locationId === location.id && row.qty !== 0,
      )
    );
  });
}

function officeOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function saveFailed(err: unknown, fallback: string): string {
  return syncErrorMessage(err, fallback);
}

async function persistOfficeSave(
  patch: InventoryPatch,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (officeOffline()) return { ok: false, reason: "Didn't save. Check your connection." };
  try {
    await persistRemote(readLocal(), patch);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: saveFailed(err, "Didn't save") };
  }
}

export function truckForMember(
  state: InventoryState,
  memberId: string | null | undefined,
): InventoryLocation | undefined {
  if (!memberId) return undefined;
  return state.locations.find(
    (l) =>
      l.locationType === "truck" &&
      l.active &&
      l.techMemberId === memberId,
  );
}

/**
 * The truck parts come from when a visit is completed. The office uses the
 * assignee's. A tech uses their own: the database refuses any other location.
 */
export function truckForPartsUse(
  state: InventoryState,
  assigneeId: string | null | undefined,
): InventoryLocation | undefined {
  const ws = getWorkspaceState();
  if (!isFieldTech(ws.membershipRole) || !ws.userId) {
    return truckForMember(state, assigneeId);
  }
  const self = ws.members.find((member) => member.authUserId === ws.userId);
  return truckForMember(state, self?.id);
}

export function searchItems(
  state: InventoryState,
  query: string,
  opts?: { activeOnly?: boolean },
): InventoryItem[] {
  const q = query.trim().toLowerCase();
  let items = state.items;
  if (opts?.activeOnly !== false) {
    items = items.filter((i) => i.active);
  }
  if (!q) return [...items].sort((a, b) => a.sku.localeCompare(b.sku));
  return items
    .filter((i) => {
      const supplierName = supplierById(state, i.supplierId)?.name.toLowerCase() ?? "";
      return (
        i.sku.toLowerCase().includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.supplierSku.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        supplierName.includes(q)
      );
    })
    .sort((a, b) => a.sku.localeCompare(b.sku));
}

/**
 * Exact scan / USB-wedge lookup: barcode → sku → supplierSku (unique hit only).
 */
export function findItemByCode(
  state: InventoryState,
  code: string,
  opts?: { activeOnly?: boolean },
): InventoryItem | null {
  const q = code.trim().toLowerCase();
  if (!q) return null;
  let items = state.items;
  if (opts?.activeOnly !== false) {
    items = items.filter((i) => i.active);
  }

  const byBarcode = items.filter(
    (i) => i.barcode.trim().toLowerCase() === q,
  );
  if (byBarcode.length === 1) return byBarcode[0];
  if (byBarcode.length > 1) return null;

  const bySku = items.filter((i) => i.sku.toLowerCase() === q);
  if (bySku.length === 1) return bySku[0];
  if (bySku.length > 1) return null;

  const bySupplier = items.filter(
    (i) => i.supplierSku.trim() !== "" && i.supplierSku.toLowerCase() === q,
  );
  if (bySupplier.length === 1) return bySupplier[0];
  return null;
}

export function lowStockItems(state: InventoryState): InventoryItem[] {
  return state.items.filter((item) => {
    if (!item.active || item.reorderAt <= 0) return false;
    return totalQty(state, item.id) <= item.reorderAt;
  });
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

export function movementLabel(type: MovementType): string {
  switch (type) {
    case "receive":
      return "Receive";
    case "transfer":
      return "Transfer";
    case "adjust":
      return "Adjust";
    case "consume":
      return "Consume";
    case "count_variance":
      return "Count variance";
  }
}

/* —— Mutations (balance + ledger) —— */

function setBalance(
  balances: InventoryBalance[],
  locationId: string,
  itemId: string,
  qty: number,
): InventoryBalance[] {
  const idx = balances.findIndex(
    (b) => b.locationId === locationId && b.itemId === itemId,
  );
  const row: InventoryBalance = {
    locationId,
    itemId,
    qty,
    updatedAt: nowIso(),
  };
  if (idx >= 0) {
    const next = [...balances];
    next[idx] = row;
    return next;
  }
  return [...balances, row];
}

function applyDelta(
  balances: InventoryBalance[],
  locationId: string,
  itemId: string,
  delta: number,
): InventoryBalance[] {
  const current = balances.find(
    (b) => b.locationId === locationId && b.itemId === itemId,
  )?.qty ?? 0;
  return setBalance(balances, locationId, itemId, current + delta);
}

export type MutationResult =
  | { ok: true; state: InventoryState }
  | { ok: false; reason: string };

export function receiveStock(opts: {
  itemId: string;
  toLocationId: string;
  qty: number;
  note?: string;
  actorName?: string;
  /** When set, updates item cost / last cost (warehouse receive). */
  unitCostCents?: number;
  supplierSku?: string;
  purchaseOrderId?: string | null;
}): MutationResult {
  const state = readLocal();
  if (opts.qty <= 0) return { ok: false, reason: "Qty must be positive" };
  const itemRow = state.items.find((i) => i.id === opts.itemId);
  if (!itemRow) return { ok: false, reason: "Item not found" };
  const locRow = state.locations.find((l) => l.id === opts.toLocationId);
  if (!locRow) return { ok: false, reason: "Location not found" };

  const receivedAt = nowIso();
  const movement: InventoryMovement = {
    id: createInventoryId("mov"),
    movementType: "receive",
    itemId: opts.itemId,
    fromLocationId: null,
    toLocationId: opts.toLocationId,
    qty: opts.qty,
    jobId: null,
    transferId: null,
    countId: null,
    purchaseOrderId: opts.purchaseOrderId ?? null,
    actorName: opts.actorName || "Ops",
    note: opts.note || "",
    shortageReason: "",
    createdAt: receivedAt,
  };

  let items = state.items;
  let itemCosts: InventoryItemCost[] | undefined;
  if (
    typeof opts.unitCostCents === "number" &&
    opts.unitCostCents >= 0
  ) {
    const supplierSku = opts.supplierSku?.trim()
      ? opts.supplierSku.trim()
      : itemRow.supplierSku;
    items = items.map((i) =>
      i.id === opts.itemId
        ? {
            ...i,
            costCents: opts.unitCostCents!,
            lastCostCents: opts.unitCostCents!,
            lastReceivedAt: receivedAt,
            supplierSku,
            updatedAt: receivedAt,
          }
        : i,
    );
    itemCosts = [
      {
        itemId: opts.itemId,
        costCents: opts.unitCostCents,
        lastCostCents: opts.unitCostCents,
        lastReceivedAt: receivedAt,
        supplierId: itemRow.supplierId,
        supplierSku,
      },
    ];
  }

  const next: InventoryState = {
    ...state,
    items,
    balances: applyDelta(
      state.balances,
      opts.toLocationId,
      opts.itemId,
      opts.qty,
    ),
    movements: [movement, ...state.movements],
  };
  writeLocal(next);
  queuePersistRemote(next, { movements: [movement], itemCosts });
  return { ok: true, state: next };
}

export function adjustStock(opts: {
  itemId: string;
  locationId: string;
  /** Signed delta: + add, − remove. */
  delta: number;
  note: string;
  shortageReason?: string;
  actorName?: string;
}): MutationResult {
  const state = readLocal();
  if (opts.delta === 0) return { ok: false, reason: "Delta cannot be zero" };
  if (!opts.note.trim()) return { ok: false, reason: "Note is required" };
  const itemRow = state.items.find((i) => i.id === opts.itemId);
  if (!itemRow) return { ok: false, reason: "Item not found" };
  const locRow = state.locations.find((l) => l.id === opts.locationId);
  if (!locRow) return { ok: false, reason: "Location not found" };

  const current = qtyAt(state, opts.locationId, opts.itemId);
  const nextQty = current + opts.delta;
  if (nextQty < 0 && !opts.shortageReason?.trim()) {
    return {
      ok: false,
      reason: "Shortage override requires a reason (no silent negative)",
    };
  }

  const qty = Math.abs(opts.delta);
  const movement: InventoryMovement = {
    id: createInventoryId("mov"),
    movementType: "adjust",
    itemId: opts.itemId,
    fromLocationId: opts.delta < 0 ? opts.locationId : null,
    toLocationId: opts.delta > 0 ? opts.locationId : null,
    qty,
    jobId: null,
    transferId: null,
    countId: null,
    purchaseOrderId: null,
    actorName: opts.actorName || "Ops",
    note: opts.note.trim(),
    shortageReason: nextQty < 0 ? (opts.shortageReason || "").trim() : "",
    createdAt: nowIso(),
  };

  const next: InventoryState = {
    ...state,
    balances: setBalance(state.balances, opts.locationId, opts.itemId, nextQty),
    movements: [movement, ...state.movements],
  };
  writeLocal(next);
  queuePersistRemote(next, { movements: [movement] });
  return { ok: true, state: next };
}

export function requestTransfer(opts: {
  fromLocationId: string;
  toLocationId: string;
  lines: TransferLine[];
  note?: string;
  requestedByName?: string;
}): MutationResult {
  const state = readLocal();
  if (opts.fromLocationId === opts.toLocationId) {
    return { ok: false, reason: "From and to must differ" };
  }
  const lines = opts.lines.filter((l) => l.qty > 0);
  if (!lines.length) return { ok: false, reason: "Add at least one line" };

  const transfer: InventoryTransfer = {
    id: createInventoryId("xfer"),
    status: "requested",
    fromLocationId: opts.fromLocationId,
    toLocationId: opts.toLocationId,
    lines,
    note: opts.note || "",
    requestedByName: opts.requestedByName || "Ops",
    fulfilledByName: "",
    requestedAt: nowIso(),
    fulfilledAt: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  const next: InventoryState = {
    ...state,
    transfers: [transfer, ...state.transfers],
  };
  writeLocal(next);
  queuePersistRemote(next, { transfers: [transfer] });
  return { ok: true, state: next };
}

export function fulfillTransfer(
  transferId: string,
  opts?: { fulfilledByName?: string; shortageReason?: string },
): MutationResult {
  const state = readLocal();
  const transfer = state.transfers.find((t) => t.id === transferId);
  if (!transfer) return { ok: false, reason: "Transfer not found" };
  if (transfer.status !== "requested") {
    return { ok: false, reason: "Transfer is not open" };
  }

  let balances = [...state.balances];
  const movements: InventoryMovement[] = [];

  for (const line of transfer.lines) {
    const available = qtyAt(
      { ...state, balances },
      transfer.fromLocationId,
      line.itemId,
    );
    if (available < line.qty && !opts?.shortageReason?.trim()) {
      const itemRow = state.items.find((i) => i.id === line.itemId);
      return {
        ok: false,
        reason: `Shortage on ${itemRow?.sku || line.itemId}: have ${available}, need ${line.qty}. Provide a shortage reason to override.`,
      };
    }
    balances = applyDelta(
      balances,
      transfer.fromLocationId,
      line.itemId,
      -line.qty,
    );
    balances = applyDelta(
      balances,
      transfer.toLocationId,
      line.itemId,
      line.qty,
    );
    movements.push({
      id: createInventoryId("mov"),
      movementType: "transfer",
      itemId: line.itemId,
      fromLocationId: transfer.fromLocationId,
      toLocationId: transfer.toLocationId,
      qty: line.qty,
      jobId: null,
      transferId: transfer.id,
      countId: null,
      purchaseOrderId: null,
      actorName: opts?.fulfilledByName || "Ops",
      note: transfer.note || "Transfer fulfill",
      shortageReason:
        available < line.qty ? (opts?.shortageReason || "").trim() : "",
      createdAt: nowIso(),
    });
  }

  const updated: InventoryTransfer = {
    ...transfer,
    status: "fulfilled",
    fulfilledByName: opts?.fulfilledByName || "Ops",
    fulfilledAt: nowIso(),
    updatedAt: nowIso(),
  };

  const next: InventoryState = {
    ...state,
    balances,
    movements: [...movements, ...state.movements],
    transfers: state.transfers.map((t) =>
      t.id === transferId ? updated : t,
    ),
  };
  writeLocal(next);
  queuePersistRemote(next, { movements, transfers: [updated] });
  return { ok: true, state: next };
}

export function cancelTransfer(transferId: string): MutationResult {
  const state = readLocal();
  const transfer = state.transfers.find((t) => t.id === transferId);
  if (!transfer) return { ok: false, reason: "Transfer not found" };
  if (transfer.status !== "requested") {
    return { ok: false, reason: "Only open requests can be cancelled" };
  }
  const updated: InventoryTransfer = {
    ...transfer,
    status: "cancelled",
    updatedAt: nowIso(),
  };
  const next: InventoryState = {
    ...state,
    transfers: state.transfers.map((t) =>
      t.id === transferId ? updated : t,
    ),
  };
  writeLocal(next);
  queuePersistRemote(next, { transfers: [updated] });
  return { ok: true, state: next };
}

export function startCount(opts: {
  locationId: string;
  itemIds?: string[];
  countedByName?: string;
  note?: string;
}): MutationResult {
  const state = readLocal();
  const locRow = state.locations.find((l) => l.id === opts.locationId);
  if (!locRow) return { ok: false, reason: "Location not found" };

  const itemIds =
    opts.itemIds?.length
      ? opts.itemIds
      : state.balances
          .filter((b) => b.locationId === opts.locationId)
          .map((b) => b.itemId);

  const unique = [...new Set(itemIds)];
  if (!unique.length) {
    return { ok: false, reason: "No stock lines at this location" };
  }

  // Default counted = system (safe verify). Use zeroCountLines for scan-from-zero recounts.
  const lines: CountLine[] = unique.map((itemId) => {
    const systemQty = qtyAt(state, opts.locationId, itemId);
    return { itemId, systemQty, countedQty: systemQty, typed: false };
  });

  const count: InventoryCount = {
    id: createInventoryId("cnt"),
    locationId: opts.locationId,
    status: "draft",
    lines,
    note: opts.note || "",
    countedByName: opts.countedByName || "Ops",
    postedAt: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  const next: InventoryState = {
    ...state,
    counts: [count, ...state.counts],
  };
  writeLocal(next);
  queuePersistRemote(next, { counts: [count] });
  return { ok: true, state: next };
}

type UnsavedCountMark = { id: string; confirmed: boolean };

const countSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function unsavedCountsKey(): string | null {
  const scope = inventoryScope();
  return scope
    ? `proflow.inventory-unsaved-counts.v1:${scope.orgId}:${scope.userId}`
    : null;
}

function readUnsavedCounts(): UnsavedCountMark[] {
  const key = unsavedCountsKey();
  if (!key || typeof localStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]") as UnsavedCountMark[];
    return Array.isArray(parsed)
      ? parsed.filter((row) => row && typeof row.id === "string")
      : [];
  } catch {
    return [];
  }
}

function writeUnsavedCounts(rows: UnsavedCountMark[]) {
  const key = unsavedCountsKey();
  if (!key || typeof localStorage === "undefined") return;
  if (!rows.length) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(rows));
}

function countIsUnsaved(countId: string): boolean {
  return readUnsavedCounts().some((row) => row.id === countId);
}

function confirmCountRow(countId: string) {
  const rows = readUnsavedCounts();
  const found = rows.find((row) => row.id === countId);
  if (!found || found.confirmed) return;
  writeUnsavedCounts(
    rows.map((row) => (row.id === countId ? { ...row, confirmed: true } : row)),
  );
}

function clearCountUnsaved(countId: string) {
  writeUnsavedCounts(readUnsavedCounts().filter((row) => row.id !== countId));
}

export function countDraftUnsaved(countId: string): boolean {
  return countIsUnsaved(countId);
}

function markCountUnsaved(countId: string) {
  const rows = readUnsavedCounts();
  if (!rows.some((row) => row.id === countId)) {
    writeUnsavedCounts([...rows, { id: countId, confirmed: false }]);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
  }
  const previous = countSaveTimers.get(countId);
  if (previous) clearTimeout(previous);
  countSaveTimers.set(
    countId,
    setTimeout(() => {
      void saveCountDraft(countId);
    }, 250),
  );
}

async function saveCountDraft(countId: string): Promise<boolean> {
  const count = readLocal().counts.find((row) => row.id === countId);
  if (!count || count.status !== "draft") {
    clearCountUnsaved(countId);
    return true;
  }
  const saved = await persistOfficeSave({ countDrafts: [count] });
  if (saved.ok) clearCountUnsaved(countId);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
  }
  return saved.ok;
}

async function retryUnsavedCounts() {
  for (const row of readUnsavedCounts()) {
    await saveCountDraft(row.id);
  }
}

export function updateCountLine(
  countId: string,
  itemId: string,
  countedQty: number,
): MutationResult {
  const state = readLocal();
  const count = state.counts.find((c) => c.id === countId);
  if (!count) return { ok: false, reason: "Count not found" };
  if (count.status !== "draft") {
    return { ok: false, reason: "Count already posted" };
  }
  if (countedQty < 0) return { ok: false, reason: "Counted qty cannot be negative" };

  const updated: InventoryCount = {
    ...count,
    lines: count.lines.map((line) =>
      line.itemId === itemId ? { ...line, countedQty, typed: true } : line,
    ),
    updatedAt: nowIso(),
  };
  const next: InventoryState = {
    ...state,
    counts: state.counts.map((c) => (c.id === countId ? updated : c)),
  };
  writeLocal(next);
  markCountUnsaved(countId);
  return { ok: true, state: next };
}

/**
 * Scan-to-bump during a draft cycle count: +1 counted qty for matched SKU/barcode.
 * If the SKU is not on the sheet yet, append a line (system qty = on-hand).
 */
export function bumpCountByCode(
  countId: string,
  code: string,
  opts?: { delta?: number },
): MutationResult & { itemId?: string; countedQty?: number } {
  const state = readLocal();
  const item = findItemByCode(state, code);
  if (!item) return { ok: false, reason: "No unique SKU match for that code" };
  return bumpCountItem(countId, item.id, opts);
}

export function bumpCountItem(
  countId: string,
  itemId: string,
  opts?: { delta?: number },
): MutationResult & { itemId?: string; countedQty?: number } {
  const state = readLocal();
  const count = state.counts.find((c) => c.id === countId);
  if (!count) return { ok: false, reason: "Count not found" };
  if (count.status !== "draft") {
    return { ok: false, reason: "Count already posted" };
  }
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, reason: "Item not found" };
  const delta = opts?.delta ?? 1;
  if (delta === 0) return { ok: false, reason: "Delta cannot be zero" };

  const existing = count.lines.find((l) => l.itemId === item.id);
  let lines: CountLine[];
  let countedQty: number;
  if (existing) {
    countedQty = Math.max(0, existing.countedQty + delta);
    lines = count.lines.map((line) =>
      line.itemId === item.id ? { ...line, countedQty, typed: true } : line,
    );
  } else {
    const systemQty = qtyAt(state, count.locationId, item.id);
    countedQty = Math.max(0, delta);
    lines = [
      ...count.lines,
      { itemId: item.id, systemQty, countedQty, typed: true },
    ];
  }

  const updated: InventoryCount = {
    ...count,
    lines,
    updatedAt: nowIso(),
  };
  const next: InventoryState = {
    ...state,
    counts: state.counts.map((c) => (c.id === countId ? updated : c)),
  };
  writeLocal(next);
  markCountUnsaved(countId);
  return { ok: true, state: next, itemId: item.id, countedQty };
}

/** Set every counted qty to 0 so scan-to-bump rebuilds a physical count. */
export function zeroCountLines(countId: string): MutationResult {
  const state = readLocal();
  const count = state.counts.find((c) => c.id === countId);
  if (!count) return { ok: false, reason: "Count not found" };
  if (count.status !== "draft") {
    return { ok: false, reason: "Count already posted" };
  }
  const updated: InventoryCount = {
    ...count,
    lines: count.lines.map((line) => ({ ...line, countedQty: 0, typed: true })),
    updatedAt: nowIso(),
  };
  const next: InventoryState = {
    ...state,
    counts: state.counts.map((c) => (c.id === countId ? updated : c)),
  };
  writeLocal(next);
  markCountUnsaved(countId);
  return { ok: true, state: next };
}

export async function discardCount(
  countId: string,
): Promise<MutationResult> {
  const state = readLocal();
  const count = state.counts.find((c) => c.id === countId);
  if (!count) return { ok: false, reason: "Count not found" };
  if (count.status !== "draft") {
    return { ok: false, reason: "Only draft counts can be discarded" };
  }
  const saved = await persistOfficeSave({ deleteCountIds: [countId] });
  if (!saved.ok) {
    return { ok: false, reason: saved.reason || "Count didn't discard" };
  }
  clearCountUnsaved(countId);
  const latest = readLocal();
  const next: InventoryState = {
    ...latest,
    counts: latest.counts.filter((c) => c.id !== countId),
  };
  writeLocal(next);
  return { ok: true, state: next };
}

export async function postCount(
  countId: string,
  opts?: { note?: string },
): Promise<MutationResult> {
  const drafted = await saveCountDraft(countId);
  if (!drafted) return { ok: false, reason: "Count didn't save" };
  const state = readLocal();
  const count = state.counts.find((c) => c.id === countId);
  if (!count) return { ok: false, reason: "Count not found" };
  if (count.status !== "draft") {
    return { ok: false, reason: "Count already posted" };
  }

  let balances = [...state.balances];
  const movements: InventoryMovement[] = [];

  for (const line of count.lines) {
    const typed =
      line.typed === true || line.countedQty !== line.systemQty;
    if (!typed) continue;
    const current = qtyAt({ ...state, balances }, count.locationId, line.itemId);
    const variance = line.countedQty - current;
    balances = setBalance(
      balances,
      count.locationId,
      line.itemId,
      line.countedQty,
    );
    if (variance === 0) continue;
    movements.push({
      id: createInventoryId("mov"),
      movementType: "count_variance",
      itemId: line.itemId,
      fromLocationId: variance < 0 ? count.locationId : null,
      toLocationId: variance > 0 ? count.locationId : null,
      qty: Math.abs(variance),
      jobId: null,
      transferId: null,
      countId: count.id,
      purchaseOrderId: null,
      actorName: count.countedByName || "Ops",
      note:
        opts?.note ||
        count.note ||
        `Cycle count variance (counted ${line.countedQty})`,
      shortageReason: "",
      createdAt: nowIso(),
    });
  }

  const updated: InventoryCount = {
    ...count,
    status: "posted",
    note: opts?.note ?? count.note,
    postedAt: nowIso(),
    updatedAt: nowIso(),
  };

  const next: InventoryState = {
    ...state,
    balances,
    movements: [...movements, ...state.movements],
    counts: state.counts.map((c) => (c.id === countId ? updated : c)),
  };
  writeLocal(next);
  queuePersistRemote(next, { movements, counts: [updated] });
  return { ok: true, state: next };
}

export type ConsumePartLine = {
  itemId: string;
  qty: number;
  shortageReason?: string;
  movementId?: string;
};

export type ConsumeOnJobResult =
  | {
      ok: true;
      state: InventoryState;
      movementIds: string[];
    }
  | { ok: false; reason: string };

/**
 * Consume parts from a location (usually tech truck) onto a job.
 * Shortage requires an explicit reason — never silent negative.
 */
export function consumePartsOnJob(opts: {
  jobId: string;
  locationId: string;
  lines: ConsumePartLine[];
  actorName?: string;
}): ConsumeOnJobResult {
  const state = readLocal();
  if (!opts.lines.length) {
    return { ok: false, reason: "Pick at least one part" };
  }
  const locRow = state.locations.find((l) => l.id === opts.locationId);
  if (!locRow) return { ok: false, reason: "Location not found" };
  const ws = getWorkspaceState();
  if (
    isFieldTech(ws.membershipRole) &&
    ws.userId &&
    truckForPartsUse(state, null)?.id !== opts.locationId
  ) {
    return { ok: false, reason: "You can only use parts from your own stock" };
  }

  let balances = [...state.balances];
  const movements: InventoryMovement[] = [];
  const movementIds: string[] = [];

  for (const line of opts.lines) {
    if (line.qty <= 0) {
      return { ok: false, reason: "Qty must be positive" };
    }
    const itemRow = state.items.find((i) => i.id === line.itemId);
    if (!itemRow) {
      return { ok: false, reason: `Item ${line.itemId} not found` };
    }
    const movementId = line.movementId || createInventoryId("mov");
    const already = state.movements.find((row) => row.id === movementId);
    if (already && !refusedMovementIds.has(movementId)) {
      movementIds.push(movementId);
      continue;
    }
    const available = qtyAt({ ...state, balances }, opts.locationId, line.itemId);
    if (available < line.qty && !line.shortageReason?.trim()) {
      return {
        ok: false,
        reason: `Shortage on ${itemRow.sku}: ${stockLocationLabel(locRow)} has ${available}, need ${line.qty}. Enter a shortage reason to override.`,
      };
    }
    balances = applyDelta(balances, opts.locationId, line.itemId, -line.qty);
    refusedMovementIds.delete(movementId);
    movementIds.push(movementId);
    movements.push({
      id: movementId,
      movementType: "consume",
      itemId: line.itemId,
      fromLocationId: opts.locationId,
      toLocationId: null,
      qty: line.qty,
      jobId: opts.jobId,
      transferId: null,
      countId: null,
      purchaseOrderId: null,
      actorName: opts.actorName || "Tech",
      note: "Consumed on job complete",
      shortageReason:
        available < line.qty ? (line.shortageReason || "").trim() : "",
      createdAt: nowIso(),
    });
  }

  const next: InventoryState = {
    ...state,
    balances,
    movements: [...movements, ...state.movements],
  };
  writeLocal(next);
  if (movements.length) queuePersistRemote(next, { movements });
  return { ok: true, state: next, movementIds };
}

/**
 * Wait until the parts just used are saved. Complete must not finish while
 * that save is still in flight, or the office bills from a database that
 * does not have the use yet. Offline, the uses stay queued and Complete
 * can finish; they save when the tech is back online.
 */
export async function waitForPartsSave(
  jobId: string,
  movementIds: string[] = [],
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  if (offline) {
    return { ok: true };
  }
  for (let tries = 0; tries < 160; tries += 1) {
    if (persistInFlight === 0) {
      if (readInventoryPatches().length) {
        await replayInventoryPatches().catch(() => undefined);
      }
      if (movementIds.some((id) => refusedMovementIds.has(id))) {
        return {
          ok: false,
          reason:
            getRefusedPartsMessage(jobId) ||
            "Parts didn't save. Try completing again.",
        };
      }
      if (persistInFlight === 0 && readInventoryPatches().length === 0) {
        return { ok: true };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return {
    ok: false,
    reason: getInventorySyncError() || "Parts didn't save. Try completing again.",
  };
}

/**
 * Parts used on a job, read fresh: the office may have had stock open since
 * before the tech used them. Includes uses still waiting to sync from this
 * browser. Throws when they can't be loaded.
 */
export async function loadPartsUsedOnJob(jobId: string): Promise<{
  movements: InventoryMovement[];
  items: InventoryItem[];
}> {
  const local = readLocal();
  const isUse = (m: InventoryMovement) =>
    (m.movementType === "consume" ||
      (m.movementType === "adjust" && m.id.startsWith("putback-"))) &&
    m.jobId === jobId;
  const { orgId } = getWorkspaceState();
  if (!orgId || !isSupabaseConfigured()) {
    return { movements: local.movements.filter(isUse), items: local.items };
  }
  const sb = workspaceClient();
  const { data, error } = await sb
    .from("inventory_movements")
    .select("*")
    .eq("organization_id", orgId)
    .in("movement_type", ["consume", "adjust"])
    .eq("job_id", jobId);
  if (error) throw new Error(error.message);
  const saved = (data ?? [])
    .map((row) => movementFromRow(row as Row))
    .filter(isUse);
  const savedIds = new Set(saved.map((m) => m.id));
  const movements = [
    ...saved,
    ...local.movements.filter((m) => isUse(m) && !savedIds.has(m.id)),
  ];
  const missing = [...new Set(movements.map((m) => m.itemId))].filter(
    (id) => !local.items.some((i) => i.id === id),
  );
  if (!missing.length) return { movements, items: local.items };
  const parts = await sb
    .from(readTable("inventory_items", getWorkspaceState().membershipRole))
    .select("*")
    .eq("organization_id", orgId)
    .in("id", missing);
  if (parts.error) throw new Error(parts.error.message);
  return {
    movements,
    items: [
      ...local.items,
      ...(parts.data ?? []).map((row) => itemFromRow(row as Row)),
    ],
  };
}

/**
 * Save one part and wait for the database. Screens call savePart in
 * item-catalog, which saves the part's price with it.
 */
export async function saveItem(
  partial: Partial<InventoryItem>,
): Promise<{ ok: true; item: InventoryItem } | { ok: false; reason: string }> {
  const state = readLocal();
  const existing = partial.id
    ? state.items.find((i) => i.id === partial.id)
    : undefined;
  const sku = (partial.sku ?? existing?.sku ?? "").trim();
  const name = (partial.name ?? existing?.name ?? "").trim();
  if (!sku || !name) return { ok: false, reason: "SKU and name required" };
  if (
    state.items.some(
      (i) => i.sku.toLowerCase() === sku.toLowerCase() && i.id !== existing?.id,
    )
  ) {
    return { ok: false, reason: "SKU already exists" };
  }

  const row = normalizeItem({
    ...existing,
    ...partial,
    id: existing?.id ?? createInventoryId("item"),
    sku,
    name,
    updatedAt: nowIso(),
  });
  if (officeOffline()) return { ok: false, reason: "Part didn't save" };
  try {
    if (existing) {
      const fields: Record<string, unknown> = {};
      if (partial.sku !== undefined && sku !== existing.sku) fields.sku = sku;
      if (partial.name !== undefined && name !== existing.name) fields.name = name;
      if (partial.category !== undefined && row.category !== existing.category) {
        fields.category = row.category;
      }
      if (partial.reorderAt !== undefined && row.reorderAt !== existing.reorderAt) {
        fields.reorder_at = row.reorderAt;
      }
      if (partial.costCents !== undefined && row.costCents !== existing.costCents) {
        fields.cost_cents = row.costCents;
      }
      if (
        partial.lastCostCents !== undefined &&
        row.lastCostCents !== existing.lastCostCents
      ) {
        fields.last_cost_cents = row.lastCostCents;
      }
      if (partial.supplierId !== undefined && row.supplierId !== existing.supplierId) {
        fields.supplier_id = row.supplierId;
      }
      if (
        partial.supplierSku !== undefined &&
        row.supplierSku !== existing.supplierSku
      ) {
        fields.supplier_sku = row.supplierSku;
      }
      if (partial.barcode !== undefined && row.barcode !== existing.barcode) {
        fields.barcode = row.barcode;
      }
      if (partial.active !== undefined && row.active !== existing.active) {
        fields.active = row.active;
      }
      if (Object.keys(fields).length) {
        await persistRemote(state, {
          itemFieldUpdates: [{ id: row.id, fields }],
        });
      }
    } else {
      await persistRemote(state, { items: [row] });
    }
  } catch (err) {
    const message = (err as { message?: unknown } | null)?.message;
    return {
      ok: false,
      reason:
        typeof message === "string" && message ? message : "Part didn't save",
    };
  }
  const latest = readLocal();
  const saved = existing
    ? normalizeItem({
        ...existing,
        ...Object.fromEntries(
          Object.entries(partial).filter(([, value]) => value !== undefined),
        ),
        id: existing.id,
        sku,
        name,
        updatedAt: nowIso(),
      })
    : row;
  writeLocal({
    ...latest,
    items: existing
      ? latest.items.map((i) => (i.id === saved.id ? saved : i))
      : [saved, ...latest.items],
  });
  if (existing && partial.name !== undefined && name !== existing.name) {
    const { renameLinkedPriceBookItem } = await import("@/lib/price-book");
    await renameLinkedPriceBookItem(saved.id, saved.name);
  }
  return { ok: true, item: saved };
}

export async function archiveInventoryItem(
  itemId: string,
): Promise<{ ok: true; item: InventoryItem } | { ok: false; reason: string }> {
  const state = readLocal();
  const item = state.items.find((row) => row.id === itemId);
  if (!item) return { ok: false, reason: "Part not found" };
  if (totalQty(state, itemId) > 0) {
    return { ok: false, reason: "This part still has stock. Move or use it first." };
  }
  const saved = await saveItem({ id: itemId, active: false });
  if (!saved.ok) return saved;
  const { setLinkedPriceBookArchived } = await import("@/lib/price-book");
  const book = await setLinkedPriceBookArchived(itemId, true);
  if (!book.ok) return { ok: false, reason: book.reason };
  return saved;
}

export async function restoreInventoryItem(
  itemId: string,
): Promise<{ ok: true; item: InventoryItem } | { ok: false; reason: string }> {
  const saved = await saveItem({ id: itemId, active: true });
  if (!saved.ok) return saved;
  const { setLinkedPriceBookArchived } = await import("@/lib/price-book");
  const book = await setLinkedPriceBookArchived(itemId, false);
  if (!book.ok) return { ok: false, reason: book.reason };
  return saved;
}

export function upsertSupplier(
  partial: Partial<InventorySupplier> & { name: string; id?: string },
): MutationResult {
  const state = readLocal();
  const name = partial.name.trim();
  if (!name) return { ok: false, reason: "Supplier name required" };
  const existing = partial.id
    ? state.suppliers.find((s) => s.id === partial.id)
    : undefined;
  const row: InventorySupplier = {
    id: existing?.id ?? createInventoryId("sup"),
    name,
    accountCode: partial.accountCode ?? existing?.accountCode ?? "",
    phone: partial.phone ?? existing?.phone ?? "",
    email: partial.email ?? existing?.email ?? "",
    notes: partial.notes ?? existing?.notes ?? "",
    active: partial.active ?? existing?.active ?? true,
    createdAt: existing?.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };
  const next: InventoryState = {
    ...state,
    suppliers: existing
      ? state.suppliers.map((s) => (s.id === row.id ? row : s))
      : [row, ...state.suppliers],
  };
  writeLocal(next);
  queuePersistRemote(next, { suppliers: [row] });
  return { ok: true, state: next };
}

export async function saveSupplier(
  partial: Partial<InventorySupplier> & { name: string; id?: string },
): Promise<
  | { ok: true; supplier: InventorySupplier }
  | { ok: false; reason: string }
> {
  const state = readLocal();
  const name = partial.name.trim();
  if (!name) return { ok: false, reason: "Supplier name required" };
  const existing = partial.id
    ? state.suppliers.find((s) => s.id === partial.id)
    : undefined;
  const row: InventorySupplier = {
    id: existing?.id ?? createInventoryId("sup"),
    name,
    accountCode: partial.accountCode ?? existing?.accountCode ?? "",
    phone: partial.phone ?? existing?.phone ?? "",
    email: partial.email ?? existing?.email ?? "",
    notes: partial.notes ?? existing?.notes ?? "",
    active: partial.active ?? existing?.active ?? true,
    createdAt: existing?.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };
  const saved = await persistOfficeSave({ suppliers: [row] });
  if (!saved.ok) return saved;
  const latest = readLocal();
  writeLocal({
    ...latest,
    suppliers: existing
      ? latest.suppliers.map((s) => (s.id === row.id ? row : s))
      : [row, ...latest.suppliers],
  });
  return { ok: true, supplier: row };
}

export async function saveWarehouseLocation(
  name: string,
): Promise<{ ok: true; location: InventoryLocation } | { ok: false; reason: string }> {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, reason: "Warehouse name required" };
  const state = readLocal();
  const existing = warehouseLocation(state);
  const stamp = nowIso();
  const location: InventoryLocation = existing
    ? { ...existing, name: trimmed, updatedAt: stamp }
    : {
        id: createInventoryId("loc"),
        locationType: "warehouse",
        name: trimmed,
        techMemberId: null,
        active: true,
        createdAt: stamp,
        updatedAt: stamp,
      };
  const saved = await persistOfficeSave({
    locations: [location],
    locationInsert: !existing,
  });
  if (!saved.ok) return saved;
  const latest = readLocal();
  writeLocal({
    ...latest,
    locations: existing
      ? latest.locations.map((row) => (row.id === location.id ? location : row))
      : [location, ...latest.locations],
  });
  return { ok: true, location };
}

async function assignableMembers(): Promise<
  Array<{ id: string; fullName: string }>
> {
  const ws = getWorkspaceState();
  const local = ws.members
    .filter((member) => member.status === "active" || member.status === "pending")
    .map((member) => ({ id: member.id, fullName: member.fullName }));
  if (!ws.orgId || !isSupabaseConfigured()) return local;
  const { data, error } = await workspaceClient()
    .from("team_members_visible")
    .select("id, full_name, status")
    .eq("organization_id", ws.orgId);
  if (error || !data) return local;
  return (data as Row[])
    .filter((row) => row.status === "active" || row.status === "pending")
    .map((row) => ({
      id: String(row.id),
      fullName: String(row.full_name ?? ""),
    }));
}

export async function ensureTechStockLocations(): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured() || !isOfficeOrAbove(ws.membershipRole)) {
    return;
  }
  if (!isInventoryHydratedForOrg(ws.orgId)) return;
  const sb = workspaceClient();
  const { data, error } = await sb
    .from("inventory_locations")
    .select("*")
    .eq("organization_id", ws.orgId);
  if (error || !data) return;
  const rows = data as Row[];
  const have = new Set(
    rows
      .filter(
        (row) =>
          row.location_type === "truck" &&
          row.active !== false &&
          row.tech_member_id,
      )
      .map((row) => String(row.tech_member_id)),
  );
  const created: InventoryLocation[] = [];
  for (const member of await assignableMembers()) {
    if (have.has(member.id)) continue;
    const stamp = nowIso();
    const location: InventoryLocation = {
      id: techStockLocationId(member.id),
      locationType: "truck",
      name: member.fullName || "Stock",
      techMemberId: member.id,
      active: true,
      createdAt: stamp,
      updatedAt: stamp,
    };
    const inserted = await sb
      .from("inventory_locations")
      .insert(locationToRow(location, ws.orgId));
    if (inserted.error && !isDuplicateWrite(inserted.error)) continue;
    have.add(member.id);
    created.push(location);
    finishedStockSaves += 1;
  }
  if (!created.length) return;
  const latest = readLocal();
  const ids = new Set(latest.locations.map((row) => row.id));
  writeLocal({
    ...latest,
    locations: [
      ...latest.locations,
      ...created.filter((row) => !ids.has(row.id)),
    ],
  });
}

function applyMovementsLocally(movements: InventoryMovement[]) {
  const latest = readLocal();
  const known = new Set(latest.movements.map((row) => row.id));
  let balances = latest.balances;
  const added: InventoryMovement[] = [];
  for (const movement of movements) {
    if (known.has(movement.id)) continue;
    known.add(movement.id);
    added.push(movement);
    if (movement.fromLocationId) {
      balances = applyDelta(
        balances,
        movement.fromLocationId,
        movement.itemId,
        -movement.qty,
      );
    }
    if (movement.toLocationId) {
      balances = applyDelta(
        balances,
        movement.toLocationId,
        movement.itemId,
        movement.qty,
      );
    }
  }
  writeLocal({
    ...latest,
    balances,
    movements: [...added, ...latest.movements],
  });
}

export async function saveStockMovements(
  movements: InventoryMovement[],
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!movements.length) return { ok: true };
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) {
    if (officeOffline()) {
      return { ok: false, reason: "Didn't save. Check your connection." };
    }
    applyMovementsLocally(movements);
    return { ok: true };
  }
  const saved = await persistOfficeSave({ movements });
  if (!saved.ok) return saved;
  const latest = readLocal();
  const known = new Set(latest.movements.map((row) => row.id));
  writeLocal({
    ...latest,
    movements: [
      ...movements.filter((row) => !known.has(row.id)),
      ...latest.movements,
    ],
  });
  return { ok: true };
}

export async function putBackJobPart(opts: {
  jobId: string;
  movementId: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const state = readLocal();
  let used = state.movements.find(
    (row) =>
      row.id === opts.movementId &&
      row.movementType === "consume" &&
      row.jobId === opts.jobId,
  );
  if (!used) {
    const { orgId } = getWorkspaceState();
    if (orgId && isSupabaseConfigured()) {
      const { data } = await workspaceClient()
        .from("inventory_movements")
        .select("*")
        .eq("organization_id", orgId)
        .eq("id", opts.movementId)
        .eq("job_id", opts.jobId)
        .eq("movement_type", "consume")
        .maybeSingle();
      if (data) used = movementFromRow(data as Row);
    }
  }
  if (!used) return { ok: false, reason: "Part use not found" };
  const locationId = used.fromLocationId;
  if (!locationId) return { ok: false, reason: "Original location missing" };
  const movement: InventoryMovement = {
    id: `putback-${used.id}`,
    movementType: "adjust",
    itemId: used.itemId,
    fromLocationId: null,
    toLocationId: locationId,
    qty: used.qty,
    jobId: opts.jobId,
    transferId: null,
    countId: null,
    purchaseOrderId: null,
    actorName: "Ops",
    note: "Not used, put back",
    shortageReason: "",
    createdAt: nowIso(),
  };
  return saveStockMovements([movement]);
}

function nextPoNumber(state: InventoryState): string {
  const nums = state.purchaseOrders
    .map((p) => {
      const m = /^PO-(\d+)$/i.exec(p.poNumber.trim());
      return m ? Number(m[1]) : 0;
    })
    .filter((n) => n > 0);
  const next = (nums.length ? Math.max(...nums) : 1040) + 1;
  return `PO-${next}`;
}

export async function createPurchaseOrder(opts: {
  supplierId: string | null;
  locationId: string;
  lines: Omit<PurchaseOrderLine, "qtyReceived">[];
  note?: string;
  expectedAt?: string | null;
  poNumber?: string;
  createdByName?: string;
  markOrdered?: boolean;
}): Promise<MutationResult> {
  const state = readLocal();
  const loc = state.locations.find((l) => l.id === opts.locationId);
  if (!loc) return { ok: false, reason: "Receive location not found" };
  const lines: PurchaseOrderLine[] = opts.lines
    .filter((l) => l.qtyOrdered > 0)
    .map((l) => ({
      itemId: l.itemId,
      qtyOrdered: l.qtyOrdered,
      qtyReceived: 0,
      unitCostCents: Math.max(0, Math.round(l.unitCostCents || 0)),
      supplierSku: (l.supplierSku || "").trim(),
    }));
  if (!lines.length) return { ok: false, reason: "Add at least one line" };
  for (const line of lines) {
    if (!state.items.some((i) => i.id === line.itemId)) {
      return { ok: false, reason: `Unknown item ${line.itemId}` };
    }
  }
  let poNumber = (opts.poNumber || nextPoNumber(state)).trim();
  if (
    !opts.poNumber &&
    state.purchaseOrders.some(
      (p) => p.poNumber.toLowerCase() === poNumber.toLowerCase(),
    )
  ) {
    poNumber = nextPoNumber(state);
  } else if (
    opts.poNumber &&
    state.purchaseOrders.some(
      (p) => p.poNumber.toLowerCase() === poNumber.toLowerCase(),
    )
  ) {
    return { ok: false, reason: "PO number already exists" };
  }
  const stamp = nowIso();
  const ordered = Boolean(opts.markOrdered);
  const po: InventoryPurchaseOrder = {
    id: createInventoryId("po"),
    poNumber,
    supplierId: opts.supplierId,
    status: ordered ? "ordered" : "draft",
    locationId: opts.locationId,
    lines,
    note: opts.note || "",
    expectedAt: opts.expectedAt ?? null,
    orderedAt: ordered ? stamp : null,
    receivedAt: null,
    createdByName: opts.createdByName || "Ops",
    receivedByName: "",
    createdAt: stamp,
    updatedAt: stamp,
  };

  const rememberOrder = (row: InventoryPurchaseOrder) => {
    const latest = readLocal();
    writeLocal({
      ...latest,
      purchaseOrders: [
        row,
        ...latest.purchaseOrders.filter((existing) => existing.id !== row.id),
      ],
    });
  };

  const saveOnce = async (row: InventoryPurchaseOrder) => {
    await persistRemote(readLocal(), { purchaseOrders: [row] });
    rememberOrder(row);
  };

  const shopNumbers = async () => {
    const ws = getWorkspaceState();
    if (!ws.orgId || !isSupabaseConfigured()) {
      return readLocal().purchaseOrders.map((row) => row.poNumber);
    }
    const { data, error } = await workspaceClient()
      .from("inventory_purchase_orders")
      .select("po_number")
      .eq("organization_id", ws.orgId);
    if (error) throw error;
    return ((data ?? []) as Array<{ po_number?: string }>).map((row) =>
      String(row.po_number ?? ""),
    );
  };

  try {
    await saveOnce(po);
    return { ok: true, state: readLocal() };
  } catch (err) {
    if (!isDuplicateWrite(err as { message?: string; code?: string })) {
      return { ok: false, reason: "Order didn't save" };
    }
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    let numbers: string[];
    try {
      numbers = await shopNumbers();
    } catch {
      return { ok: false, reason: "Order didn't save" };
    }
    const retryNumber = nextPoNumber({
      ...readLocal(),
      purchaseOrders: numbers.map((poNumber) => ({ poNumber }) as InventoryPurchaseOrder),
    });
    const retry = { ...po, poNumber: retryNumber, updatedAt: nowIso() };
    try {
      await saveOnce(retry);
      return { ok: true, state: readLocal() };
    } catch (err) {
      if (!isDuplicateWrite(err as { message?: string; code?: string })) {
        return { ok: false, reason: "Order didn't save" };
      }
    }
  }
  return { ok: false, reason: "That order number is already used. Try again." };
}

export function markPurchaseOrderOrdered(
  poId: string,
  opts?: { expectedAt?: string | null },
): MutationResult {
  const state = readLocal();
  const po = state.purchaseOrders.find((p) => p.id === poId);
  if (!po) return { ok: false, reason: "PO not found" };
  if (po.status !== "draft") {
    return { ok: false, reason: "Only draft POs can be marked ordered" };
  }
  const stamp = nowIso();
  const updated: InventoryPurchaseOrder = {
    ...po,
    status: "ordered",
    orderedAt: stamp,
    expectedAt:
      opts?.expectedAt !== undefined ? opts.expectedAt : po.expectedAt,
    updatedAt: stamp,
  };
  const next: InventoryState = {
    ...state,
    purchaseOrders: state.purchaseOrders.map((p) =>
      p.id === poId ? updated : p,
    ),
  };
  writeLocal(next);
  queuePersistRemote(next, { purchaseOrders: [updated] });
  return { ok: true, state: next };
}

export function cancelPurchaseOrder(poId: string): MutationResult {
  const state = readLocal();
  const po = state.purchaseOrders.find((p) => p.id === poId);
  if (!po) return { ok: false, reason: "PO not found" };
  if (po.status === "received" || po.status === "cancelled") {
    return { ok: false, reason: "PO cannot be cancelled" };
  }
  if (po.lines.some((l) => l.qtyReceived > 0)) {
    return {
      ok: false,
      reason: "Cancel blocked — some lines already received",
    };
  }
  const updated: InventoryPurchaseOrder = {
    ...po,
    status: "cancelled",
    updatedAt: nowIso(),
  };
  const next: InventoryState = {
    ...state,
    purchaseOrders: state.purchaseOrders.map((p) =>
      p.id === poId ? updated : p,
    ),
  };
  writeLocal(next);
  queuePersistRemote(next, { purchaseOrders: [updated] });
  return { ok: true, state: next };
}

export type PoReceiveLineInput = {
  itemId: string;
  qty: number;
  unitCostCents: number;
  supplierSku?: string;
};

/**
 * Receive against an open PO (ordered / partial). Updates warehouse balances,
 * ledger, line qtyReceived, and item cost / last-cost / supplier SKU.
 */
export function receivePurchaseOrder(opts: {
  poId: string;
  lines: PoReceiveLineInput[];
  actorName?: string;
  note?: string;
}): MutationResult {
  const state = readLocal();
  const po = state.purchaseOrders.find((p) => p.id === opts.poId);
  if (!po) return { ok: false, reason: "PO not found" };
  if (po.status !== "ordered" && po.status !== "partial") {
    return { ok: false, reason: "PO is not open for receive" };
  }
  const receiveLines = opts.lines.filter((l) => l.qty > 0);
  if (!receiveLines.length) {
    return { ok: false, reason: "Enter qty to receive on at least one line" };
  }

  let balances = [...state.balances];
  const items = [...state.items];
  const movements: InventoryMovement[] = [];
  const itemCosts: InventoryItemCost[] = [];
  const stamp = nowIso();
  const lineMap = new Map(po.lines.map((l) => [l.itemId, { ...l }]));

  for (const input of receiveLines) {
    const line = lineMap.get(input.itemId);
    if (!line) {
      return { ok: false, reason: `Item ${input.itemId} is not on this PO` };
    }
    const remaining = line.qtyOrdered - line.qtyReceived;
    if (input.qty > remaining) {
      const itemRow = state.items.find((i) => i.id === input.itemId);
      return {
        ok: false,
        reason: `Cannot receive ${input.qty} of ${itemRow?.sku || input.itemId} — ${remaining} remaining`,
      };
    }
    if (input.unitCostCents < 0) {
      return { ok: false, reason: "Unit cost cannot be negative" };
    }
    const itemIdx = items.findIndex((i) => i.id === input.itemId);
    if (itemIdx < 0) {
      return { ok: false, reason: `Item ${input.itemId} not found` };
    }
    const supplierSku =
      (input.supplierSku ?? line.supplierSku).trim() ||
      items[itemIdx].supplierSku;

    balances = applyDelta(balances, po.locationId, input.itemId, input.qty);
    line.qtyReceived += input.qty;
    line.unitCostCents = Math.round(input.unitCostCents);
    if (supplierSku) line.supplierSku = supplierSku;
    lineMap.set(input.itemId, line);

    items[itemIdx] = {
      ...items[itemIdx],
      costCents: line.unitCostCents,
      lastCostCents: line.unitCostCents,
      lastReceivedAt: stamp,
      supplierId: po.supplierId ?? items[itemIdx].supplierId,
      supplierSku,
      updatedAt: stamp,
    };
    itemCosts.push({
      itemId: input.itemId,
      costCents: line.unitCostCents,
      lastCostCents: line.unitCostCents,
      lastReceivedAt: stamp,
      supplierId: po.supplierId ?? items[itemIdx].supplierId,
      supplierSku,
    });

    movements.push({
      id: createInventoryId("mov"),
      movementType: "receive",
      itemId: input.itemId,
      fromLocationId: null,
      toLocationId: po.locationId,
      qty: input.qty,
      jobId: null,
      transferId: null,
      countId: null,
      purchaseOrderId: po.id,
      actorName: opts.actorName || "Ops",
      // Techs read this note. The cost stays on the purchase order.
      note: opts.note?.trim() || `PO ${po.poNumber} received`,
      shortageReason: "",
      createdAt: stamp,
    });
  }

  const nextLines = po.lines.map((l) => lineMap.get(l.itemId) ?? l);
  const allReceived = nextLines.every((l) => l.qtyReceived >= l.qtyOrdered);
  const anyReceived = nextLines.some((l) => l.qtyReceived > 0);
  const updated: InventoryPurchaseOrder = {
    ...po,
    lines: nextLines,
    status: allReceived ? "received" : anyReceived ? "partial" : po.status,
    receivedAt: allReceived ? stamp : po.receivedAt,
    receivedByName: opts.actorName || "Ops",
    updatedAt: stamp,
  };

  const next: InventoryState = {
    ...state,
    items,
    balances,
    movements: [...movements, ...state.movements],
    purchaseOrders: state.purchaseOrders.map((p) =>
      p.id === po.id ? updated : p,
    ),
  };
  writeLocal(next);
  queuePersistRemote(next, {
    movements,
    purchaseOrders: [updated],
    itemCosts,
  });
  return { ok: true, state: next };
}

export function supplierById(
  state: InventoryState,
  id: string | null | undefined,
): InventorySupplier | undefined {
  if (!id) return undefined;
  return state.suppliers.find((s) => s.id === id);
}

export function openPurchaseOrders(
  state: InventoryState,
): InventoryPurchaseOrder[] {
  return state.purchaseOrders.filter(
    (p) => p.status === "draft" || p.status === "ordered" || p.status === "partial",
  );
}

export function purchaseOrderOpenQty(po: InventoryPurchaseOrder): {
  ordered: number;
  received: number;
  remaining: number;
} {
  const ordered = po.lines.reduce((sum, l) => sum + l.qtyOrdered, 0);
  const received = po.lines.reduce((sum, l) => sum + l.qtyReceived, 0);
  return { ordered, received, remaining: ordered - received };
}

export function poStatusLabel(status: PurchaseOrderStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "ordered":
      return "Ordered";
    case "partial":
      return "Partial";
    case "received":
      return "Received";
    case "cancelled":
      return "Cancelled";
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
function bool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function locationFromRow(row: Row): InventoryLocation {
  const type = row.location_type;
  return {
    id: str(row.id),
    locationType:
      type === "truck" || type === "online" || type === "warehouse"
        ? type
        : "warehouse",
    name: str(row.name),
    techMemberId: row.tech_member_id ? str(row.tech_member_id) : null,
    active: bool(row.active, true),
    createdAt: str(row.created_at, nowIso()),
    updatedAt: str(row.updated_at, nowIso()),
  };
}

function itemFromRow(row: Row): InventoryItem {
  const costCents = num(row.cost_cents);
  return {
    id: str(row.id),
    sku: str(row.sku),
    name: str(row.name),
    unit: "ea",
    category: str(row.category),
    costCents,
    reorderAt: num(row.reorder_at),
    supplierId: row.supplier_id ? str(row.supplier_id) : null,
    supplierSku: str(row.supplier_sku),
    barcode: str(row.barcode),
    lastCostCents: num(row.last_cost_cents, costCents),
    lastReceivedAt: row.last_received_at ? str(row.last_received_at) : null,
    active: bool(row.active, true),
    createdAt: str(row.created_at, nowIso()),
    updatedAt: str(row.updated_at, nowIso()),
  };
}

function supplierFromRow(row: Row): InventorySupplier {
  return {
    id: str(row.id),
    name: str(row.name),
    accountCode: str(row.account_code),
    phone: str(row.phone),
    email: str(row.email),
    notes: str(row.notes),
    active: bool(row.active, true),
    createdAt: str(row.created_at, nowIso()),
    updatedAt: str(row.updated_at, nowIso()),
  };
}

function purchaseOrderFromRow(row: Row): InventoryPurchaseOrder {
  const status = str(row.status);
  const linesRaw = Array.isArray(row.lines) ? row.lines : [];
  return {
    id: str(row.id),
    poNumber: str(row.po_number),
    supplierId: row.supplier_id ? str(row.supplier_id) : null,
    status: (
      ["draft", "ordered", "partial", "received", "cancelled"] as PurchaseOrderStatus[]
    ).includes(status as PurchaseOrderStatus)
      ? (status as PurchaseOrderStatus)
      : "draft",
    locationId: str(row.location_id),
    lines: linesRaw.map((line) => {
      const l = line as Row;
      return {
        itemId: str(l.itemId ?? l.item_id),
        qtyOrdered: num(l.qtyOrdered ?? l.qty_ordered),
        qtyReceived: num(l.qtyReceived ?? l.qty_received),
        unitCostCents: num(l.unitCostCents ?? l.unit_cost_cents),
        supplierSku: str(l.supplierSku ?? l.supplier_sku),
      };
    }),
    note: str(row.note),
    expectedAt: row.expected_at ? str(row.expected_at) : null,
    orderedAt: row.ordered_at ? str(row.ordered_at) : null,
    receivedAt: row.received_at ? str(row.received_at) : null,
    createdByName: str(row.created_by_name),
    receivedByName: str(row.received_by_name),
    createdAt: str(row.created_at, nowIso()),
    updatedAt: str(row.updated_at, nowIso()),
  };
}

function locationToRow(l: InventoryLocation, orgId: string): Row {
  return {
    id: l.id,
    organization_id: orgId,
    location_type: l.locationType,
    name: l.name,
    tech_member_id: l.techMemberId,
    active: l.active,
  };
}

function itemToRow(i: InventoryItem, orgId: string): Row {
  return {
    id: i.id,
    organization_id: orgId,
    sku: i.sku,
    name: i.name,
    unit: i.unit,
    category: i.category,
    cost_cents: i.costCents,
    reorder_at: i.reorderAt,
    supplier_id: i.supplierId,
    supplier_sku: i.supplierSku,
    barcode: i.barcode,
    last_cost_cents: i.lastCostCents,
    last_received_at: i.lastReceivedAt,
    active: i.active,
  };
}

function supplierToRow(s: InventorySupplier, orgId: string): Row {
  return {
    id: s.id,
    organization_id: orgId,
    name: s.name,
    account_code: s.accountCode,
    phone: s.phone,
    email: s.email,
    notes: s.notes,
    active: s.active,
  };
}

function purchaseOrderToRow(p: InventoryPurchaseOrder, orgId: string): Row {
  return {
    id: p.id,
    organization_id: orgId,
    po_number: p.poNumber,
    supplier_id: p.supplierId,
    status: p.status,
    location_id: p.locationId,
    lines: p.lines,
    note: p.note,
    expected_at: p.expectedAt,
    ordered_at: p.orderedAt,
    received_at: p.receivedAt,
    created_by_name: p.createdByName,
    received_by_name: p.receivedByName,
  };
}

function balanceToRow(b: InventoryBalance, orgId: string): Row {
  return {
    organization_id: orgId,
    location_id: b.locationId,
    item_id: b.itemId,
    qty: b.qty,
  };
}

function movementToRow(m: InventoryMovement, orgId: string): Row {
  return {
    id: m.id,
    organization_id: orgId,
    movement_type: m.movementType,
    item_id: m.itemId,
    from_location_id: m.fromLocationId,
    to_location_id: m.toLocationId,
    qty: m.qty,
    job_id: m.jobId,
    transfer_id: m.transferId,
    count_id: m.countId,
    purchase_order_id: m.purchaseOrderId,
    actor_name: m.actorName,
    note: m.note,
    shortage_reason: m.shortageReason,
    created_at: m.createdAt,
  };
}

function transferToRow(t: InventoryTransfer, orgId: string): Row {
  return {
    id: t.id,
    organization_id: orgId,
    status: t.status,
    from_location_id: t.fromLocationId,
    to_location_id: t.toLocationId,
    lines: t.lines,
    note: t.note,
    requested_by_name: t.requestedByName,
    fulfilled_by_name: t.fulfilledByName,
    requested_at: t.requestedAt,
    fulfilled_at: t.fulfilledAt,
  };
}

function countToRow(c: InventoryCount, orgId: string): Row {
  return {
    id: c.id,
    organization_id: orgId,
    location_id: c.locationId,
    status: c.status,
    lines: c.lines,
    note: c.note,
    counted_by_name: c.countedByName,
    posted_at: c.postedAt,
  };
}

function movementFromRow(row: Row): InventoryMovement {
  const mt = str(row.movement_type);
  return {
    id: str(row.id),
    movementType: (
      [
        "receive",
        "transfer",
        "adjust",
        "consume",
        "count_variance",
      ] as MovementType[]
    ).includes(mt as MovementType)
      ? (mt as MovementType)
      : "adjust",
    itemId: str(row.item_id),
    fromLocationId: row.from_location_id ? str(row.from_location_id) : null,
    toLocationId: row.to_location_id ? str(row.to_location_id) : null,
    qty: num(row.qty),
    jobId: row.job_id ? str(row.job_id) : null,
    transferId: row.transfer_id ? str(row.transfer_id) : null,
    countId: row.count_id ? str(row.count_id) : null,
    purchaseOrderId: row.purchase_order_id
      ? str(row.purchase_order_id)
      : null,
    actorName: str(row.actor_name),
    note: str(row.note),
    shortageReason: str(row.shortage_reason),
    createdAt: str(row.created_at, nowIso()),
  };
}

let finishedStockSaves = 0;

async function loadRemote(orgId: string): Promise<InventoryState | null> {
  let loaded: InventoryState | null = null;
  for (let extra = 0; extra <= 3; extra += 1) {
    const started = finishedStockSaves;
    loaded = await readRemoteInventory(orgId);
    if (finishedStockSaves === started) return loaded;
  }
  return loaded;
}

async function readRemoteInventory(orgId: string): Promise<InventoryState | null> {
  if (!isSupabaseConfigured()) return null;
  const sb = workspaceClient();
  const [
    locRes,
    itemRes,
    balRes,
    movRes,
    xferRes,
    cntRes,
    supRes,
    poRes,
  ] = await Promise.all([
    sb.from("inventory_locations").select("*").eq("organization_id", orgId),
    sb
      .from(readTable("inventory_items", getWorkspaceState().membershipRole))
      .select("*")
      .eq("organization_id", orgId),
    sb.from("inventory_balances").select("*").eq("organization_id", orgId),
    sb
      .from("inventory_movements")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(500),
    sb
      .from("inventory_transfers")
      .select("*")
      .eq("organization_id", orgId)
      .order("requested_at", { ascending: false }),
    sb
      .from("inventory_counts")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    sb.from("inventory_suppliers").select("*").eq("organization_id", orgId),
    sb
      .from("inventory_purchase_orders")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
  ]);

  const firstError =
    locRes.error ||
    itemRes.error ||
    balRes.error ||
    movRes.error ||
    xferRes.error ||
    cntRes.error ||
    supRes.error ||
    poRes.error;
  if (firstError) {
    throw firstError;
  }

  if (!(locRes.data?.length || itemRes.data?.length)) {
    return null;
  }

  return {
    locations: (locRes.data ?? []).map((r) => locationFromRow(r as Row)),
    items: (itemRes.data ?? []).map((r) => itemFromRow(r as Row)),
    balances: (balRes.data ?? []).map((r) => ({
      locationId: str((r as Row).location_id),
      itemId: str((r as Row).item_id),
      qty: num((r as Row).qty),
      updatedAt: str((r as Row).updated_at, nowIso()),
    })),
    movements: (movRes.data ?? []).map((r) => movementFromRow(r as Row)),
    transfers: (xferRes.data ?? []).map((r) => {
      const row = r as Row;
      const status = str(row.status);
      return {
        id: str(row.id),
        status:
          status === "fulfilled" || status === "cancelled" || status === "requested"
            ? status
            : "requested",
        fromLocationId: str(row.from_location_id),
        toLocationId: str(row.to_location_id),
        lines: Array.isArray(row.lines) ? (row.lines as TransferLine[]) : [],
        note: str(row.note),
        requestedByName: str(row.requested_by_name),
        fulfilledByName: str(row.fulfilled_by_name),
        requestedAt: str(row.requested_at, nowIso()),
        fulfilledAt: row.fulfilled_at ? str(row.fulfilled_at) : null,
        createdAt: str(row.created_at, nowIso()),
        updatedAt: str(row.updated_at, nowIso()),
      };
    }),
    counts: (cntRes.data ?? []).map((r) => {
      const row = r as Row;
      const status = str(row.status);
      return {
        id: str(row.id),
        locationId: str(row.location_id),
        status: status === "posted" ? "posted" : "draft",
        lines: Array.isArray(row.lines) ? (row.lines as CountLine[]) : [],
        note: str(row.note),
        countedByName: str(row.counted_by_name),
        postedAt: row.posted_at ? str(row.posted_at) : null,
        createdAt: str(row.created_at, nowIso()),
        updatedAt: str(row.updated_at, nowIso()),
      };
    }),
    suppliers: (supRes.data ?? []).map((r) => supplierFromRow(r as Row)),
    purchaseOrders: (poRes.data ?? []).map((r) =>
      purchaseOrderFromRow(r as Row),
    ),
    updatedAt: nowIso(),
  };
}

function remapInventorySeed(orgId: string, orgSlug: string | null): InventoryState {
  const seed = cloneDefault();
  if (isDemoSeedOrgSlug(orgSlug)) return seed;
  const locMap = new Map(
    seed.locations.map((l) => [l.id, orgScopedSeedId(l.id, orgId, orgSlug)]),
  );
  const itemMap = new Map(
    seed.items.map((i) => [i.id, orgScopedSeedId(i.id, orgId, orgSlug)]),
  );
  const movMap = new Map(
    seed.movements.map((m) => [m.id, orgScopedSeedId(m.id, orgId, orgSlug)]),
  );
  const supMap = new Map(
    seed.suppliers.map((s) => [s.id, orgScopedSeedId(s.id, orgId, orgSlug)]),
  );
  const poMap = new Map(
    seed.purchaseOrders.map((p) => [
      p.id,
      orgScopedSeedId(p.id, orgId, orgSlug),
    ]),
  );
  return {
    locations: seed.locations.map((l) => ({ ...l, id: locMap.get(l.id)! })),
    items: seed.items.map((i) => ({
      ...i,
      id: itemMap.get(i.id)!,
      supplierId: i.supplierId ? (supMap.get(i.supplierId) ?? null) : null,
    })),
    balances: seed.balances.map((b) => ({
      ...b,
      locationId: locMap.get(b.locationId)!,
      itemId: itemMap.get(b.itemId)!,
    })),
    movements: seed.movements.map((m) => ({
      ...m,
      id: movMap.get(m.id)!,
      itemId: itemMap.get(m.itemId)!,
      fromLocationId: m.fromLocationId
        ? locMap.get(m.fromLocationId) ?? null
        : null,
      toLocationId: m.toLocationId ? locMap.get(m.toLocationId) ?? null : null,
      purchaseOrderId: m.purchaseOrderId
        ? (poMap.get(m.purchaseOrderId) ?? null)
        : null,
    })),
    transfers: [],
    counts: [],
    suppliers: seed.suppliers.map((s) => ({ ...s, id: supMap.get(s.id)! })),
    purchaseOrders: seed.purchaseOrders.map((p) => ({
      ...p,
      id: poMap.get(p.id)!,
      supplierId: p.supplierId ? (supMap.get(p.supplierId) ?? null) : null,
      locationId: locMap.get(p.locationId)!,
      lines: p.lines.map((line) => ({
        ...line,
        itemId: itemMap.get(line.itemId)!,
      })),
    })),
    updatedAt: nowIso(),
  };
}

async function seedRemote(orgId: string, orgSlug: string | null): Promise<InventoryState> {
  if (!isSupabaseConfigured()) throw new Error("Supabase is not configured");
  const sb = workspaceClient();
  const seed = remapInventorySeed(orgId, orgSlug);
  // Order matters for FKs: suppliers → locations → items → rest.
  const suppliers = await sb.from("inventory_suppliers").upsert(
    seed.suppliers.map((s) => supplierToRow(s, orgId)),
    { onConflict: "id" },
  );
  if (suppliers.error) throw suppliers.error;
  const locations = await sb.from("inventory_locations").upsert(
    seed.locations.map((l) => locationToRow(l, orgId)),
    { onConflict: "id" },
  );
  if (locations.error) throw locations.error;
  const items = await sb.from("inventory_items").upsert(
    seed.items.map((i) => itemToRow(i, orgId)),
    { onConflict: "id" },
  );
  if (items.error) throw items.error;
  const results = await Promise.all([
    sb.from("inventory_balances").upsert(
      seed.balances.map((b) => balanceToRow(b, orgId)),
      { onConflict: "location_id,item_id" },
    ),
    sb.from("inventory_purchase_orders").upsert(
      seed.purchaseOrders.map((p) => purchaseOrderToRow(p, orgId)),
      { onConflict: "id" },
    ),
    sb.from("inventory_movements").upsert(
      seed.movements.map((m) => movementToRow(m, orgId)),
      { onConflict: "id" },
    ),
  ]);
  for (const result of results) {
    if (result.error) throw result.error;
  }
  return seed;
}

type InventoryItemCost = {
  itemId: string;
  costCents: number;
  lastCostCents: number;
  lastReceivedAt: string | null;
  supplierId: string | null;
  supplierSku: string;
};

type InventoryPatch = {
  movements?: InventoryMovement[];
  transfers?: InventoryTransfer[];
  counts?: InventoryCount[];
  countDrafts?: InventoryCount[];
  deleteCountIds?: string[];
  suppliers?: InventorySupplier[];
  purchaseOrders?: InventoryPurchaseOrder[];
  items?: InventoryItem[];
  itemFieldUpdates?: Array<{ id: string; fields: Record<string, unknown> }>;
  itemCosts?: InventoryItemCost[];
  locations?: InventoryLocation[];
  locationInsert?: boolean;
};

function inventoryScope(): { orgId: string; userId: string } | null {
  const ws = getWorkspaceState();
  if (!ws.orgId || !ws.userId) return null;
  return { orgId: ws.orgId, userId: ws.userId };
}

function inventoryDirtyKey(): string | null {
  const scope = inventoryScope();
  if (!scope) return null;
  return `jobsflow.inventory-dirty.v2.${scope.orgId}.${scope.userId}`;
}

function inventoryPatchKey(): string | null {
  const scope = inventoryScope();
  if (!scope) return null;
  return `jobsflow.inventory-pending-patches.v2.${scope.orgId}.${scope.userId}`;
}

function markInventoryDirty() {
  const key = inventoryDirtyKey();
  if (!key || typeof localStorage === "undefined") return;
  localStorage.setItem(key, "1");
}

function inventoryIsDirty(): boolean {
  const key = inventoryDirtyKey();
  return Boolean(
    key &&
      typeof localStorage !== "undefined" &&
      localStorage.getItem(key) === "1",
  );
}

function clearInventoryDirty() {
  const key = inventoryDirtyKey();
  if (!key || typeof localStorage === "undefined") return;
  localStorage.removeItem(key);
}

function readInventoryPatches(): InventoryPatch[] {
  const key = inventoryPatchKey();
  if (!key || typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as InventoryPatch[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeInventoryPatches(patches: InventoryPatch[]) {
  const key = inventoryPatchKey();
  if (!key || typeof localStorage === "undefined") return;
  if (!patches.length) {
    localStorage.removeItem(key);
    return;
  }
  localStorage.setItem(key, JSON.stringify(patches));
}

function enqueueInventoryPatch(patch?: InventoryPatch) {
  if (!patch) return;
  const hasRows =
    Boolean(patch.movements?.length) ||
    Boolean(patch.transfers?.length) ||
    Boolean(patch.counts?.length) ||
    Boolean(patch.suppliers?.length) ||
    Boolean(patch.purchaseOrders?.length) ||
    Boolean(patch.items?.length) ||
    Boolean(patch.itemFieldUpdates?.length) ||
    Boolean(patch.locations?.length) ||
    Boolean(patch.countDrafts?.length) ||
    Boolean(patch.deleteCountIds?.length);
  if (!hasRows) return;
  writeInventoryPatches([...readInventoryPatches(), patch]);
}

/** Clear this org and user's queued inventory writes. Used on sign-out. */
export function clearInventoryOfflineQueue() {
  if (typeof localStorage === "undefined") return;
  const dirty = inventoryDirtyKey();
  const patches = inventoryPatchKey();
  if (dirty) localStorage.removeItem(dirty);
  if (patches) localStorage.removeItem(patches);
  localStorage.removeItem("jobsflow.inventory-dirty.v1");
}

function isDuplicateWrite(error: { message?: string; code?: string } | null) {
  if (!error) return false;
  return error.code === "23505" || /duplicate|already exists/i.test(error.message || "");
}

/** Parts the database refused to save, by org and job, for this browser session. */
const refusedParts = new Map<string, Array<{ id: string; label: string }>>();
const refusedMovementIds = new Set<string>();

function refusedPartsKey(jobId: string): string {
  return `${getWorkspaceState().orgId ?? ""}:${jobId}`;
}

export function getRefusedPartsMessage(jobId: string): string | null {
  const parts = refusedParts.get(refusedPartsKey(jobId));
  if (!parts?.length) return null;
  return `Not saved: ${parts.map((part) => part.label).join(", ")}. Add it as a charge so the office can bill it.`;
}

function forgetRefusedMovements(movementIds: string[]) {
  if (!movementIds.length) return;
  const drop = new Set(movementIds);
  for (const id of drop) refusedMovementIds.delete(id);
  for (const [key, parts] of refusedParts) {
    const next = parts.filter((part) => !drop.has(part.id));
    if (next.length) refusedParts.set(key, next);
    else refusedParts.delete(key);
  }
}

/** Which of these part uses still count: on this device and not refused. */
export function partUsesStillCounted(movementIds: string[]): InventoryMovement[] {
  return readLocal().movements.filter(
    (row) => movementIds.includes(row.id) && !refusedMovementIds.has(row.id),
  );
}

function syncErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
}

/** A save the database will never accept, so retrying can't help. */
function isPermanentSaveRefusal(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (
    code === "42501" ||
    code === "P0001" ||
    code === "23502" ||
    code === "23503" ||
    code === "23514"
  ) {
    return true;
  }
  return /row-level security|cannot receive|not open|already posted|not a draft|office-only/i.test(
    syncErrorMessage(err, ""),
  );
}

function rememberRefusedParts(patch?: InventoryPatch) {
  const { items } = readLocal();
  for (const movement of patch?.movements ?? []) {
    refusedMovementIds.add(movement.id);
    if (!movement.jobId) continue;
    const name =
      items.find((item) => item.id === movement.itemId)?.name || "a part";
    const key = refusedPartsKey(movement.jobId);
    refusedParts.set(key, [
      ...(refusedParts.get(key) ?? []),
      { id: movement.id, label: `${name} × ${movement.qty}` },
    ]);
  }
}

let reloadOwed = false;

/**
 * Undo the refused change on screen by reading the saved stock again.
 * Other saves may still be queued; then it waits until they are through.
 */
async function reloadAfterRefusal() {
  reloadOwed = readInventoryPatches().length > 0;
  if (!reloadOwed) {
    clearInventoryDirty();
    await reloadInventoryStock();
  }
  window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
}

let replaying: Promise<void> | null = null;

function replayInventoryPatches(): Promise<void> {
  replaying ??= replayQueued().finally(() => {
    replaying = null;
  });
  return replaying;
}

/** Send queued parts writes. Used when signing out with work still waiting. */
export function sendQueuedInventoryWrites(): Promise<void> {
  return replayInventoryPatches();
}

async function replayQueued(): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  let refused = false;
  for (let queue = readInventoryPatches(); queue.length; queue = readInventoryPatches()) {
    try {
      await persistRemote(readLocal(), queue[0]);
    } catch (err) {
      if (!isPermanentSaveRefusal(err)) throw err;
      rememberRefusedParts(queue[0]);
      rememberStockRefusal();
      refused = true;
    }
    writeInventoryPatches(readInventoryPatches().slice(1));
    const jobIds = [
      ...new Set(
        (queue[0]?.movements ?? [])
          .filter((row) => row.movementType === "consume" && row.jobId)
          .map((row) => row.jobId as string),
      ),
    ];
    if (jobIds.length) {
      const parts = await import("@/lib/parts-requests");
      for (const jobId of jobIds) parts.markUsedRequestLinesConsumed(jobId);
    }
  }
  clearInventoryDirty();
  if (refused || reloadOwed) await reloadAfterRefusal();
}

let persistInFlight = 0;
const inFlightPatches: InventoryPatch[] = [];
let boundStockWindow: Window | null = null;

function bindStockReloadListeners() {
  if (typeof window === "undefined" || boundStockWindow === window) return;
  boundStockWindow = window;
  window.addEventListener("online", () => {
    void (async () => {
      if (inventoryIsDirty() || readInventoryPatches().length > 0) {
        await reloadInventoryStock();
        await replayInventoryPatches();
      }
      await retryUnsavedCounts();
    })().catch(() => undefined);
  });
  window.addEventListener("focus", () => {
    void reloadInventoryStock().catch(() => undefined);
  });
}

bindStockReloadListeners();

function queuePersistRemote(state: InventoryState, patch?: InventoryPatch) {
  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  if (offline) {
    enqueueInventoryPatch(patch);
    markInventoryDirty();
    return;
  }
  persistInFlight += 1;
  if (patch) inFlightPatches.push(patch);
  void persistRemote(state, patch)
    .then(() => {
      if (readInventoryPatches().length === 0) clearInventoryDirty();
    })
    .catch((err) => {
      if (isPermanentSaveRefusal(err)) {
        rememberRefusedParts(patch);
        rememberStockRefusal();
        void reloadAfterRefusal();
        return;
      }
      enqueueInventoryPatch(patch);
      markInventoryDirty();
      lastSyncError = syncErrorMessage(err, "Inventory sync failed");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
        if (navigator.onLine) {
          window.setTimeout(() => {
            void replayInventoryPatches().catch(() => undefined);
          }, 1500);
        }
      }
    })
    .finally(() => {
      persistInFlight -= 1;
      if (!patch) return;
      const index = inFlightPatches.indexOf(patch);
      if (index >= 0) inFlightPatches.splice(index, 1);
    });
}

function itemCostToRow(cost: InventoryItemCost): Row {
  return {
    item_id: cost.itemId,
    cost_cents: cost.costCents,
    last_cost_cents: cost.lastCostCents,
    last_received_at: cost.lastReceivedAt,
    supplier_id: cost.supplierId,
    supplier_sku: cost.supplierSku,
  };
}

function applyReturnedBalances(rows: unknown) {
  if (!Array.isArray(rows) || !rows.length) return;
  const latest = readLocal();
  let balances = latest.balances;
  for (const raw of rows) {
    const row = raw as Row;
    balances = setBalance(
      balances,
      str(row.location_id ?? row.locationId),
      str(row.item_id ?? row.itemId),
      num(row.qty),
    );
  }
  writeLocal(restoreWaitingStock({ ...latest, balances }));
}

function waitingPatches(): InventoryPatch[] {
  return [...inFlightPatches, ...readInventoryPatches()];
}

/** Keep unsent stock changes on top of the server's numbers. */
function restoreWaitingStock(remote: InventoryState): InventoryState {
  const local = readLocal();
  const savedMoves = new Set(remote.movements.map((row) => row.id));
  const postedCounts = new Set(
    remote.counts.filter((row) => row.status === "posted").map((row) => row.id),
  );
  let balances = remote.balances;
  const movements = [...remote.movements];
  const moveIds = new Set(savedMoves);
  let counts = [...remote.counts];
  let transfers = [...remote.transfers];
  let purchaseOrders = [...remote.purchaseOrders];

  const keepCount = (count: InventoryCount) => {
    if (postedCounts.has(count.id) && count.status === "posted") return;
    counts = [count, ...counts.filter((row) => row.id !== count.id)];
    if (count.status !== "posted") return;
    postedCounts.add(count.id);
    for (const line of count.lines) {
      const typed = line.typed === true || line.countedQty !== line.systemQty;
      if (!typed) continue;
      balances = setBalance(
        balances,
        count.locationId,
        line.itemId,
        line.countedQty,
      );
    }
  };

  const keepMovement = (movement: InventoryMovement) => {
    if (moveIds.has(movement.id) || refusedMovementIds.has(movement.id)) return;
    moveIds.add(movement.id);
    movements.unshift(movement);
    if (movement.countId && postedCounts.has(movement.countId)) return;
    if (movement.fromLocationId) {
      balances = applyDelta(
        balances,
        movement.fromLocationId,
        movement.itemId,
        -movement.qty,
      );
    }
    if (movement.toLocationId) {
      balances = applyDelta(
        balances,
        movement.toLocationId,
        movement.itemId,
        movement.qty,
      );
    }
  };

  for (const patch of waitingPatches()) {
    for (const count of patch.counts ?? []) keepCount(count);
    for (const movement of patch.movements ?? []) keepMovement(movement);
    for (const transfer of patch.transfers ?? []) {
      const saved = remote.transfers.find((row) => row.id === transfer.id);
      if (saved?.status === "fulfilled" && transfer.status === "fulfilled") {
        continue;
      }
      transfers = [transfer, ...transfers.filter((row) => row.id !== transfer.id)];
    }
    for (const order of patch.purchaseOrders ?? []) {
      purchaseOrders = [
        order,
        ...purchaseOrders.filter((row) => row.id !== order.id),
      ];
    }
  }

  for (const remoteCount of remote.counts) confirmCountRow(remoteCount.id);

  for (const count of local.counts) {
    if (count.status !== "draft") continue;
    if (!countIsUnsaved(count.id)) continue;
    const saved = remote.counts.find((row) => row.id === count.id);
    if (saved?.status === "posted") {
      clearCountUnsaved(count.id);
      continue;
    }
    if (!saved || saved.status === "draft") {
      counts = [count, ...counts.filter((row) => row.id !== count.id)];
    }
  }

  return {
    ...remote,
    balances,
    movements,
    counts,
    transfers,
    purchaseOrders,
  };
}

function patchMovesStock(patch?: InventoryPatch): boolean {
  if (!patch) return false;
  if (patch.movements?.length) return true;
  if (patch.counts?.some((count) => count.status === "posted")) return true;
  if (patch.transfers?.some((transfer) => transfer.status === "fulfilled")) {
    return true;
  }
  return false;
}

async function persistRemote(
  state: InventoryState,
  patch?: InventoryPatch,
) {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const orgId = ws.orgId;
  const sb = workspaceClient();
  // Techs cannot upsert catalog / warehouse rows — only truck uses
  // and transfer requests into their van.
  const fieldOnly = isFieldTech(ws.membershipRole);

  if (!fieldOnly && inventoryReplayWritesWholeCatalog(patch)) {
    const results = await Promise.all([
      sb.from("inventory_suppliers").upsert(
        state.suppliers.map((s) => supplierToRow(s, orgId)),
        { onConflict: "id" },
      ),
      sb.from("inventory_locations").upsert(
        state.locations.map((l) => locationToRow(l, orgId)),
        { onConflict: "id" },
      ),
      sb.from("inventory_items").upsert(
        state.items.map((i) => itemToRow(i, orgId)),
        { onConflict: "id" },
      ),
      sb.from("inventory_purchase_orders").upsert(
        state.purchaseOrders.map((p) => purchaseOrderToRow(p, orgId)),
        { onConflict: "id" },
      ),
    ]);
    for (const result of results) {
      if (result.error) throw result.error;
    }
  } else if (!fieldOnly && patch) {
    const writes = [];
    if (patch.suppliers?.length) {
      writes.push(
        sb.from("inventory_suppliers").upsert(
          patch.suppliers.map((s) => supplierToRow(s, orgId)),
          { onConflict: "id" },
        ),
      );
    }
    const receiving = Boolean(
      patch.movements?.some((movement) => movement.purchaseOrderId),
    );
    if (patch.purchaseOrders?.length && !receiving) {
      writes.push(
        sb.from("inventory_purchase_orders").upsert(
          patch.purchaseOrders.map((p) => purchaseOrderToRow(p, orgId)),
          { onConflict: "id" },
        ),
      );
    }
    if (patch.items?.length && !patch.movements?.length) {
      writes.push(
        sb.from("inventory_items").upsert(
          patch.items.map((item) => itemToRow(item, orgId)),
          { onConflict: "id" },
        ),
      );
    }
    if (patch.itemFieldUpdates?.length) {
      for (const update of patch.itemFieldUpdates) {
        writes.push(
          sb.from("inventory_items").update(update.fields).eq("id", update.id),
        );
      }
    }
    if (patch.locations?.length) {
      if (patch.locationInsert) {
        writes.push(
          sb.from("inventory_locations").insert(
            patch.locations.map((location) => locationToRow(location, orgId)),
          ),
        );
      } else {
        writes.push(
          sb.from("inventory_locations").upsert(
            patch.locations.map((location) => locationToRow(location, orgId)),
            { onConflict: "id" },
          ),
        );
      }
    }
    const results = await Promise.all(writes);
    for (const result of results) {
      if (result.error) throw result.error;
    }
  } else if (patch?.suppliers?.length || patch?.purchaseOrders?.length) {
    throw new Error("Purchase orders and suppliers are office-only");
  }

  if (patchMovesStock(patch)) {
    const posted = patch?.counts?.find((count) => count.status === "posted");
    const fulfilled = patch?.transfers?.find(
      (transfer) => transfer.status === "fulfilled",
    );
    const receiving = patch?.movements?.some(
      (movement) => movement.purchaseOrderId,
    );
    const { data, error } = await sb.rpc("save_inventory_stock", {
      p_movements: (patch?.movements ?? []).map((m) => movementToRow(m, orgId)),
      p_purchase_order:
        receiving && patch?.purchaseOrders?.[0]
          ? purchaseOrderToRow(patch.purchaseOrders[0], orgId)
          : null,
      p_transfer: fulfilled ? transferToRow(fulfilled, orgId) : null,
      p_count: posted ? countToRow(posted, orgId) : null,
      p_item_costs: (patch?.itemCosts ?? []).map(itemCostToRow),
    });
    if (error) throw error;
    forgetRefusedMovements(
      (patch?.movements ?? []).map((row) => row.id),
    );
    applyReturnedBalances(data);
  }

  if (patch?.countDrafts?.length) {
    if (fieldOnly) throw new Error("Cycle counts are office-only");
    for (const count of patch.countDrafts) {
      const { data, error } = await sb
        .from("inventory_counts")
        .update(countToRow(count, orgId))
        .eq("id", count.id)
        .eq("status", "draft")
        .select("id");
      if (error) throw error;
      if (Array.isArray(data) && data.length) {
        confirmCountRow(count.id);
        continue;
      }
      const { data: row } = await sb
        .from("inventory_counts")
        .select("id, status")
        .eq("id", count.id)
        .maybeSingle();
      const status = (row as { status?: string } | null)?.status;
      if (status && status !== "draft") {
        clearCountUnsaved(count.id);
        continue;
      }
      throw new Error("Count didn't save");
    }
  }
  if (patch?.deleteCountIds?.length) {
    if (fieldOnly) throw new Error("Cycle counts are office-only");
    const { error } = await sb
      .from("inventory_counts")
      .delete()
      .eq("organization_id", orgId)
      .in("id", patch.deleteCountIds)
      .eq("status", "draft");
    if (error) throw error;
  }

  const openTransfers = (patch?.transfers ?? []).filter(
    (transfer) => transfer.status !== "fulfilled",
  );
  if (openTransfers.length) {
    if (fieldOnly) {
      const { error } = await sb
        .from("inventory_transfers")
        .insert(openTransfers.map((t) => transferToRow(t, orgId)));
      if (error && !isDuplicateWrite(error)) throw error;
    } else {
      const { error } = await sb.from("inventory_transfers").upsert(
        openTransfers.map((t) => transferToRow(t, orgId)),
        { onConflict: "id" },
      );
      if (error) throw error;
    }
  }
  const draftCounts = (patch?.counts ?? []).filter(
    (count) => count.status !== "posted",
  );
  if (draftCounts.length) {
    if (fieldOnly) {
      throw new Error("Cycle counts are office-only");
    }
    const { error } = await sb.from("inventory_counts").upsert(
      draftCounts.map((c) => countToRow(c, orgId)),
      { onConflict: "id" },
    );
    if (error) throw error;
  }
  lastSyncError = null;
  finishedStockSaves += 1;
}

/** True once the snapshot reflects this org's Postgres inventory (not the demo seed). */
export function isInventoryHydratedForOrg(orgId: string): boolean {
  return hydratedFromRemote && hydratedOrgId === orgId;
}

export async function ensureInventoryHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote && hydratedOrgId === ws.orgId) return;
  if (hydratePromise) return hydratePromise;

  const orgId = ws.orgId;
  const orgSlug = ws.orgSlug;
  bindStockReloadListeners();
  if (hydratedOrgId !== orgId) {
    hydratedFromRemote = false;
    hydratedOrgId = orgId;
  }

  hydratePromise = (async () => {
    try {
      const remote = await loadRemote(orgId);
      if (remote) {
        writeLocal(restoreWaitingStock(remote));
        if (inventoryIsDirty() || readInventoryPatches().length > 0) {
          hydratedFromRemote = true;
          hydratedOrgId = orgId;
          void replayInventoryPatches().catch(() => undefined);
          return;
        }
        hydratedFromRemote = true;
        hydratedOrgId = orgId;
        lastSyncError = null;
        void ensureTechStockLocations();
        return;
      }
      if (inventoryIsDirty() || readInventoryPatches().length > 0) {
        hydratedFromRemote = true;
        hydratedOrgId = orgId;
        void replayInventoryPatches().catch(() => undefined);
        return;
      }
      // Empty remote is valid. Demo orgs may seed; production tenants stay empty.
      if (isDemoSeedOrgSlug(orgSlug)) {
        const seeded = await seedRemote(orgId, orgSlug);
        writeLocal(seeded);
      } else {
        writeLocal(emptyInventory());
      }
      hydratedFromRemote = true;
      hydratedOrgId = orgId;
      lastSyncError = null;
      void ensureTechStockLocations();
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Inventory could not sync from Postgres";
      hydratedFromRemote = false;
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
      }
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}

/** Load the saved stock again, then put any waiting changes back on top. */
export async function reloadInventoryStock(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  bindStockReloadListeners();
  if (!hydratedFromRemote || hydratedOrgId !== ws.orgId) {
    await ensureInventoryHydrated();
    return;
  }
  try {
    const remote = await loadRemote(ws.orgId);
    if (!remote) return;
    writeLocal(restoreWaitingStock(remote));
    lastSyncError = null;
    window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
  } catch (err) {
    lastSyncError = syncErrorMessage(
      err,
      "Inventory could not sync from Postgres",
    );
    window.dispatchEvent(new Event(INVENTORY_CHANGE_EVENT));
  }
}
