/**
 * Credit memo math with no app imports, so the unit tests can load it.
 * Amounts are cents. Tax rounds the same way invoices do.
 */

export type CreditMemoMathLine = {
  description: string;
  quantity: number;
  unitCents: number;
};

export function formatCreditMemoNumber(number: number): string {
  return `CM-${number}`;
}

export function formatCreditMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

export function creditMemoLineCents(line: Pick<CreditMemoMathLine, "quantity" | "unitCents">): number {
  const qty = Number.isFinite(line.quantity) ? line.quantity : 0;
  const unit = Number.isFinite(line.unitCents) ? line.unitCents : 0;
  return Math.round(qty * unit);
}

export function creditMemoSubtotalCents(memo: { lineItems: CreditMemoMathLine[] }): number {
  return memo.lineItems.reduce((sum, line) => sum + creditMemoLineCents(line), 0);
}

export function creditMemoTaxCents(memo: {
  lineItems: CreditMemoMathLine[];
  taxRateBps: number;
}): number {
  const subtotal = creditMemoSubtotalCents(memo);
  const bps = Number.isFinite(memo.taxRateBps) ? memo.taxRateBps : 0;
  return Math.round((subtotal * bps) / 10000);
}

export function creditMemoTotalCents(memo: {
  lineItems: CreditMemoMathLine[];
  taxRateBps: number;
}): number {
  return creditMemoSubtotalCents(memo) + creditMemoTaxCents(memo);
}

export function creditMemoLinesArePositive(lines: CreditMemoMathLine[]): boolean {
  if (!lines.length) return false;
  return lines.every((line) => {
    const qty = Number.isFinite(line.quantity) ? line.quantity : 0;
    const unit = Number.isFinite(line.unitCents) ? line.unitCents : 0;
    return qty > 0 && unit > 0 && Boolean(line.description.trim());
  });
}

/**
 * Remaining balance plus what has already been paid, minus credits already issued.
 * A paid invoice can still take a credit up to its total.
 */
export function creditRoomCents(input: {
  status: string;
  totalCents: number;
  paidCents: number;
  issuedCreditCents: number;
}): number {
  const remaining =
    input.status === "paid" || input.status === "void"
      ? 0
      : Math.max(0, input.totalCents - input.paidCents);
  const paidForCap =
    input.status === "paid" ? Math.max(input.paidCents, input.totalCents) : input.paidCents;
  return Math.max(0, remaining + paidForCap - Math.max(0, input.issuedCreditCents));
}

export function creditFitsAmount(creditTotalCents: number, roomCents: number): boolean {
  return creditTotalCents > 0 && creditTotalCents <= roomCents;
}

/** What's still owed after payments and credits. Never below zero. Paid and void owe nothing. */
export function balanceAfterCredits(input: {
  status: string;
  totalCents: number;
  paidCents: number;
  creditAppliedCents: number;
}): number {
  if (input.status === "paid" || input.status === "void") return 0;
  return Math.max(0, input.totalCents - input.paidCents - input.creditAppliedCents);
}

export function portalCreditMemoLine(memo: {
  number: number;
  lineItems: CreditMemoMathLine[];
  taxRateBps: number;
  issuedAt: string | null;
}): string {
  const when = memo.issuedAt
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "America/Los_Angeles",
      }).format(new Date(memo.issuedAt))
    : "";
  const amount = formatCreditMoney(creditMemoTotalCents(memo));
  return when
    ? `Credit ${formatCreditMemoNumber(memo.number)} for ${amount} on ${when}`
    : `Credit ${formatCreditMemoNumber(memo.number)} for ${amount}`;
}
