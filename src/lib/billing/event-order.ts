/** Decide whether a Stripe billing event may change the stored workspace row. */

export type BillingEventDecision = "apply" | "stale" | "canceled";

export function billingEventIsStale(
  lastEventAt: string | null | undefined,
  eventCreated: number | null | undefined,
): boolean {
  if (!lastEventAt || typeof eventCreated !== "number" || eventCreated <= 0) {
    return false;
  }
  const last = Date.parse(lastEventAt);
  if (!Number.isFinite(last)) return false;
  return eventCreated * 1000 < last;
}

/**
 * A canceled subscription stays canceled. A later event for that same
 * subscription id cannot move the workspace back to active. A new
 * subscription id may.
 */
export function canceledBlocksBillingUpdate(input: {
  existingStatus: string | null | undefined;
  existingSubscriptionId: string | null | undefined;
  incomingSubscriptionId: string | null | undefined;
  incomingStatus: string | null | undefined;
}): boolean {
  if (input.existingStatus !== "canceled") return false;
  if (input.incomingStatus === "canceled") return false;
  const existingId = input.existingSubscriptionId?.trim() || null;
  const incomingId = input.incomingSubscriptionId?.trim() || null;
  if (incomingId && existingId && incomingId !== existingId) return false;
  return true;
}

export function decideBillingEvent(input: {
  lastEventAt?: string | null;
  eventCreated?: number | null;
  existingStatus?: string | null;
  existingSubscriptionId?: string | null;
  incomingSubscriptionId?: string | null;
  incomingStatus?: string | null;
}): BillingEventDecision {
  if (billingEventIsStale(input.lastEventAt, input.eventCreated)) return "stale";
  if (
    canceledBlocksBillingUpdate({
      existingStatus: input.existingStatus,
      existingSubscriptionId: input.existingSubscriptionId,
      incomingSubscriptionId: input.incomingSubscriptionId,
      incomingStatus: input.incomingStatus,
    })
  ) {
    return "canceled";
  }
  return "apply";
}

export function billingEventCreatedIso(eventCreated: number): string {
  return new Date(eventCreated * 1000).toISOString();
}
