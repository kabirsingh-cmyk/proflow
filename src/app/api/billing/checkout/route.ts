import { NextResponse, type NextRequest } from "next/server";
import { subscriptionAllowsAccess } from "@/lib/billing/access";
import { subscriptionCheckoutSessionParams } from "@/lib/billing/checkout-params";
import { isBillingPlanId, priceIdForPlan } from "@/lib/billing/plans";
import {
  billingOrgHint,
  billingScopeError,
  resolveBillingScope,
} from "@/lib/billing/scope";
import {
  readWorkspaceSubscription,
  upsertWorkspaceSubscription,
} from "@/lib/billing/subscription";
import { billingAppUrl } from "@/lib/billing/urls";
import { getStripe } from "@/lib/stripe/client";
import { isStripeConfigured } from "@/lib/stripe/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Create a Stripe Checkout Session for Jobsflow SaaS billing.
 * Platform account only — never pass stripeAccount.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    orgId?: string;
    plan?: string;
  };
  const resolved = await resolveBillingScope(
    body.orgId || billingOrgHint(request),
  );
  if (!resolved.ok) return billingScopeError(resolved);

  if (resolved.scope.kind === "local") {
    return NextResponse.json(
      {
        ok: false,
        error: "Sign in to a live workspace to subscribe.",
        code: "local_only",
      },
      { status: 400 },
    );
  }

  if (!isBillingPlanId(body.plan)) {
    return NextResponse.json(
      { ok: false, error: "Choose a plan.", code: "bad_plan" },
      { status: 400 },
    );
  }

  const priceId = priceIdForPlan(body.plan);
  if (!priceId) {
    return NextResponse.json(
      {
        ok: false,
        error: `Missing price for ${body.plan}. Set STRIPE_PRICE_${body.plan.toUpperCase()}_MONTHLY.`,
        code: "missing_price",
      },
      { status: 400 },
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Stripe is not configured.", code: "not_configured" },
      { status: 400 },
    );
  }

  const stripe = getStripe();
  const admin = createAdminClient();
  if (!stripe || !admin) {
    return NextResponse.json(
      { ok: false, error: "Billing is not configured." },
      { status: 503 },
    );
  }

  const orgId = resolved.scope.orgId;

  try {
    const existing = await readWorkspaceSubscription(admin, orgId);
    if (
      existing?.stripe_subscription_id &&
      subscriptionAllowsAccess(existing.status) &&
      existing.status !== "none"
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "This workspace already has a subscription. Use Manage billing to change plans.",
          code: "already_subscribed",
        },
        { status: 409 },
      );
    }

    let customerId = existing?.stripe_customer_id ?? null;
    if (!customerId) {
      const { data: org } = await resolved.scope.sb
        .from("organizations")
        .select("name")
        .eq("id", orgId)
        .maybeSingle();
      const { data: userData } = await resolved.scope.sb.auth.getUser();
      const customer = await stripe.customers.create({
        name: typeof org?.name === "string" ? org.name : undefined,
        email: userData.user?.email || undefined,
        metadata: {
          type: "subscription",
          workspace_id: orgId,
        },
      });
      customerId = customer.id;
      await upsertWorkspaceSubscription(admin, {
        organizationId: orgId,
        stripeCustomerId: customerId,
        status: existing?.status ?? "none",
      });
    }

    const params = subscriptionCheckoutSessionParams({
      workspaceId: orgId,
      planId: body.plan,
      priceId,
      appUrl: billingAppUrl(request.nextUrl.origin),
      customerId,
    });

    // Platform account. Do not pass { stripeAccount }.
    const session = await stripe.checkout.sessions.create(params);
    if (!session.url) {
      return NextResponse.json(
        { ok: false, error: "Stripe did not return a Checkout URL." },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true, url: session.url });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Checkout failed",
      },
      { status: 500 },
    );
  }
}
