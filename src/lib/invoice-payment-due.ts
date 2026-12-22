/**
 * How much a Jobsflow invoice can still collect.
 * Issued credits reduce that amount only when QuickBooks is not connected.
 * With QuickBooks, the payment pull records the credit, so credits stay out
 * of this cap. Amounts are integer cents.
 */

export function invoiceCreditsAppliedCents(input: {
  issuedCreditCents: number;
  quickBooksConnected: boolean;
}): number {
  if (input.quickBooksConnected) return 0;
  return Math.max(0, Math.trunc(input.issuedCreditCents) || 0);
}

export function invoiceCollectibleCents(input: {
  totalCents: number;
  issuedCreditCents: number;
  quickBooksConnected: boolean;
}): number {
  const total = Math.max(0, Math.trunc(input.totalCents) || 0);
  return Math.max(0, total - invoiceCreditsAppliedCents(input));
}

export function paymentStillOwedCents(input: {
  totalCents: number;
  paidCents: number;
  issuedCreditCents: number;
  quickBooksConnected: boolean;
}): number {
  const paid = Math.max(0, Math.trunc(input.paidCents) || 0);
  return Math.max(0, invoiceCollectibleCents(input) - paid);
}

export function paymentFitsStillOwed(
  amountCents: number,
  stillOwedCents: number,
): boolean {
  const amount = Math.trunc(amountCents);
  return amount > 0 && amount <= Math.max(0, Math.trunc(stillOwedCents) || 0);
}
