/**
 * Soft inventory suggestions — deterministic heuristics labeled as AI proposals.
 * Never auto-moves stock; caller must Accept → requestTransfer / add part lines.
 */

import {
  lowStockItems,
  qtyAt,
  totalQty,
  warehouseLocation,
  type InventoryItem,
  type InventoryLocation,
  type InventoryState,
  type TransferLine,
} from "@/lib/inventory";

export type TransferSuggestion = {
  id: string;
  itemId: string;
  fromLocationId: string;
  toLocationId: string;
  qty: number;
  reason: string;
  shortReason: string;
  truckName: string;
  sku: string;
  itemName: string;
  warehouseQty: number;
  truckQty: number;
};

export type PartSuggestion = {
  id: string;
  itemId: string;
  qty: number;
  reason: string;
  sku: string;
  itemName: string;
  score: number;
};

/** Soft truck par levels for seed-style HVAC vans — not a full min/max WMS. */
const DEFAULT_TRUCK_PAR = 2;

/** SKUs we expect on HVAC vans even when that van has never stocked them. */
const VAN_STAPLES = new Set([
  "item-therm-wifi",
  "item-therm-std",
  "item-filter-16",
  "item-filter-20",
  "item-contactor",
  "item-capacitor",
  "item-silicone",
  "item-wire-nuts",
]);

const KEYWORD_RULES: { pattern: RegExp; itemIds: string[]; label: string }[] = [
  {
    pattern: /thermostat|tstat|wi-?fi\s*therm/i,
    itemIds: ["item-therm-wifi", "item-therm-std"],
    label: "Thermostat work",
  },
  {
    pattern: /filter|pm\b|preventive|merv|rtu/i,
    itemIds: ["item-filter-16", "item-filter-20"],
    label: "Filter / PM",
  },
  {
    pattern: /contactor|40a|compressor\s*start/i,
    itemIds: ["item-contactor"],
    label: "Contactor",
  },
  {
    pattern: /capacitor|cap\b|hard\s*start|dual\s*run/i,
    itemIds: ["item-capacitor"],
    label: "Capacitor",
  },
  {
    pattern: /pvc|drain|condensate|elbow/i,
    itemIds: ["item-pvc-elbow"],
    label: "PVC / drain",
  },
  {
    pattern: /valve|ball\s*valve|shut.?off/i,
    itemIds: ["item-ball-valve"],
    label: "Valve",
  },
  {
    pattern: /pex|coupling|plumbing/i,
    itemIds: ["item-pex-coupling", "item-ball-valve"],
    label: "Plumbing fittings",
  },
  {
    pattern: /wire\s*nut|electrical|romex|wiring/i,
    itemIds: ["item-wire-nuts", "item-romex-stub"],
    label: "Electrical",
  },
  {
    pattern: /silicone|seal|caulk/i,
    itemIds: ["item-silicone"],
    label: "Sealant",
  },
  {
    pattern: /diagnostic|triage|no\s*cool|alarm/i,
    itemIds: ["item-capacitor", "item-contactor", "item-therm-std"],
    label: "Diagnostic kit",
  },
];

function truckPar(item: InventoryItem, truckQty: number): number {
  // Keep a thin par on vans for reorder-sensitive HVAC parts already in catalog.
  if (item.reorderAt >= 18) return 4; // filters etc.
  if (item.category === "HVAC") return Math.max(DEFAULT_TRUCK_PAR, 2);
  if (truckQty > 0) return Math.max(truckQty, DEFAULT_TRUCK_PAR);
  return DEFAULT_TRUCK_PAR;
}

/**
 * Propose warehouse → truck restocks when a van is thin and the warehouse has stock.
 * Sorted by urgency (empty truck first, then larger shortfall).
 */
export function suggestTransfers(
  state: InventoryState,
  opts?: { limit?: number },
): TransferSuggestion[] {
  const warehouse = warehouseLocation(state);
  if (!warehouse) return [];
  const limit = opts?.limit ?? 8;
  const trucks = state.locations.filter(
    (l) => l.active && l.locationType === "truck",
  );
  const out: TransferSuggestion[] = [];

  for (const truck of trucks) {
    for (const item of state.items) {
      if (!item.active) continue;
      const truckQty = qtyAt(state, truck.id, item.id);
      const whQty = qtyAt(state, warehouse.id, item.id);
      if (whQty <= 0) continue;
      const par = truckPar(item, truckQty);
      if (truckQty >= par) continue;
      const alreadyOnTruck = truckQty > 0;
      const networkLow =
        item.reorderAt > 0 && totalQty(state, item.id) <= item.reorderAt;
      const staple = VAN_STAPLES.has(item.id);
      // Restock known truck lines, top up van staples, or push network-low SKUs.
      if (!alreadyOnTruck && !staple && !networkLow) continue;
      const need = Math.min(whQty, par - truckQty);
      if (need <= 0) continue;
      out.push({
        id: `xfer-sug-${truck.id}-${item.id}`,
        itemId: item.id,
        fromLocationId: warehouse.id,
        toLocationId: truck.id,
        qty: need,
        reason:
          truckQty === 0
            ? `${truck.name} has 0 ${item.sku}; warehouse holds ${whQty} ea`
            : `${truck.name} is low on ${item.sku} (${truckQty}/${par}); warehouse holds ${whQty} ea`,
        shortReason:
          truckQty === 0
            ? `has 0 · warehouse holds ${whQty} ea`
            : `low (${truckQty}/${par}) · warehouse holds ${whQty} ea`,
        truckName: truck.name,
        sku: item.sku,
        itemName: item.name,
        warehouseQty: whQty,
        truckQty,
      });
    }
  }

  out.sort((a, b) => {
    if (a.truckQty === 0 && b.truckQty !== 0) return -1;
    if (b.truckQty === 0 && a.truckQty !== 0) return 1;
    return b.qty - a.qty || a.sku.localeCompare(b.sku);
  });

  return out.slice(0, limit);
}

/**
 * Propose job parts from title / service / notes keywords. Soft only.
 */
export function suggestPartsForJob(
  state: InventoryState,
  opts: {
    title?: string;
    service?: string;
    notes?: string;
    internalNotes?: string;
    limit?: number;
  },
): PartSuggestion[] {
  const hay = [
    opts.title ?? "",
    opts.service ?? "",
    opts.notes ?? "",
    opts.internalNotes ?? "",
  ]
    .join(" ")
    .trim();
  if (!hay) {
    // Fallback: soft HVAC starter kit when service is blank but catalog is HVAC-heavy.
    return softHvacFallback(state, opts.limit ?? 4);
  }

  const scores = new Map<string, { score: number; reason: string }>();
  for (const rule of KEYWORD_RULES) {
    if (!rule.pattern.test(hay)) continue;
    for (const itemId of rule.itemIds) {
      const prev = scores.get(itemId);
      const nextScore = (prev?.score ?? 0) + 2;
      scores.set(itemId, {
        score: nextScore,
        reason: prev?.reason
          ? `${prev.reason}; ${rule.label}`
          : `Suggested for ${rule.label.toLowerCase()}`,
      });
    }
  }

  // Light name/sku substring boost from hay tokens.
  const tokens = hay
    .toLowerCase()
    .split(/[^a-z0-9+µ]+/i)
    .filter((t) => t.length >= 4);
  for (const item of state.items) {
    if (!item.active) continue;
    let bump = 0;
    const blob = `${item.sku} ${item.name} ${item.category}`.toLowerCase();
    for (const token of tokens) {
      if (blob.includes(token)) bump += 1;
    }
    if (bump > 0) {
      const prev = scores.get(item.id);
      scores.set(item.id, {
        score: (prev?.score ?? 0) + bump,
        reason:
          prev?.reason ??
          `Matches job text (${item.category || "catalog"})`,
      });
    }
  }

  const limit = opts.limit ?? 5;
  const ranked: PartSuggestion[] = [];
  for (const [itemId, meta] of scores) {
    const item = state.items.find((i) => i.id === itemId && i.active);
    if (!item) continue;
    ranked.push({
      id: `part-sug-${itemId}`,
      itemId,
      qty: 1,
      reason: meta.reason,
      sku: item.sku,
      itemName: item.name,
      score: meta.score,
    });
  }
  ranked.sort((a, b) => b.score - a.score || a.sku.localeCompare(b.sku));
  if (ranked.length) return ranked.slice(0, limit);
  return softHvacFallback(state, limit);
}

function softHvacFallback(
  state: InventoryState,
  limit: number,
): PartSuggestion[] {
  const preferred = [
    "item-filter-16",
    "item-therm-std",
    "item-capacitor",
    "item-silicone",
  ];
  const out: PartSuggestion[] = [];
  for (const id of preferred) {
    const item = state.items.find((i) => i.id === id && i.active);
    if (!item) continue;
    if (totalQty(state, item.id) <= 0) continue;
    out.push({
      id: `part-sug-${item.id}`,
      itemId: item.id,
      qty: 1,
      reason: "Common HVAC truck stock — confirm before consume",
      sku: item.sku,
      itemName: item.name,
      score: 1,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export type PoHintSuggestion = {
  id: string;
  itemId: string;
  qty: number;
  reason: string;
  sku: string;
  itemName: string;
  onHand: number;
  reorderAt: number;
  supplierId: string | null;
  unitCostCents: number;
  supplierSku: string;
};

/**
 * Network qty at/below reorderAt → draft PO hint (no vendor send).
 * Skips items already on an open draft/ordered/partial PO.
 */
export function suggestPoHints(
  state: InventoryState,
  opts?: { limit?: number },
): PoHintSuggestion[] {
  const limit = opts?.limit ?? 8;
  const covered = new Set<string>();
  for (const po of state.purchaseOrders) {
    if (
      po.status !== "draft" &&
      po.status !== "ordered" &&
      po.status !== "partial"
    ) {
      continue;
    }
    for (const line of po.lines) {
      if (line.qtyOrdered > line.qtyReceived) covered.add(line.itemId);
    }
  }

  const out: PoHintSuggestion[] = [];
  for (const item of lowStockItems(state)) {
    if (covered.has(item.id)) continue;
    const onHand = totalQty(state, item.id);
    const qty = Math.max(1, Math.ceil(item.reorderAt) || 1);
    out.push({
      id: `po-sug-${item.id}`,
      itemId: item.id,
      qty,
      reason:
        onHand <= 0
          ? `${item.sku} is out of stock (reorder at ${item.reorderAt})`
          : `${item.sku} is low (${onHand}/${item.reorderAt} on hand)`,
      sku: item.sku,
      itemName: item.name,
      onHand,
      reorderAt: item.reorderAt,
      supplierId: item.supplierId,
      unitCostCents: item.lastCostCents || item.costCents || 0,
      supplierSku: item.supplierSku || "",
    });
  }

  out.sort((a, b) => {
    if (a.onHand === 0 && b.onHand !== 0) return -1;
    if (b.onHand === 0 && a.onHand !== 0) return 1;
    return a.onHand / Math.max(1, a.reorderAt) - b.onHand / Math.max(1, b.reorderAt);
  });
  return out.slice(0, limit);
}

export function suggestionLines(
  suggestions: TransferSuggestion[],
): TransferLine[] {
  return suggestions.map((s) => ({ itemId: s.itemId, qty: s.qty }));
}

export function locationLabel(
  state: InventoryState,
  id: string,
): string {
  return state.locations.find((l: InventoryLocation) => l.id === id)?.name ?? id;
}
