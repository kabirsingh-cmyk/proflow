export type SubscriptionCheckoutInput = {
  workspaceId: string;
  planId: "core" | "connect" | "grow" | "plus";
  priceId: string;
  appUrl: string;
  customerId?: string | null;
  customerEmail?: string | null;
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
  };
  return {
    mode: "subscription" as const,
    client_reference_id: input.workspaceId,
    metadata,
    subscription_data: {
      metadata: {
        type: "subscription",
        workspace_id: input.workspaceId,
        plan: input.planId,
      },
    },
    line_items: [{ price: input.priceId, quantity: 1 }],
    success_url: `${input.appUrl.replace(/\/+$/, "")}/profile?billing=success#billing`,
    cancel_url: `${input.appUrl.replace(/\/+$/, "")}/profile?billing=cancel#billing`,
    ...(input.customerId
      ? { customer: input.customerId }
      : input.customerEmail
        ? { customer_email: input.customerEmail }
        : {}),
  };
}
