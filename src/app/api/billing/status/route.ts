import { NextResponse, type NextRequest } from "next/server";
import {
  subscriptionAllowsAccess,
  subscriptionShowsPastDueBanner,
} from "@/lib/billing/access";
import {
  BILLING_PLANS,
  BILLING_TRIAL_DAYS,
  missingBillingPriceEnv,
} from "@/lib/billing/plans";
import {
  billingOrgHint,
  billingScopeError,
  resolveBillingScope,
} from "@/lib/billing/scope";
import { readWorkspaceSubscription } from "@/lib/billing/subscription";
import { isStripeConfigured } from "@/lib/stripe/env";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const resolved = await resolveBillingScope(billingOrgHint(request));
  if (!resolved.ok) return billingScopeError(resolved);

  const plans = BILLING_PLANS.map((plan) => ({
    id: plan.id,
    name: plan.name,
    monthlyUsd: plan.monthlyUsd,
    includedUsers: plan.includedUsers,
    summary: plan.summary,
    priceConfigured: Boolean(process.env[plan.priceEnv]?.trim()),
  }));

  if (resolved.scope.kind === "local") {
    return NextResponse.json({
      ok: true,
      local: true,
      status: "none",
      plan: null,
      allowsAccess: true,
      pastDue: false,
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      hasCustomer: false,
      trialDays: BILLING_TRIAL_DAYS,
      plans,
      missingEnv: missingBillingPriceEnv(),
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
    const status = row?.status ?? "none";
    return NextResponse.json({
      ok: true,
      status,
      plan: row?.plan ?? null,
      allowsAccess: subscriptionAllowsAccess(row ? status : null),
      pastDue: subscriptionShowsPastDueBanner(status),
      cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end),
      currentPeriodEnd: row?.current_period_end ?? null,
      hasCustomer: Boolean(row?.stripe_customer_id),
      trialDays: BILLING_TRIAL_DAYS,
      plans,
      missingEnv: missingBillingPriceEnv(),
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
