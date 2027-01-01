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
  description?: string;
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

  const putBack = new Set(
    movements
      .filter(
        (row) =>
          row.movementType === "adjust" &&
          row.jobId === jobId &&
          row.id.startsWith("putback-"),
      )
      .map((row) => row.id.slice("putback-".length)),
  );
  const used = movements
    .filter(
      (row) =>
        row.movementType === "consume" &&
        row.jobId === jobId &&
        !putBack.has(row.id),
    )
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

type PartName = { id: string; name: string; sku: string };

const FILLER_WORDS = new Set(
  "a an the of for and to new add added additional extra replace replaced replacement install installed part".split(" "),
);

function words(text: string): string[] {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\u03bc/g, "u") // µF typed as uF
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, "$1 ") // 16×25 typed as 16x25
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
}

/**
 * Whether a hand-typed line looks like this part: it contains the part's full
 * name or SKU, or everything typed is in the part's name ("Replace capacitor").
 * A guess from wording, so only use it to warn, never to skip billing.
 */
export function typedLineLooksLikePart(description: string, part: PartName): boolean {
  const text = description.replace(/^CO-\d+:?\s*/, "");
  const all = words(text);
  if (all.some((word) => /^labou?r$/.test(word))) return false;
  const full = ` ${all.join(" ")} `;
  const name = words(part.name);
  const sku = words(part.sku);
  if ([name, sku].some((want) => want.join("").length > 2 && full.includes(` ${want.join(" ")} `))) {
    return true;
  }
  const typed = words(text.split(" — ")[0]).filter((word) => !FILLER_WORDS.has(word));
  return (
    typed.some((word) => /\p{L}{3}/u.test(word)) &&
    typed.every((word) => name.includes(word))
  );
}

/**
 * Parts on this invoice billed both as used on the job and on a change order,
 * where more were billed than used. `jobLines` is every line on the job's
 * non-void invoices. Returns part ids.
 */
export function partsBilledTwice(
  jobId: string,
  movements: Movement[],
  invoiceLines: BilledLine[],
  jobLines: BilledLine[],
  bookItems: BookLink[],
  parts: PartName[],
): string[] {
  const used = movements.filter(
    (row) => row.movementType === "consume" && row.jobId === jobId,
  );
  const billedQty = (lines: BilledLine[]) =>
    lines.reduce((sum, line) => sum + (line.unitCents < 0 ? 0 : Math.max(0, line.quantity)), 0);
  return [...new Set(used.map((row) => row.itemId))].filter((partId) => {
    const part = parts.find((row) => row.id === partId);
    const bookIds = bookItems
      .filter((row) => row.inventoryItemId === partId)
      .map((row) => row.id);
    const uses = used.filter((row) => row.itemId === partId);
    const isUsedLine = (line: BilledLine) =>
      uses.some((row) => row.id === line.inventoryMovementId);
    const isOtherLine = (line: BilledLine) => {
      if (line.inventoryMovementId || line.unitCents < 0) return false;
      if (line.priceBookItemId) return bookIds.includes(line.priceBookItemId);
      return Boolean(
        line.changeOrderId && part && typedLineLooksLikePart(line.description ?? "", part),
      );
    };
    const isChangeOrderLine = (line: BilledLine) =>
      Boolean(line.changeOrderId) && isOtherLine(line);
    if (
      !invoiceLines.some((line) => isUsedLine(line) || isChangeOrderLine(line)) ||
      !jobLines.some(isChangeOrderLine)
    ) {
      return false;
    }
    const asUsed = billedQty(jobLines.filter(isUsedLine));
    const usedQty = uses.reduce((sum, row) => sum + row.qty, 0);
    return asUsed > 0 && asUsed + billedQty(jobLines.filter(isOtherLine)) > usedQty;
  });
}
