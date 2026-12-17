import type Stripe from "stripe";

/**
 * Standard connected-account create params.
 * Stripe collects requirements, pays fees, owns payment losses, and the
 * contractor gets the full Stripe Dashboard. Do not set type: "express".
 */
export function standardConnectAccountParams(
  organizationId: string,
): Stripe.AccountCreateParams {
  return {
    controller: {
      losses: { payments: "stripe" },
      fees: { payer: "account" },
      stripe_dashboard: { type: "full" },
      requirement_collection: "stripe",
    },
    capabilities: {
      card_payments: { requested: true },
    },
    metadata: {
      jobsflow_org_id: organizationId,
    },
  };
}

export const STRIPE_DASHBOARD_URL = "https://dashboard.stripe.com";
