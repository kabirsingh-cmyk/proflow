import { NextResponse, type NextRequest } from "next/server";
import { billingAccessLevel } from "@/lib/billing/access";
import {
  checkoutTrialEndUnix,
  subscriptionCheckoutSessionParams,
} from "@/lib/billing/checkout-params";
import { isBillingInterval, isBillingPlanId } from "@/lib/billing/plans";
import {
  listBillingPrices,
  requireExtraUserPrice,
  requirePlanPrice,
} from "@/lib/billing/prices";
import { countBillableUsers } from "@/lib/billing/seats";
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
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Create a Stripe Checkout Session for Jobsflow SaaS billing.
 * Platform account only — never pass stripeAccount.
 */
export async function POST(request: NextRequest) {
  let body: {
    orgId?: string;
    plan?: string;
    interval?: string;
  };
  try {
    body = (await readJsonBodyOrEmpty(request)) as {
    orgId?: string;
    plan?: string;
    interval?: string;
  };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {} as {
    orgId?: string;
    plan?: string;
    interval?: string;
  };
  }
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
  const interval = isBillingInterval(body.interval) ? body.interval : "monthly";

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
    const access = billingAccessLevel({
      status: existing?.status ?? null,
      trialEndsAt: existing?.trial_ends_at,
      stripeSubscriptionId: existing?.stripe_subscription_id,
    });
    if (
      existing?.stripe_subscription_id &&
      access !== "readonly" &&
      existing.status !== "canceled" &&
      existing.status !== "none"
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "This workspace already has a subscription. Change the plan on Plan & billing.",
          code: "already_subscribed",
        },
        { status: 409 },
      );
    }

    const prices = await listBillingPrices(stripe);
    const planPrice = requirePlanPrice(prices, body.plan, interval);
    const extraPrice = requireExtraUserPrice(prices, interval);
    const userCount = await countBillableUsers(admin, orgId);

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
        status: existing?.status ?? "trialing",
        trialEndsAt: existing?.trial_ends_at,
      });
    }

    const trialEndUnix =
      existing && !existing.stripe_subscription_id
        ? checkoutTrialEndUnix(existing.trial_ends_at)
        : null;

    const params = subscriptionCheckoutSessionParams({
      workspaceId: orgId,
      planId: body.plan,
      interval,
      planPriceId: planPrice.id,
      extraUserPriceId: extraPrice.id,
      userCount,
      appUrl: billingAppUrl(request.nextUrl.origin),
      customerId,
      trialEndUnix,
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
