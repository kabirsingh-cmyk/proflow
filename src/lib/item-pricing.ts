/**
 * One price, cost and SKU per item. Pure helpers.
 * Price always comes from the price book. For an item linked to a stock part,
 * SKU and cost come from the part.
 */

type BookRow = {
  id: string;
  name: string;
  unitCents: number;
  sku: string;
  costCents: number | null;
  inventoryItemId: string | null;
  archived: boolean;
};

type PartRow = {
  id: string;
  sku: string;
  name: string;
  costCents: number;
  lastCostCents: number;
  active: boolean;
};

export function partPriceItemId(partId: string): string {
  return `pbi-inv-${partId}`;
}

export function bookItemForPart<T extends Pick<BookRow, "inventoryItemId">>(
  bookItems: T[],
  partId: string,
): T | undefined {
  return bookItems.find((row) => row.inventoryItemId === partId);
}

/** Selling price of a stock part. Null means no price is set, never $0. */
export function partPriceCents(
  bookItems: Pick<BookRow, "inventoryItemId" | "unitCents">[],
  partId: string,
): number | null {
  const cents = bookItemForPart(bookItems, partId)?.unitCents ?? 0;
  return cents > 0 ? cents : null;
}

/** What the shop pays for a part. Null when no cost is recorded. */
export function partCostCents(
  part: Pick<PartRow, "costCents" | "lastCostCents">,
): number | null {
  return part.lastCostCents || part.costCents || null;
}

export function bookItemCostCents(
  item: Pick<BookRow, "costCents">,
  part: Pick<PartRow, "costCents" | "lastCostCents"> | undefined,
): number | null {
  return part ? partCostCents(part) : item.costCents;
}

export function bookItemSku(
  item: Pick<BookRow, "sku">,
  part: Pick<PartRow, "sku"> | undefined,
): string {
  return part ? part.sku : item.sku;
}

/** Whole-percent margin. Null when price or cost is missing. */
export function marginPercent(
  priceCents: number | null,
  costCents: number | null,
): number | null {
  if (!priceCents || !costCents) return null;
  return Math.round(((priceCents - costCents) / priceCents) * 100);
}

export function markupPercent(
  priceCents: number | null,
  costCents: number | null,
): number | null {
  if (!priceCents || !costCents) return null;
  return Math.round(((priceCents - costCents) / costCents) * 1000) / 10;
}

export function priceFromMarkup(costCents: number, percent: number): number {
  return Math.max(0, Math.round(costCents * (1 + percent / 100)));
}

/** Name of the active item or part already using this SKU, if any. */
export function skuInUseBy(
  sku: string,
  bookItems: Pick<BookRow, "id" | "name" | "sku" | "archived" | "inventoryItemId">[],
  parts: Pick<PartRow, "id" | "name" | "sku" | "active">[],
  except: { bookItemId?: string; partId?: string } = {},
): string | null {
  const wanted = sku.trim().toLowerCase();
  if (!wanted) return null;
  const part = parts.find(
    (row) =>
      row.active &&
      row.id !== except.partId &&
      row.sku.trim().toLowerCase() === wanted,
  );
  if (part) return part.name;
  const book = bookItems.find(
    (row) =>
      !row.archived &&
      !row.inventoryItemId &&
      row.id !== except.bookItemId &&
      row.sku.trim().toLowerCase() === wanted,
  );
  return book?.name ?? null;
}
