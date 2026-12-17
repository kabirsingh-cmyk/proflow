import { NextResponse, type NextRequest } from "next/server";
import {
  billingAccessLevel,
  effectiveBillingStatus,
  subscriptionShowsPastDueBanner,
} from "@/lib/billing/access";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { readWorkspaceSubscription } from "@/lib/billing/subscription";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** Member-readable access snapshot. Status comes from the database, not the client. */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      status: "none",
      access: "full",
      allowsAccess: true,
      pastDue: false,
      readOnly: false,
    });
  }

  const scope = await resolveMemberBillingScope(billingOrgHint(request));
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, error: scope.error, code: scope.code },
      { status: scope.status },
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }

  try {
    const row = await readWorkspaceSubscription(admin, scope.orgId);
    const accessInput = {
      status: row?.status ?? null,
      trialEndsAt: row?.trial_ends_at,
      stripeSubscriptionId: row?.stripe_subscription_id,
    };
    const status = row ? effectiveBillingStatus(accessInput) : "none";
    const access = billingAccessLevel(accessInput);
    return NextResponse.json({
      ok: true,
      status,
      plan: row?.plan ?? null,
      access,
      allowsAccess: access !== "readonly",
      readOnly: access === "readonly",
      pastDue: subscriptionShowsPastDueBanner(status),
      cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not load billing access",
      },
      { status: 500 },
    );
  }
}
