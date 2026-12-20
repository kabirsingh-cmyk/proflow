/**
 * Job retention (retainage) math. Amounts are integer cents.
 * Held / Still to bill are pre-tax. Tax on an invoice follows the money:
 * retention comes off the lines first, then tax is rate × the remaining subtotal.
 */

export type RetentionLine = {
  id?: string;
  description?: string;
  quantity?: number;
  unitCents?: number;
  heading?: boolean;
  isRetention?: boolean;
  isRetentionRelease?: boolean;
  isDeposit?: boolean;
  isCredit?: boolean;
};

export type RetentionInvoice = {
  id?: string;
  status: string;
  jobId?: string | null;
  lineItems: RetentionLine[];
  taxRateBps?: number;
  taxCents?: number | null;
  retentionBps?: number;
  isRetentionRelease?: boolean;
  amountPaidCents?: number;
};

/** Half-up for a non-negative amount, matching Math.round. */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value + 0.5);
}

export function isRetentionLine(line: RetentionLine | null | undefined): boolean {
  return Boolean(line?.isRetention);
}

export function isRetentionReleaseLine(line: RetentionLine | null | undefined): boolean {
  return Boolean(line?.isRetentionRelease);
}

export function isSystemRetentionLine(line: RetentionLine | null | undefined): boolean {
  return isRetentionLine(line) || isRetentionReleaseLine(line);
}

function lineCents(line: RetentionLine): number {
  if (line.heading) return 0;
  const qty = Number.isFinite(line.quantity) ? Number(line.quantity) : 0;
  const unit = Number.isFinite(line.unitCents) ? Number(line.unitCents) : 0;
  return Math.round(qty * unit);
}

/**
 * Work the retention percent applies to: every line except retention,
 * release, deposit, and credit lines. Discounts (negative lines) are included.
 */
export function retentionBaseCents(lines: RetentionLine[]): number {
  return lines.reduce((sum, line) => {
    if (isSystemRetentionLine(line) || line.isDeposit || line.isCredit) return sum;
    return sum + lineCents(line);
  }, 0);
}

/** Cents withheld. Zero when the rate is off or the base is not positive. */
export function retentionHeldOnInvoiceCents(baseCents: number, retentionBps: number): number {
  if (!Number.isFinite(baseCents) || baseCents <= 0) return 0;
  if (!Number.isFinite(retentionBps) || retentionBps <= 0) return 0;
  return roundHalfUp((baseCents * retentionBps) / 10000);
}

export function retentionPercentLabel(bps: number): string {
  const pct = bps / 100;
  const text = Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${text}%`;
}

export function retentionLineDescription(bps: number): string {
  return `Retention held (${retentionPercentLabel(bps)})`;
}

export function retentionLineAmountCents(lines: RetentionLine[]): number {
  return lines.reduce((sum, line) => (isRetentionLine(line) ? sum + lineCents(line) : sum), 0);
}

/** Positive cents held on this invoice (the retention line is stored negative). */
export function invoiceRetentionHeldCents(invoice: Pick<RetentionInvoice, "lineItems">): number {
  return Math.max(0, -retentionLineAmountCents(invoice.lineItems));
}

export function invoiceHasRetentionLine(invoice: Pick<RetentionInvoice, "lineItems">): boolean {
  return invoice.lineItems.some((line) => isRetentionLine(line));
}

/**
 * Amount due now: every line, including the negative retention line, plus tax,
 * minus payments and credits. Paid and void invoices owe nothing.
 */
export function invoiceAmountDueNowCents(invoice: {
  status: string;
  lineItems: RetentionLine[];
  taxRateBps?: number;
  taxCents?: number | null;
  amountPaidCents?: number;
  creditAppliedCents?: number;
}): number {
  if (invoice.status === "paid" || invoice.status === "void") return 0;
  const lines = invoice.lineItems.reduce((sum, line) => sum + lineCents(line), 0);
  let tax = 0;
  if (typeof invoice.taxCents === "number" && Number.isFinite(invoice.taxCents)) {
    tax = invoice.taxCents;
  } else {
    const bps = Number.isFinite(invoice.taxRateBps) ? Number(invoice.taxRateBps) : 0;
    tax = Math.round((lines * bps) / 10000);
  }
  const paid = Number.isFinite(invoice.amountPaidCents) ? Number(invoice.amountPaidCents) : 0;
  const credit = Number.isFinite(invoice.creditAppliedCents) ? Number(invoice.creditAppliedCents) : 0;
  return Math.max(0, lines + tax - paid - credit);
}

/**
 * Revenue on an invoice: work at full value. Retention and release lines
 * are not revenue. Pre-tax.
 */
export function invoiceRevenueCents(invoice: Pick<RetentionInvoice, "lineItems">): number {
  return invoice.lineItems.reduce((sum, line) => {
    if (isSystemRetentionLine(line)) return sum;
    return sum + lineCents(line);
  }, 0);
}

/** Statuses that count toward Held. Draft and void do not. Part-paid stays sent/overdue/paid. */
export function statusCountsTowardHeld(status: string): boolean {
  return status !== "draft" && status !== "void";
}

/**
 * Held = Σ retention lines on job invoices whose status is not draft or void.
 */
export function jobHeldCents(invoices: RetentionInvoice[], jobId: string): number {
  let held = 0;
  for (const invoice of invoices) {
    if (invoice.jobId !== jobId) continue;
    if (invoice.isRetentionRelease) continue;
    if (!statusCountsTowardHeld(invoice.status)) continue;
    held += invoiceRetentionHeldCents(invoice);
  }
  return held;
}

export function invoiceReleaseBilledCents(invoice: Pick<RetentionInvoice, "lineItems">): number {
  return invoice.lineItems.reduce((sum, line) => {
    if (!isRetentionReleaseLine(line)) return sum;
    return sum + Math.max(0, lineCents(line));
  }, 0);
}

/** Release billed = Σ release lines on sent, overdue, or paid release invoices. Drafts do not count. */
export function jobReleaseBilledCents(invoices: RetentionInvoice[], jobId: string): number {
  let billed = 0;
  for (const invoice of invoices) {
    if (invoice.jobId !== jobId) continue;
    if (!invoice.isRetentionRelease) continue;
    if (!statusCountsTowardHeld(invoice.status)) continue;
    billed += invoiceReleaseBilledCents(invoice);
  }
  return billed;
}

export function stillToBillCents(heldCents: number, releaseBilledCents = 0): number {
  return Math.max(0, heldCents - releaseBilledCents);
}

export function jobStillToBillCents(invoices: RetentionInvoice[], jobId: string): number {
  return stillToBillCents(jobHeldCents(invoices, jobId), jobReleaseBilledCents(invoices, jobId));
}

/**
 * Payments recorded on sent release invoices. Display only.
 * Tax included, so this is cash collected, not the pre-tax Held / billed figures.
 * The panel labels it "Collected (incl. tax)". job_retention_summary sums the same payments.
 */
export function jobRetentionCollectedCents(invoices: RetentionInvoice[], jobId: string): number {
  let collected = 0;
  for (const invoice of invoices) {
    if (invoice.jobId !== jobId) continue;
    if (!invoice.isRetentionRelease) continue;
    if (!statusCountsTowardHeld(invoice.status)) continue;
    const paid = Number.isFinite(invoice.amountPaidCents) ? Number(invoice.amountPaidCents) : 0;
    collected += Math.max(0, paid);
  }
  return collected;
}

export function releasedOverHeldCents(heldCents: number, releaseBilledCents: number): number {
  return Math.max(0, releaseBilledCents - heldCents);
}

/** YYYY-MM-DD that is a real calendar date. */
export function parseRetentionIssueDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

function releaseNumberLabel(numbers: number[]): string {
  const labels = numbers.map((n) => `Release ${n}`);
  if (labels.length === 1) return labels[0] ?? "Release";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

/**
 * Warning before voiding a work invoice whose held retention is already released.
 * Null when voiding would not leave the job over-released. Does not block the void.
 */
export function releasedRetentionVoidWarning(
  invoice: RetentionInvoice & { id?: string; retentionReleaseNumber?: number | null },
  invoices: Array<RetentionInvoice & { retentionReleaseNumber?: number | null }>,
  formatMoney: (cents: number) => string,
): string | null {
  if (invoice.isRetentionRelease || !invoice.jobId) return null;
  if (!statusCountsTowardHeld(invoice.status)) return null;
  const heldOnThis = invoiceRetentionHeldCents(invoice);
  if (heldOnThis <= 0) return null;

  const jobId = invoice.jobId;
  const held = jobHeldCents(invoices, jobId);
  const billed = jobReleaseBilledCents(invoices, jobId);
  const heldAfter = Math.max(0, held - heldOnThis);
  if (billed <= heldAfter) return null;

  const already = Math.min(heldOnThis, billed - heldAfter);
  if (already <= 0) return null;

  const numbers = invoices
    .filter(
      (item) =>
        item.jobId === jobId &&
        item.isRetentionRelease &&
        statusCountsTowardHeld(item.status) &&
        typeof item.retentionReleaseNumber === "number" &&
        item.retentionReleaseNumber > 0,
    )
    .map((item) => item.retentionReleaseNumber as number)
    .sort((a, b) => a - b);
  const onRelease = numbers.length > 0 ? releaseNumberLabel(numbers) : "a retention release";
  return `${formatMoney(already)} of this invoice's retention has already been billed on ${onRelease}. Voiding leaves the job over-released.`;
}

/**
 * Draft release amount. Percent follows Still to bill.
 * 100%, or a rounded amount that meets Still to bill, takes the remainder.
 * A fixed basis is clamped to Still to bill. Zero Still to bill bills nothing.
 */
export function releaseAmountCents(
  stillToBill: number,
  basis: "percent" | "fixed",
  bps: number | null,
  fixedCents: number | null,
): number {
  if (!Number.isFinite(stillToBill) || stillToBill <= 0) return 0;
  if (basis === "fixed") {
    if (fixedCents == null || !Number.isFinite(fixedCents) || fixedCents <= 0) return 0;
    return Math.min(Math.round(fixedCents), stillToBill);
  }
  if (bps == null || !Number.isFinite(bps) || bps < 1) return 0;
  if (bps >= 10000) return stillToBill;
  const amount = roundHalfUp((stillToBill * bps) / 10000);
  if (amount >= stillToBill) return stillToBill;
  return amount;
}

export function releaseLineDescription(releaseNumber: number, jobTitle: string): string {
  const title = jobTitle.trim() || "Job";
  return `Retention release ${releaseNumber} — ${title}`;
}

export function releaseListLabel(releaseNumber: number | null | undefined, status: string): string {
  const n = releaseNumber && releaseNumber > 0 ? releaseNumber : 0;
  const base = n > 0 ? `Release ${n}` : "Release";
  return status === "void" ? `${base} (void)` : base;
}

/** Next release number: one more than the highest ever used on the job, including voids. */
export function nextReleaseNumber(used: Array<number | null | undefined>): number {
  let max = 0;
  for (const value of used) {
    if (typeof value === "number" && value > max) max = value;
  }
  return max + 1;
}

export const MIXED_RETENTION_TAX_MESSAGE =
  "This job's invoices use different tax rates. Bill this retention as a normal invoice.";
export const NOTHING_LEFT_TO_RELEASE_MESSAGE = "Nothing left to release";

/** Tax rate shared by the job's held invoices. Null when none are held. */
export function heldInvoiceTaxBps(
  invoices: Array<RetentionInvoice & { taxRateBps?: number }>,
  jobId: string,
): number | null {
  const rates = new Set<number>();
  for (const invoice of invoices) {
    if (invoice.jobId !== jobId) continue;
    if (invoice.isRetentionRelease) continue;
    if (!statusCountsTowardHeld(invoice.status)) continue;
    if (invoiceRetentionHeldCents(invoice) <= 0) continue;
    rates.add(Number.isFinite(invoice.taxRateBps) ? Number(invoice.taxRateBps) : 0);
  }
  if (rates.size === 0) return null;
  if (rates.size > 1) {
    throw new Error(MIXED_RETENTION_TAX_MESSAGE);
  }
  return [...rates][0] ?? null;
}

export function orgStillToBillCents(invoices: RetentionInvoice[], jobIds: string[]): number {
  return jobIds.reduce((sum, jobId) => sum + jobStillToBillCents(invoices, jobId), 0);
}

export function retentionDueNowNote(heldCents: number, formatMoney: (cents: number) => string): string {
  return `Retention held: ${formatMoney(heldCents)} — payable after job completion`;
}

/**
 * Rate the form should preview. A snapshotted invoice keeps its own rate.
 * A new job invoice has not been snapshotted yet, so the job rate is the preview.
 */
export function previewRetentionBps(
  invoice: {
    jobId?: string | null;
    retentionBps?: number;
    retentionSnapshotted?: boolean;
    isRetentionRelease?: boolean;
  },
  jobRetentionBps?: number | null,
): number {
  if (!invoice.jobId || invoice.isRetentionRelease) return 0;
  if (invoice.retentionSnapshotted === true) return invoice.retentionBps ?? 0;
  return jobRetentionBps ?? 0;
}

/** Lines the invoice form should show, including the recomputed retention row. */
export function previewRetentionLines<T extends RetentionLine>(
  invoice: {
    jobId?: string | null;
    retentionBps?: number;
    retentionSnapshotted?: boolean;
    isRetentionRelease?: boolean;
    lineItems: T[];
  },
  jobRetentionBps?: number | null,
): T[] {
  const rate = previewRetentionBps(invoice, jobRetentionBps);
  const work = invoice.lineItems.filter((line) => !isSystemRetentionLine(line));
  if (!invoice.jobId || rate <= 0 || invoice.isRetentionRelease) return work;
  const held = retentionHeldOnInvoiceCents(retentionBaseCents(work), rate);
  const existing = invoice.lineItems.find((line) => line.isRetention);
  const retentionLine = {
    id: existing?.id ?? "line-retention-preview",
    description: retentionLineDescription(rate),
    quantity: 1,
    unitCents: -held,
    isRetention: true,
  } as T;
  return [...work, retentionLine];
}

/** Client writes must keep system retention lines exactly as loaded. */
export function withPreservedRetentionLines<T extends RetentionLine>(
  edited: T[],
  loaded: T[],
): T[] {
  const work = edited.filter((line) => !isSystemRetentionLine(line));
  const system = loaded.filter((line) => isSystemRetentionLine(line));
  return [...work, ...system];
}

export const RETENTION_QBO_BLOCK_MESSAGE = "Retention isn't sent to QuickBooks yet.";
export const INVOICE_HAS_PAYMENTS_MESSAGE =
  "This invoice has payments. Issue a credit memo instead.";

export function invoiceHasRetentionReleaseLine(
  invoice: Pick<RetentionInvoice, "lineItems" | "isRetentionRelease">,
): boolean {
  return Boolean(invoice.isRetentionRelease) || invoice.lineItems.some((line) => isRetentionReleaseLine(line));
}

export function invoiceSaveErrorMessage(raw: string): string {
  if (/has payments/i.test(raw)) return INVOICE_HAS_PAYMENTS_MESSAGE;
  return raw;
}
