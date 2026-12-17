export type SubscriptionCheckoutInput = {
  workspaceId: string;
  planId: "core" | "connect" | "grow";
  interval: "monthly" | "annual";
  planPriceId: string;
  extraUserPriceId: string;
  userCount: number;
  appUrl: string;
  customerId?: string | null;
  customerEmail?: string | null;
  trialEndUnix?: number | null;
};

/**
 * Platform Checkout Session params. Callers must create this on the platform
 * Stripe client and must not pass a stripeAccount request option.
 */
export function subscriptionCheckoutSessionParams(
  input: SubscriptionCheckoutInput,
) {
  const metadata = {
    type: "subscription",
    workspace_id: input.workspaceId,
    plan: input.planId,
    interval: input.interval,
  };
  const users = Number.isFinite(input.userCount) ? Math.floor(input.userCount) : 1;
  const extraQty = Math.max(0, users - 1);
  const lineItems = [
    { price: input.planPriceId, quantity: 1 },
    ...(extraQty > 0
      ? [{ price: input.extraUserPriceId, quantity: extraQty }]
      : []),
  ];
  const trialEnd =
    typeof input.trialEndUnix === "number" && input.trialEndUnix > 0
      ? input.trialEndUnix
      : null;

  return {
    mode: "subscription" as const,
    client_reference_id: input.workspaceId,
    metadata,
    subscription_data: {
      metadata: {
        type: "subscription",
        workspace_id: input.workspaceId,
        plan: input.planId,
        interval: input.interval,
      },
      ...(trialEnd ? { trial_end: trialEnd } : {}),
    },
    line_items: lineItems,
    success_url: `${input.appUrl.replace(/\/+$/, "")}/profile?billing=success#billing`,
    cancel_url: `${input.appUrl.replace(/\/+$/, "")}/profile?billing=cancel#billing`,
    ...(input.customerId
      ? { customer: input.customerId }
      : input.customerEmail
        ? { customer_email: input.customerEmail }
        : {}),
  };
}

/** Stripe rejects a trial_end sooner than 48 hours from now. */
export function checkoutTrialEndUnix(
  trialEndsAt: string | null | undefined,
  now = new Date(),
): number | null {
  if (!trialEndsAt) return null;
  const ends = Date.parse(trialEndsAt);
  if (!Number.isFinite(ends)) return null;
  const min = now.getTime() + 48 * 60 * 60 * 1000;
  if (ends < min) return null;
  return Math.floor(ends / 1000);
}
