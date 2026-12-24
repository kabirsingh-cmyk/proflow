/** Parts recorded on a job that no invoice bills yet, as invoice lines. */

import { loadPartsUsedOnJob } from "@/lib/inventory";
import { partPriceCents, bookItemForPart } from "@/lib/item-pricing";
import { partsInvoiceIdPrefix } from "@/lib/invoice-job-reuse";
import {
  createInvoiceRecord,
  createLineId,
  customerDueDate,
  emptyInvoice,
  formatInvoiceNumber,
  type CreateOrOpenInvoiceResult,
  type Invoice,
  type InvoiceLineItem,
} from "@/lib/invoices";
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

/** The job whose parts belong on this invoice, if any. */
export function partsJobId(invoice: Invoice): string | null {
  return invoice.status === "void" ||
    invoice.changeOrderId ||
    invoice.isRetentionRelease
    ? null
    : invoice.jobId;
}

/**
 * Why a draft shouldn't go out from a list, where nobody sees the parts notice
 * or a part marked "Needs price".
 * The invoice's own page can still send it.
 */
export async function missingPartsReason(invoice: Invoice): Promise<string | null> {
  const unpriced = invoice.lineItems.filter(
    (line) => line.inventoryMovementId && line.unitCents === 0,
  ).length;
  if (unpriced) {
    return `${unpriced} ${unpriced === 1 ? "part has" : "parts have"} no price. Open the invoice to price or send it.`;
  }
  const jobId = partsJobId(invoice);
  if (!jobId) return null;
  try {
    const { length } = await loadUnbilledPartLines(jobId);
    if (!length) return null;
    return `${length} ${length === 1 ? "part" : "parts"} used on the job not billed. Open the invoice to add or send it.`;
  } catch {
    return "Couldn't check for parts used on the job. Try again.";
  }
}

/**
 * Bill leftover parts on their own draft, when the job's invoice was already
 * sent or paid. The id comes from the first part use, so two people doing this
 * at once can't both create one: the second insert is refused.
 */
export async function createPartsInvoice(
  source: Invoice,
): Promise<CreateOrOpenInvoiceResult> {
  const stop = (reason: string): CreateOrOpenInvoiceResult => ({
    invoice: source,
    created: false,
    ok: false,
    reason,
  });
  const jobId = partsJobId(source);
  if (!jobId) return stop("This invoice has no job.");
  let lines: InvoiceLineItem[];
  let id: string;
  try {
    lines = await loadUnbilledPartLines(jobId);
    if (!lines.length) return stop("Already billed");
    id = `${partsInvoiceIdPrefix(jobId)}${lines[0].inventoryMovementId}`;
    // Taken when an earlier parts invoice was voided or had this line removed.
    const taken = (await loadInvoicesForJob(jobId)).filter((invoice) =>
      invoice.id.startsWith(id),
    ).length;
    if (taken) id = `${id}-${taken}`;
  } catch {
    return stop("Couldn't load the parts. Try again.");
  }
  const draft = emptyInvoice({
    id,
    customerId: source.customerId,
    siteId: source.siteId,
    taxRateBps: source.taxRateBps,
    lineItems: lines,
    memo: `Parts used on the job billed on invoice ${formatInvoiceNumber(source.number)}`,
  });
  return createInvoiceRecord({
    ...draft,
    dueDate: customerDueDate(source.customerId, draft.issueDate),
  });
}
