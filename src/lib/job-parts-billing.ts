/** Parts recorded on a job that no invoice bills yet, as invoice lines. */

import { loadPartsUsedOnJob } from "@/lib/inventory";
import { partPriceCents, bookItemForPart } from "@/lib/item-pricing";
import { createLineId, type InvoiceLineItem } from "@/lib/invoices";
import { unbilledParts } from "@/lib/job-part-lines";
import { loadBookItemsForParts } from "@/lib/price-book";
import { loadInvoicesForJob } from "@/lib/workspace/store";

/**
 * `pendingLines` are lines of an invoice not saved yet. Throws when stock,
 * prices or invoices can't be loaded, so nothing is billed from a guess.
 */
export async function loadUnbilledPartLines(
  jobId: string,
  pendingLines: InvoiceLineItem[] = [],
): Promise<InvoiceLineItem[]> {
  const { movements, items } = await loadPartsUsedOnJob(jobId);
  if (!movements.length) return [];
  const [book, invoices] = await Promise.all([
    loadBookItemsForParts([...new Set(movements.map((row) => row.itemId))]),
    loadInvoicesForJob(jobId),
  ]);
  const billed = invoices
    .filter((invoice) => invoice.status !== "void")
    .flatMap((invoice) => invoice.lineItems);
  return unbilledParts(jobId, movements, [...billed, ...pendingLines], book).map(
    (part) => {
      const item = items.find((row) => row.id === part.itemId);
      return {
        id: createLineId(),
        description: item ? `Parts — ${item.name} (${item.sku})` : "Parts",
        quantity: part.qty,
        unitCents: partPriceCents(book, part.itemId) ?? 0,
        priceBookItemId: bookItemForPart(book, part.itemId)?.id ?? null,
        inventoryMovementId: part.movementId,
      };
    },
  );
}
