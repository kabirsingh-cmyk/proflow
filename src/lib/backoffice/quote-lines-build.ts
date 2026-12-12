/**
 * Pure builder for quote.lines_propose adds + updates.
 * Shared by browser sync and Ask AI candidates (no React / store deps).
 */

export type QuoteLinesBuildService = {
  id: string;
  name: string;
  quantity: number;
  unitCents: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
};

export type QuoteLinesBuildLine = {
  id: string;
  itemId: string | null;
  freeTextName: string;
  skuSnapshot: string;
  qty: number;
  status: string;
};

export type QuoteLinesBuildBookItem = {
  id: string;
  name: string;
  description: string;
  unitCents: number;
  itemType: "labor" | "material" | "other";
  archived: boolean;
};

export type QuoteLinesAddBuilt = {
  name: string;
  description: string;
  quantity: number;
  unitCentsSnapshot: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  needsPricing: boolean;
  source: "labor_suggest" | "related_part" | "unpriced_stub";
};

export type QuoteLinesUpdateBuilt = {
  serviceId: string;
  name: string;
  quantity: number;
  unitCentsSnapshot: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  needsPricing: boolean;
  action: "link_price_book" | "price_zero_line";
};

export function normalizeQuoteLineName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^parts\s*[—–-]\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Stable short revision of parts-request content. When a tech edits lines or
 * notes and resubmits, this changes so fingerprint `quote.lines:…:rev` is new
 * and confirmed/rejected history no longer blocks a fresh proposal.
 */
export function quoteLinesContentRevision(
  problemNotes: string,
  lines: Array<{
    itemId: string | null;
    freeTextName: string;
    skuSnapshot: string;
    qty: number;
    status: string;
  }>,
): string {
  const active = lines
    .filter((l) => l.status !== "cancelled")
    .map(
      (l) =>
        `${l.itemId ?? ""}|${l.freeTextName.trim()}|${l.skuSnapshot.trim()}|${l.qty}`,
    )
    .sort();
  const raw = `${problemNotes.trim()}\n${active.join("\n")}`;
  // FNV-1a 32-bit — short, deterministic, no crypto dep (works in worker too).
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function quoteLinesFingerprint(
  quoteId: string,
  partsRequestId: string,
  revision: string,
): string {
  return `quote.lines:${quoteId}:${partsRequestId}:${revision}`;
}

export function findPriceBookMatch(
  book: QuoteLinesBuildBookItem[],
  name: string,
): QuoteLinesBuildBookItem | null {
  const n = normalizeQuoteLineName(name);
  if (!n) return null;
  const active = book.filter((b) => !b.archived);
  const exact = active.find((b) => normalizeQuoteLineName(b.name) === n);
  if (exact) return exact;
  return (
    active.find((b) => {
      const bn = normalizeQuoteLineName(b.name);
      return bn.includes(n) || n.includes(bn);
    }) ?? null
  );
}

function serviceCoversPartsLine(
  service: QuoteLinesBuildService,
  line: QuoteLinesBuildLine,
  itemName: string | null,
): boolean {
  const sn = normalizeQuoteLineName(service.name);
  const candidates = [line.freeTextName, itemName, line.skuSnapshot]
    .filter(Boolean)
    .map((s) => normalizeQuoteLineName(String(s)));
  return candidates.some((c) => c && (sn.includes(c) || c.includes(sn)));
}

function bookAlreadyOnQuote(
  services: QuoteLinesBuildService[],
  bookId: string,
): boolean {
  return services.some((s) => s.priceBookItemId === bookId);
}

export function buildQuoteLinesChanges(input: {
  quoteNumber: number;
  problemNotes: string;
  services: QuoteLinesBuildService[];
  lines: QuoteLinesBuildLine[];
  book: QuoteLinesBuildBookItem[];
  itemNameById: Map<string, string>;
}): {
  adds: QuoteLinesAddBuilt[];
  updates: QuoteLinesUpdateBuilt[];
  reason: string;
} | null {
  const { quoteNumber, problemNotes, services, lines, book, itemNameById } =
    input;

  const adds: QuoteLinesAddBuilt[] = [];
  const updates: QuoteLinesUpdateBuilt[] = [];
  const activeLines = lines.filter((l) => l.status !== "cancelled");

  for (const service of services) {
    if (service.priceBookItemId) continue;
    const match = findPriceBookMatch(book, service.name);
    if (match) {
      updates.push({
        serviceId: service.id,
        name: match.name,
        quantity: service.quantity,
        unitCentsSnapshot: match.unitCents,
        priceBookItemId: match.id,
        itemType: match.itemType,
        needsPricing: false,
        action: "link_price_book",
      });
      continue;
    }
    if ((service.unitCents || 0) === 0) {
      updates.push({
        serviceId: service.id,
        name: service.name,
        quantity: service.quantity,
        unitCentsSnapshot: 0,
        priceBookItemId: null,
        itemType: service.itemType,
        needsPricing: true,
        action: "price_zero_line",
      });
    }
  }

  const laborBook =
    book.find((b) => b.id === "pbi-flat-repair" && !b.archived) ||
    book.find(
      (b) =>
        !b.archived &&
        b.itemType === "labor" &&
        normalizeQuoteLineName(b.name).includes("repair"),
    ) ||
    book.find((b) => b.id === "pbi-standard-service" && !b.archived);

  if (laborBook && !bookAlreadyOnQuote(services, laborBook.id)) {
    if (!adds.some((a) => a.priceBookItemId === laborBook.id)) {
      adds.push({
        name: laborBook.name,
        description:
          laborBook.description ||
          "Labor for return visit after parts — from price book",
        quantity: 1,
        unitCentsSnapshot: laborBook.unitCents,
        priceBookItemId: laborBook.id,
        itemType: laborBook.itemType,
        needsPricing: false,
        source: "labor_suggest",
      });
    }
  }

  for (const line of activeLines) {
    const itemName = line.itemId
      ? (itemNameById.get(line.itemId) ?? null)
      : null;
    const label =
      itemName ||
      line.freeTextName.trim() ||
      line.skuSnapshot.trim() ||
      "Unmatched part";
    const covered = services.some((s) =>
      serviceCoversPartsLine(s, line, itemName),
    );
    if (covered) continue;
    const match = findPriceBookMatch(book, label);
    if (match) {
      if (bookAlreadyOnQuote(services, match.id)) continue;
      if (adds.some((a) => a.priceBookItemId === match.id)) continue;
      adds.push({
        name: match.name,
        description: match.description || "Suggested from parts request",
        quantity: line.qty,
        unitCentsSnapshot: match.unitCents,
        priceBookItemId: match.id,
        itemType: match.itemType,
        needsPricing: false,
        source: "related_part",
      });
    } else {
      adds.push({
        name: label,
        description: "No price-book match — office must set a price",
        quantity: line.qty,
        unitCentsSnapshot: 0,
        priceBookItemId: null,
        itemType: "material",
        needsPricing: true,
        source: "unpriced_stub",
      });
    }
  }

  if (!adds.length && !updates.length) return null;

  const linkN = updates.filter((u) => u.action === "link_price_book").length;
  const zeroN = updates.filter((u) => u.action === "price_zero_line").length;
  const laborN = adds.filter((a) => a.source === "labor_suggest").length;
  const stubN = adds.filter((a) => a.needsPricing).length;
  const bits: string[] = [];
  if (laborN) bits.push(`add ${laborN} labor line(s) from price book`);
  if (linkN) bits.push(`link ${linkN} existing line(s) to price book`);
  if (zeroN) bits.push(`flag ${zeroN} $0 line(s) needing a price`);
  if (stubN) bits.push(`${stubN} unmatched stub(s) need pricing`);
  const notes = problemNotes.trim();
  const reason =
    `Parts quote #${quoteNumber}: ${bits.join("; ") || "line suggestions"}.` +
    (notes ? ` Tech notes: ${notes.slice(0, 160)}` : "");

  return { adds, updates, reason };
}
