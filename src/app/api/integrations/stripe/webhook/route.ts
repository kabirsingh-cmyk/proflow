import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { isConnectStripeEvent } from "@/lib/billing/events";
import { handlePlatformBillingEvent } from "@/lib/billing/webhook";
import { getStripe } from "@/lib/stripe/client";
import {
  readStripeConnectionByAccount,
  updateStripeConnectionFromAccount,
} from "@/lib/stripe/connection";
import { connectCheckoutAccountMatches } from "@/lib/stripe/connect-checkout-account";
import { jobPaymentIds } from "@/lib/stripe/job-payment";
import { stripeRecordFailureNeedsRefund } from "@/lib/stripe/portal-checkout-guard";
import {
  stripeChargeCollectedOnAccount,
  syncConnectChargeBooks,
} from "@/lib/stripe/sync-charge-books";
import {
  verifyStripeWebhookEvent,
  warnStripeWebhookSecrets,
} from "@/lib/stripe/webhook";

warnStripeWebhookSecrets();
import { createAdminClient } from "@/lib/supabase/admin";
import {
  WEBHOOK_JSON_BODY_MAX_BYTES,
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readRequestTextCapped,
} from "@/lib/json-body";

/**
 * Stripe webhooks for Connect account status, Checkout payment success,
 * and platform SaaS subscription billing.
 * Endpoint: /api/integrations/stripe/webhook
 *
 * Two Dashboard destinations share this URL:
 * - Platform events (no event.account) → STRIPE_WEBHOOK_SECRET
 *   Includes Billing: checkout.session.completed (subscription),
 *   customer.subscription.*, invoice.paid, invoice.payment_failed.
 * - Connected-account events (event.account set) → STRIPE_CONNECT_WEBHOOK_SECRET
 *   checkout.session.completed here is a job or invoice payment, never a subscription.
 *   Also record Connect charge.refunded and dispute fund changes. Those handlers
 *   only update Jobsflow books for money Stripe already moved. They do not refund.
 */
export async function POST(request: NextRequest) {
  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json(
      { ok: false, error: "Stripe webhook is not configured" },
      { status: 503 },
    );
  }

  // Raw body only — constructEvent needs the exact bytes Stripe signed.
  let body = "";
  try {
    body = await readRequestTextCapped(request, WEBHOOK_JSON_BODY_MAX_BYTES);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    throw error;
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ ok: false, error: "Missing signature" }, { status: 400 });
  }

  const verified = verifyStripeWebhookEvent(stripe, body, signature);
  if (!verified.ok) {
    if (verified.error === "not_configured") {
      return NextResponse.json(
        { ok: false, error: "Stripe webhook is not configured" },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false, error: "Bad signature" }, { status: 400 });
  }

  const event = verified.event;
  const connectedAccountId =
    typeof event.account === "string" && event.account.trim()
      ? event.account.trim()
      : null;

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }

  try {
    // SaaS Billing lives on the platform account. Connect events never enter here.
    if (!isConnectStripeEvent(event.account)) {
      const handled = await handlePlatformBillingEvent(stripe, admin, event);
      if (handled) {
        return NextResponse.json({ ok: true, received: true });
      }
    }

    switch (event.type) {
      case "account.updated":
      case "capability.updated": {
        let account: Stripe.Account;
        if (event.type === "account.updated") {
          account = event.data.object as Stripe.Account;
        } else {
          const cap = event.data.object as Stripe.Capability;
          const accountRef = cap.account;
          const accountId =
            (typeof accountRef === "string" ? accountRef : accountRef?.id) ||
            connectedAccountId;
          if (!accountId) {
            throw new Error("capability.updated missing account id");
          }
          account = await stripe.accounts.retrieve(accountId);
        }
        const row = await readStripeConnectionByAccount(admin, account.id);
        if (row) {
          await updateStripeConnectionFromAccount(
            admin,
            row.organization_id,
            account,
          );
        }
        break;
      }
      case "checkout.session.completed": {
        // Connected-account Checkout is a job/invoice payment.
        // Platform subscription Checkout was already handled above.
        if (!connectedAccountId) break;
        await handleCheckoutCompleted(
          stripe,
          admin,
          event.data.object as Stripe.Checkout.Session,
          connectedAccountId,
        );
        break;
      }
      case "charge.refunded": {
        if (!connectedAccountId) break;
        await syncConnectChargeBooks(stripe, admin, {
          connectedAccountId,
          charge: event.data.object as Stripe.Charge,
        });
        break;
      }
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed":
      case "charge.dispute.funds_withdrawn":
      case "charge.dispute.funds_reinstated": {
        if (!connectedAccountId) break;
        const dispute = event.data.object as Stripe.Dispute;
        await syncConnectChargeBooks(stripe, admin, {
          connectedAccountId,
          dispute,
        });
        break;
      }
      default:
        break;
    }
  } catch (err) {
    console.error("[stripe webhook]", event.type, verified.source, err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Webhook handler failed",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, received: true });
}

async function handleCheckoutCompleted(
  stripe: Stripe,
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  session: Stripe.Checkout.Session,
  connectedAccountId: string,
) {
  if (!connectedAccountId) return;
  if (session.metadata?.type === "subscription") return;
  if (session.mode !== "payment" || session.payment_status !== "paid") return;

  const ids = jobPaymentIds(session.metadata);
  if (!ids) {
    console.error("[stripe webhook] checkout missing Jobsflow metadata", session.id);
    return;
  }
  const orgId = ids.workspaceId;
  const invoiceId = ids.invoiceId;

  const { data: connection, error: connectionError } = await admin
    .from("stripe_connections")
    .select("stripe_account_id")
    .eq("organization_id", orgId)
    .maybeSingle();
  if (connectionError) throw new Error(connectionError.message);
  if (
    !connectCheckoutAccountMatches(
      connection?.stripe_account_id,
      connectedAccountId,
    )
  ) {
    console.warn(
      "[stripe webhook] checkout account does not match workspace",
      session.id,
      orgId,
      connectedAccountId,
    );
    return;
  }

  const amount =
    typeof session.amount_total === "number" ? session.amount_total : 0;
  if (amount <= 0) return;

  const receivedOn = new Date().toISOString().slice(0, 10);
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!paymentIntentId) {
    throw new Error("Paid card session has no payment intent");
  }
  const intent = await stripe.paymentIntents.retrieve(
    paymentIntentId,
    { expand: ["latest_charge"] },
    { stripeAccount: connectedAccountId },
  );
  let charge = intent.latest_charge;
  if (typeof charge === "string" && charge.trim()) {
    charge = await stripe.charges.retrieve(charge, {
      stripeAccount: connectedAccountId,
    });
  }
  if (!charge || typeof charge === "string") {
    throw new Error("Paid card session has no charge");
  }
  const collected = await stripeChargeCollectedOnAccount(
    stripe,
    connectedAccountId,
    charge,
  );
  const recordCents = Math.min(collected, amount);
  if (recordCents <= 0) {
    await rememberUncollectedCheckout(
      admin,
      orgId,
      invoiceId,
      session.id,
      amount,
      receivedOn,
    );
    return;
  }

  const { error } = await admin.rpc("record_stripe_invoice_payment", {
    p_org: orgId,
    p_invoice_id: invoiceId,
    p_amount_cents: recordCents,
    p_received_on: receivedOn,
    p_stripe_session_id: session.id,
  });
  if (error) {
    // Money was taken. Do not report success when the payment row is missing.
    if (stripeRecordFailureNeedsRefund(error.message)) {
      await refundUnrecordedCheckout(
        stripe,
        admin,
        session,
        connectedAccountId,
        orgId,
        invoiceId,
        amount,
        receivedOn,
      );
      return;
    }
    throw new Error(error.message);
  }
}

async function rememberUncollectedCheckout(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  orgId: string,
  invoiceId: string,
  sessionId: string,
  originalCents: number,
  receivedOn: string,
) {
  const { error } = await admin.from("stripe_invoice_charges").upsert(
    {
      organization_id: orgId,
      session_id: sessionId,
      invoice_id: invoiceId,
      original_cents: originalCents,
      last_collected_cents: 0,
      received_on: receivedOn,
    },
    { onConflict: "organization_id,session_id", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}

async function refundUnrecordedCheckout(
  stripe: Stripe,
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  session: Stripe.Checkout.Session,
  connectedAccountId: string,
  orgId: string,
  invoiceId: string,
  originalCents: number,
  receivedOn: string,
) {
  const paymentIntent =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!paymentIntent) {
    throw new Error(
      "Card payment could not be recorded and no payment intent was available to refund",
    );
  }
  try {
    await stripe.refunds.create(
      { payment_intent: paymentIntent },
      {
        stripeAccount: connectedAccountId,
        idempotencyKey: `portal-refund:${session.id}`,
      },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Refund failed";
    if (!/already been refunded|charge_already_refunded/i.test(message)) {
      throw new Error(
        `Card payment could not be recorded and the refund failed: ${message}`,
      );
    }
  }
  await rememberUncollectedCheckout(
    admin,
    orgId,
    invoiceId,
    session.id,
    originalCents,
    receivedOn,
  );
  console.warn(
    "[stripe webhook] refunded a card payment that could not be recorded",
    session.id,
  );
}
