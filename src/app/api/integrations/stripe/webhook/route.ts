import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe/client";
import {
  readStripeConnectionByAccount,
  updateStripeConnectionFromAccount,
} from "@/lib/stripe/connection";
import { getStripeWebhookSecret } from "@/lib/stripe/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Stripe webhooks for Connect account status + Checkout payment success.
 * Endpoint: /api/integrations/stripe/webhook
 *
 * Kabir Dashboard: point the endpoint at production host and select at least
 * account.updated, capability.updated, checkout.session.completed,
 * payment_intent.payment_failed. Signing secret → STRIPE_WEBHOOK_SECRET.
 */
export async function POST(request: NextRequest) {
  const stripe = getStripe();
  const secret = getStripeWebhookSecret();
  if (!stripe || !secret) {
    return NextResponse.json(
      { ok: false, error: "Stripe webhook is not configured" },
      { status: 503 },
    );
  }

  const body = await request.text();
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ ok: false, error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch {
    return NextResponse.json({ ok: false, error: "Bad signature" }, { status: 400 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }

  try {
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
            typeof accountRef === "string" ? accountRef : accountRef.id;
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
        await handleCheckoutCompleted(
          admin,
          event.data.object as Stripe.Checkout.Session,
        );
        break;
      }
      default:
        break;
    }
  } catch (err) {
    console.error("[stripe webhook]", event.type, err);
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
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  session: Stripe.Checkout.Session,
) {
  if (session.mode !== "payment" || session.payment_status !== "paid") return;

  const orgId = session.metadata?.jobsflow_org_id?.trim();
  const invoiceId = session.metadata?.jobsflow_invoice_id?.trim();
  if (!orgId || !invoiceId) {
    console.error("[stripe webhook] checkout missing Jobsflow metadata", session.id);
    return;
  }

  const amount =
    typeof session.amount_total === "number" ? session.amount_total : 0;
  if (amount <= 0) return;

  const receivedOn = new Date().toISOString().slice(0, 10);
  const { error } = await admin.rpc("record_stripe_invoice_payment", {
    p_org: orgId,
    p_invoice_id: invoiceId,
    p_amount_cents: amount,
    p_received_on: receivedOn,
    p_stripe_session_id: session.id,
  });
  if (error) throw new Error(error.message);
}
