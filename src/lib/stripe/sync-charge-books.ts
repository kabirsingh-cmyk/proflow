import type Stripe from "stripe";
import {
  disputeHeldCents,
  stripeChargeCollectedCents,
} from "@/lib/stripe/charge-books";
import { connectCheckoutAccountMatches } from "@/lib/stripe/connect-checkout-account";
import { jobPaymentIds } from "@/lib/stripe/job-payment";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

function paymentIntentId(
  value: string | Stripe.PaymentIntent | null | undefined,
): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && typeof value.id === "string") {
    return value.id;
  }
  return null;
}

/** Cents Stripe still holds for the shop on this charge, after refunds and disputes. */
export async function stripeChargeCollectedOnAccount(
  stripe: Stripe,
  connectedAccountId: string,
  charge: Stripe.Charge,
): Promise<number> {
  const disputes = await stripe.disputes.list(
    { charge: charge.id, limit: 20 },
    { stripeAccount: connectedAccountId },
  );
  return stripeChargeCollectedCents({
    amountCents: charge.amount,
    amountRefundedCents: charge.amount_refunded,
    disputeHeldCents: disputeHeldCents(disputes.data),
  });
}

function chargeId(value: string | Stripe.Charge | null | undefined): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && typeof value.id === "string") {
    return value.id;
  }
  return null;
}

/**
 * Record money Stripe already returned or held. Does not create a refund.
 * Unknown charges (not a Jobsflow invoice payment) are ignored.
 */
export async function syncConnectChargeBooks(
  stripe: Stripe,
  admin: Admin,
  input: {
    connectedAccountId: string;
    charge?: Stripe.Charge | null;
    chargeId?: string | null;
    dispute?: Stripe.Dispute | null;
  },
): Promise<void> {
  const accountId = input.connectedAccountId.trim();
  if (!accountId) return;

  let charge = input.charge ?? null;
  const id =
    charge?.id ||
    input.chargeId ||
    chargeId(input.dispute?.charge) ||
    null;
  if (!charge && id) {
    charge = await stripe.charges.retrieve(id, { stripeAccount: accountId });
  }
  if (!charge) return;

  const piId = paymentIntentId(charge.payment_intent);
  if (!piId) return;

  const sessions = await stripe.checkout.sessions.list(
    { payment_intent: piId, limit: 1 },
    { stripeAccount: accountId },
  );
  const session = sessions.data[0];
  if (!session) return;

  const ids = jobPaymentIds(session.metadata);
  if (!ids) return;

  const { data: connection, error: connectionError } = await admin
    .from("stripe_connections")
    .select("stripe_account_id")
    .eq("organization_id", ids.workspaceId)
    .maybeSingle();
  if (connectionError) throw new Error(connectionError.message);
  if (!connectCheckoutAccountMatches(connection?.stripe_account_id, accountId)) {
    return;
  }

  const collected = await stripeChargeCollectedOnAccount(
    stripe,
    accountId,
    charge,
  );

  const { error } = await admin.rpc("sync_stripe_invoice_payment", {
    p_org: ids.workspaceId,
    p_stripe_session_id: session.id,
    p_collected_cents: collected,
  });
  if (error) throw new Error(error.message);
}
