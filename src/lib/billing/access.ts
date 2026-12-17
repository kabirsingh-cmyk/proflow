/** Server-side subscription access. The client never decides this. */

export type WorkspaceSubscriptionStatus =
  | "none"
  | "incomplete"
  | "incomplete_expired"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused"
  | "expired";

export type BillingAccessLevel = "full" | "grace" | "readonly";

export type BillingAccessInput = {
  status: string | null | undefined;
  trialEndsAt?: string | null;
  stripeSubscriptionId?: string | null;
  now?: Date;
};

export function trialStillOpen(
  trialEndsAt: string | null | undefined,
  now = new Date(),
): boolean {
  if (!trialEndsAt) return false;
  const ends = Date.parse(trialEndsAt);
  return Number.isFinite(ends) && ends > now.getTime();
}

/**
 * Effective status for display and gating.
 * An in-app trial with no Stripe subscription expires when trial_ends_at passes.
 */
export function effectiveBillingStatus(
  input: BillingAccessInput,
): WorkspaceSubscriptionStatus {
  const status = normalizeSubscriptionStatus(input.status);
  const hasSubscription = Boolean(input.stripeSubscriptionId);
  if (
    !hasSubscription &&
    (status === "trialing" || status === "none") &&
    input.trialEndsAt &&
    !trialStillOpen(input.trialEndsAt, input.now)
  ) {
    return "expired";
  }
  if (
    !hasSubscription &&
    (status === "none" || status === "trialing") &&
    trialStillOpen(input.trialEndsAt, input.now)
  ) {
    return "trialing";
  }
  return status;
}

/**
 * trialing / active = full writes.
 * past_due = grace (writes stay open, banner shows).
 * canceled / expired / no usable trial = read-only.
 * A missing row stays writable so a deploy ahead of the trial backfill
 * does not lock every shop.
 */
export function billingAccessLevel(input: BillingAccessInput): BillingAccessLevel {
  if (input.status == null && !input.trialEndsAt && !input.stripeSubscriptionId) {
    return "full";
  }
  const status = effectiveBillingStatus(input);
  if (status === "active" || status === "trialing") return "full";
  if (status === "past_due") return "grace";
  if (status === "none" && !input.trialEndsAt) return "full";
  return "readonly";
}

export function subscriptionAllowsWrite(input: BillingAccessInput): boolean {
  return billingAccessLevel(input) !== "readonly";
}

/** @deprecated Use subscriptionAllowsWrite. Kept for call sites that only have a status. */
export function subscriptionAllowsAccess(
  status: string | null | undefined,
): boolean {
  return subscriptionAllowsWrite({ status });
}

export function subscriptionShowsPastDueBanner(
  status: string | null | undefined,
): boolean {
  return status === "past_due";
}

export function normalizeSubscriptionStatus(
  status: string | null | undefined,
): WorkspaceSubscriptionStatus {
  switch (status) {
    case "incomplete":
    case "incomplete_expired":
    case "trialing":
    case "active":
    case "past_due":
    case "canceled":
    case "unpaid":
    case "paused":
    case "none":
    case "expired":
      return status;
    default:
      return "none";
  }
}
