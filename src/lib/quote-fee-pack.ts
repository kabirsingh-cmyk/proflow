/**
 * Org quote fee pack — reusable line templates (Labor, Travel, Fuel, Processing).
 * Stored on WorkspaceSettings JSON. Not auto-added on quote create; one-click
 * append onto a draft from QuoteDetail.
 *
 * Kept free of `@/lib/quotes` imports to avoid a settings ↔ quotes cycle.
 */

export type QuoteFeePackItemType = "labor" | "material" | "other";

export type QuoteFeePackLine = {
  id: string;
  name: string;
  description: string;
  quantity: number;
  /** Unit price in cents. */
  unitCents: number;
  itemType: QuoteFeePackItemType;
  /** Optional link when the shop snapped from the price book. */
  priceBookItemId: string | null;
};

/** Starter names matching common field-service fee lines — rates are $0 until set. */
export const STARTER_QUOTE_FEE_PACK_LINES: QuoteFeePackLine[] = [
  {
    id: "qfp-labor",
    name: "Labor",
    description: "",
    quantity: 1,
    unitCents: 0,
    itemType: "labor",
    priceBookItemId: null,
  },
  {
    id: "qfp-travel",
    name: "Travel Charge",
    description: "",
    quantity: 1,
    unitCents: 0,
    itemType: "other",
    priceBookItemId: null,
  },
  {
    id: "qfp-fuel",
    name: "Fuel Surcharge",
    description: "",
    quantity: 1,
    unitCents: 0,
    itemType: "other",
    priceBookItemId: null,
  },
  {
    id: "qfp-processing",
    name: "Processing Fee",
    description: "",
    quantity: 1,
    unitCents: 0,
    itemType: "other",
    priceBookItemId: null,
  },
];

export function createQuoteFeePackLineId(): string {
  return `qfp-${Math.random().toString(36).slice(2, 9)}`;
}

function parseItemType(raw: unknown): QuoteFeePackItemType {
  return raw === "material" || raw === "other" || raw === "labor"
    ? raw
    : "other";
}

/**
 * Normalize stored JSON. Empty / missing → [] (no pack configured).
 * Unlike parts markup, we do not invent lines — shops opt in via settings.
 */
export function normalizeQuoteFeePackLines(raw: unknown): QuoteFeePackLine[] {
  if (!Array.isArray(raw) || !raw.length) return [];
  const out: QuoteFeePackLine[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!name) continue;
    const quantityRaw =
      typeof r.quantity === "number" && Number.isFinite(r.quantity)
        ? r.quantity
        : 1;
    const quantity = Math.max(0.01, Math.round(quantityRaw * 100) / 100);
    const unitCents =
      typeof r.unitCents === "number" && Number.isFinite(r.unitCents)
        ? Math.max(0, Math.round(r.unitCents))
        : 0;
    out.push({
      id:
        typeof r.id === "string" && r.id
          ? r.id
          : createQuoteFeePackLineId(),
      name: name.slice(0, 120),
      description:
        typeof r.description === "string" ? r.description.slice(0, 500) : "",
      quantity,
      unitCents,
      itemType: parseItemType(r.itemType),
      priceBookItemId:
        typeof r.priceBookItemId === "string" && r.priceBookItemId
          ? r.priceBookItemId
          : null,
    });
  }
  return out;
}

/** Lines with a positive rate — one-click add skips $0 so customers never see blank fees. */
export function pricedQuoteFeePackLines(
  raw: unknown,
): QuoteFeePackLine[] {
  return normalizeQuoteFeePackLines(raw).filter((line) => line.unitCents > 0);
}

export function zeroRateQuoteFeePackLines(
  raw: unknown,
): QuoteFeePackLine[] {
  return normalizeQuoteFeePackLines(raw).filter((line) => line.unitCents <= 0);
}

export function emptyQuoteFeePackLine(
  partial?: Partial<QuoteFeePackLine>,
): QuoteFeePackLine {
  return {
    id: createQuoteFeePackLineId(),
    name: "",
    description: "",
    quantity: 1,
    unitCents: 0,
    itemType: "other",
    priceBookItemId: null,
    ...partial,
  };
}
