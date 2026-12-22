/**
 * Jobsflow books after Stripe has already moved money back.
 * These helpers only decide the cents that should remain recorded.
 * They do not create refunds.
 */

export function disputeHoldsFunds(status: string | null | undefined): boolean {
  return (
    status === "needs_response" ||
    status === "under_review" ||
    status === "lost"
  );
}

export function disputeHeldCents(
  disputes: Array<{ status?: string | null; amount?: number | null }>,
): number {
  let held = 0;
  for (const dispute of disputes) {
    if (!disputeHoldsFunds(dispute.status)) continue;
    const amount = typeof dispute.amount === "number" ? dispute.amount : 0;
    if (amount > 0) held += Math.trunc(amount);
  }
  return held;
}

/** Cents Stripe still holds for the shop on this charge. */
export function stripeChargeCollectedCents(input: {
  amountCents: number;
  amountRefundedCents: number;
  disputeHeldCents: number;
}): number {
  const amount = Math.max(0, Math.trunc(input.amountCents) || 0);
  const refunded = Math.max(0, Math.trunc(input.amountRefundedCents) || 0);
  const held = Math.max(0, Math.trunc(input.disputeHeldCents) || 0);
  return Math.max(0, amount - refunded - held);
}

/** Never record more than the payment that was originally booked. */
export function stripePaymentAmountToKeep(input: {
  originalCents: number;
  collectedCents: number;
}): number {
  const original = Math.max(0, Math.trunc(input.originalCents) || 0);
  const collected = Math.max(0, Math.trunc(input.collectedCents) || 0);
  return Math.min(original, collected);
}
