/** Which parts used on a job still need billing. Pure helpers. */

type Movement = {
  id: string;
  movementType: string;
  itemId: string;
  jobId: string | null;
  qty: number;
  createdAt: string;
};

type BilledLine = {
  quantity: number;
  unitCents: number;
  priceBookItemId?: string | null;
  inventoryMovementId?: string | null;
  changeOrderId?: string | null;
};

type BookLink = { id: string; inventoryItemId: string | null };

export type UnbilledPart = { movementId: string; itemId: string; qty: number };

/**
 * `lines` is every line on the job's non-void invoices, plus the lines of the
 * invoice being built. A part is already billed when a line carries its
 * movement id, or when a price book line for the same part covers its quantity
 * (attached to the job, from a quote or change order, or added by hand).
 */
export function unbilledParts(
  jobId: string,
  movements: Movement[],
  lines: BilledLine[],
  bookItems: BookLink[],
): UnbilledPart[] {
  const partByBookId = new Map(
    bookItems
      .filter((row) => row.inventoryItemId)
      .map((row) => [row.id, row.inventoryItemId as string]),
  );
  const billedQty = new Map<string, number>();
  const covered = new Map<string, number>();
  for (const line of lines) {
    if (line.inventoryMovementId) {
      billedQty.set(
        line.inventoryMovementId,
        (billedQty.get(line.inventoryMovementId) ?? 0) + line.quantity,
      );
      continue;
    }
    if (line.unitCents < 0 || line.quantity <= 0) continue; // credits
    const partId = line.priceBookItemId
      ? partByBookId.get(line.priceBookItemId)
      : undefined;
    if (partId) covered.set(partId, (covered.get(partId) ?? 0) + line.quantity);
  }

  const used = movements
    .filter((row) => row.movementType === "consume" && row.jobId === jobId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const out: UnbilledPart[] = [];
  // Billed movements take their share of the covering lines first.
  for (const row of used) {
    const billed = billedQty.get(row.id);
    if (billed == null) continue;
    const pool = covered.get(row.itemId) ?? 0;
    covered.set(row.itemId, pool - Math.min(pool, Math.max(0, row.qty - billed)));
  }
  for (const row of used) {
    if (billedQty.has(row.id)) continue;
    const pool = covered.get(row.itemId) ?? 0;
    const take = Math.min(pool, row.qty);
    covered.set(row.itemId, pool - take);
    if (row.qty > take) {
      out.push({ movementId: row.id, itemId: row.itemId, qty: row.qty - take });
    }
  }
  return out;
}

/**
 * Parts on this invoice's change orders that were also billed as used on the
 * job, where more were billed than used. `jobLines` is every line on the job's
 * non-void invoices. Returns part ids.
 */
export function partsBilledTwice(
  jobId: string,
  movements: Movement[],
  invoiceLines: BilledLine[],
  jobLines: BilledLine[],
  bookItems: BookLink[],
): string[] {
  const used = movements.filter(
    (row) => row.movementType === "consume" && row.jobId === jobId,
  );
  const billedQty = (lines: BilledLine[]) =>
    lines.reduce((sum, line) => sum + Math.max(0, line.unitCents < 0 ? 0 : line.quantity), 0);
  return bookItems.flatMap((book) => {
    const partId = book.inventoryItemId;
    if (!partId) return [];
    const isBookLine = (line: BilledLine) =>
      !line.inventoryMovementId && line.priceBookItemId === book.id;
    if (!invoiceLines.some((line) => line.changeOrderId && line.unitCents >= 0 && isBookLine(line))) {
      return [];
    }
    const uses = used.filter((row) => row.itemId === partId);
    const asUsed = billedQty(
      jobLines.filter((line) => uses.some((row) => row.id === line.inventoryMovementId)),
    );
    const usedQty = uses.reduce((sum, row) => sum + row.qty, 0);
    return asUsed > 0 && asUsed + billedQty(jobLines.filter(isBookLine)) > usedQty
      ? [partId]
      : [];
  });
}
