import { NextResponse, type NextRequest } from "next/server";
import {
  extraUserLookupKey,
  extraUserQuantity,
  isBillingInterval,
  isBillingPlanId,
  planLookupKey,
} from "@/lib/billing/plans";
import {
  planChangeAlreadyApplied,
  subscriptionPlanChangeItems,
} from "@/lib/billing/plan-change";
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
  syncWorkspaceFromSubscription,
} from "@/lib/billing/subscription";
import { getStripe } from "@/lib/stripe/client";
import { isStripeConfigured } from "@/lib/stripe/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

function lookupKeyOf(price: string | { lookup_key?: string | null }): string | null {
  if (typeof price === "string") return null;
  return price.lookup_key?.trim() || null;
}

/**
 * Change plan or interval on the platform subscription.
 * Updates the base plan and extra-user items together. The Customer Portal
 * stays for cancel, cards, and invoices.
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
        error: "Sign in to a live workspace to change plans.",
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
    if (
      !existing?.stripe_subscription_id ||
      existing.status === "canceled" ||
      existing.status === "incomplete_expired"
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Subscribe to a plan before changing it.",
          code: "no_subscription",
        },
        { status: 400 },
      );
    }

    const subscription = await stripe.subscriptions.retrieve(
      existing.stripe_subscription_id,
      { expand: ["items.data.price"] },
    );
    const items = subscription.items.data.map((item) => ({
      id: item.id,
      lookupKey: lookupKeyOf(item.price),
      quantity: item.quantity ?? 1,
    }));
    const userCount = await countBillableUsers(admin, orgId);
    const extraQuantity = extraUserQuantity(userCount);
    const wantedPlanKey = planLookupKey(body.plan, interval);
    const wantedExtraKey = extraUserLookupKey(interval);

    if (
      planChangeAlreadyApplied({
        items,
        planLookupKey: wantedPlanKey,
        extraUserLookupKey: wantedExtraKey,
        extraQuantity,
      })
    ) {
      return NextResponse.json({ ok: true, unchanged: true });
    }

    const prices = await listBillingPrices(stripe);
    const planPrice = requirePlanPrice(prices, body.plan, interval);
    const extraPrice = requireExtraUserPrice(prices, interval);
    const changes = subscriptionPlanChangeItems({
      items,
      planPriceId: planPrice.id,
      extraUserPriceId: extraPrice.id,
      extraQuantity,
    });

    // Platform account. Do not pass { stripeAccount }.
    const updated = await stripe.subscriptions.update(subscription.id, {
      items: changes,
      proration_behavior: "create_prorations",
      metadata: {
        type: "subscription",
        workspace_id: orgId,
        plan: body.plan,
        interval,
      },
      expand: ["items.data.price"],
    });
    await syncWorkspaceFromSubscription(admin, orgId, updated);
    return NextResponse.json({
      ok: true,
      plan: body.plan,
      interval,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not change the plan.",
      },
      { status: 500 },
    );
  }
}
