import { NextResponse, type NextRequest } from "next/server";
import {
  billingAccessLevel,
  effectiveBillingStatus,
  subscriptionShowsPastDueBanner,
} from "@/lib/billing/access";
import {
  BILLING_PLANS,
  BILLING_TRIAL_DAYS,
  EXTRA_USER_ANNUAL_USD,
  EXTRA_USER_MONTHLY_USD,
} from "@/lib/billing/plans";
import { listBillingPrices, missingLookupKeys } from "@/lib/billing/prices";
import { countBillableUsers } from "@/lib/billing/seats";
import {
  billingOrgHint,
  billingScopeError,
  resolveBillingScope,
} from "@/lib/billing/scope";
import { readWorkspaceSubscription } from "@/lib/billing/subscription";
import { getStripe } from "@/lib/stripe/client";
import { isStripeConfigured } from "@/lib/stripe/env";
import { createAdminClient } from "@/lib/supabase/admin";

function catalogPlans(configured: Set<string>) {
  return BILLING_PLANS.map((plan) => ({
    id: plan.id,
    name: plan.name,
    monthlyUsd: plan.monthlyUsd,
    annualUsd: plan.annualUsd,
    includedUsers: plan.includedUsers,
    summary: plan.summary,
    monthlyConfigured: configured.has(plan.lookupKeys.monthly),
    annualConfigured: configured.has(plan.lookupKeys.annual),
  }));
}

export async function GET(request: NextRequest) {
  const resolved = await resolveBillingScope(billingOrgHint(request));
  if (!resolved.ok) return billingScopeError(resolved);

  const stripe = isStripeConfigured() ? getStripe() : null;
  let configured = new Set<string>();
  let missingKeys: string[] = [];
  if (stripe) {
    try {
      const prices = await listBillingPrices(stripe);
      configured = new Set(prices.keys());
      missingKeys = missingLookupKeys(prices);
    } catch (err) {
      console.warn(
        "[billing] price lookup failed",
        err instanceof Error ? err.message : err,
      );
      missingKeys = ["Could not load Stripe prices"];
    }
  }

  const plans = catalogPlans(configured);

  if (resolved.scope.kind === "local") {
    return NextResponse.json({
      ok: true,
      local: true,
      status: "trialing",
      plan: null,
      interval: null,
      userCount: 1,
      access: "full",
      allowsAccess: true,
      pastDue: false,
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      trialEndsAt: null,
      hasCustomer: false,
      trialDays: BILLING_TRIAL_DAYS,
      extraUserMonthlyUsd: EXTRA_USER_MONTHLY_USD,
      extraUserAnnualUsd: EXTRA_USER_ANNUAL_USD,
      plans,
      missingLookupKeys: missingKeys,
      stripeConfigured: isStripeConfigured(),
    });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }

  try {
    const row = await readWorkspaceSubscription(admin, resolved.scope.orgId);
    const accessInput = {
      status: row?.status ?? null,
      trialEndsAt: row?.trial_ends_at,
      stripeSubscriptionId: row?.stripe_subscription_id,
    };
    const status = row ? effectiveBillingStatus(accessInput) : "none";
    const access = billingAccessLevel(accessInput);
    const userCount = await countBillableUsers(admin, resolved.scope.orgId);
    return NextResponse.json({
      ok: true,
      status,
      plan: row?.plan ?? null,
      interval: row?.interval ?? null,
      userCount,
      access,
      allowsAccess: access !== "readonly",
      pastDue: subscriptionShowsPastDueBanner(status),
      cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end),
      currentPeriodEnd: row?.current_period_end ?? null,
      trialEndsAt: row?.trial_ends_at ?? null,
      hasCustomer: Boolean(row?.stripe_customer_id),
      trialDays: BILLING_TRIAL_DAYS,
      extraUserMonthlyUsd: EXTRA_USER_MONTHLY_USD,
      extraUserAnnualUsd: EXTRA_USER_ANNUAL_USD,
      plans,
      missingLookupKeys: missingKeys,
      stripeConfigured: isStripeConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not load billing",
      },
      { status: 500 },
    );
  }
}
