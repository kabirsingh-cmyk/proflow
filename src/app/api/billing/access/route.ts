import { NextResponse, type NextRequest } from "next/server";
import {
  subscriptionAllowsAccess,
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
      allowsAccess: true,
      pastDue: false,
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
    const status = row?.status ?? "none";
    return NextResponse.json({
      ok: true,
      status,
      plan: row?.plan ?? null,
      allowsAccess: subscriptionAllowsAccess(row ? status : null),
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
