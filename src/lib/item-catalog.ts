/** Saving items: a stock part and its price book row stay in step. */

import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  saveItem,
  type InventoryItem,
} from "@/lib/inventory";
import { bookItemForPart, partPriceItemId, skuInUseBy } from "@/lib/item-pricing";
import {
  createPriceBookItemId,
  emptyPriceBookItem,
  getPriceBookItem,
  getPriceBookSnapshot,
  priceBookReady,
  upsertPriceBookItem,
  type PriceBookItem,
  type PriceBookSaveResult,
} from "@/lib/price-book";

/** Save a price book item after checking its SKU against items and parts. */
export async function saveBookItem(
  draft: PriceBookItem,
): Promise<PriceBookSaveResult> {
  if (!draft.inventoryItemId && draft.sku.trim()) {
    await Promise.all([priceBookReady(), ensureInventoryHydrated()]);
    const usedBy = skuInUseBy(
      draft.sku,
      getPriceBookSnapshot().items,
      getInventorySnapshot().items,
      { bookItemId: draft.id },
    );
    if (usedBy) {
      return { ok: false, reason: `SKU ${draft.sku.trim()} is already used by “${usedBy}”.` };
    }
  }
  return upsertPriceBookItem(draft);
}

/** Save a stock part, then its selling price in the price book. */
export async function savePart(
  partial: Partial<InventoryItem>,
  priceCents: number,
): Promise<{ ok: true; item: InventoryItem } | { ok: false; reason: string }> {
  if (!(await priceBookReady())) {
    return {
      ok: false,
      reason: "The price book hasn't loaded. Check your connection and try again.",
    };
  }
  if (partial.sku) {
    const usedBy = skuInUseBy(partial.sku, getPriceBookSnapshot().items, [], {});
    if (usedBy) {
      return {
        ok: false,
        reason: `SKU ${partial.sku.trim()} is already used by price book item “${usedBy}”.`,
      };
    }
  }

  const saved = await saveItem(partial);
  if (!saved.ok) return saved;
  const part = saved.item;

  const book = getPriceBookSnapshot();
  const linked = bookItemForPart(book.items, part.id);
  if (linked?.unitCents === priceCents) return saved;
  const id = partPriceItemId(part.id);
  const priced = await upsertPriceBookItem(
    linked
      ? { ...linked, unitCents: priceCents }
      : {
          ...emptyPriceBookItem(),
          // That id is taken when someone unlinked the original row.
          id: getPriceBookItem(book, id) ? createPriceBookItemId() : id,
          name: part.name,
          category: part.category,
          itemType: "material",
          unitCents: priceCents,
          inventoryItemId: part.id,
        },
  );
  if (!priced.ok) {
    return {
      ok: false,
      reason: `${part.sku} was saved, but its price wasn't: ${priced.reason} Open the part to set the price.`,
    };
  }
  return saved;
}
