import { NextResponse, type NextRequest } from "next/server";
import { syncSubscriptionSeats } from "@/lib/billing/seats";
import {
  billingOrgHint,
  resolveMemberBillingScope,
} from "@/lib/billing/scope";
import { getStripe } from "@/lib/stripe/client";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Recount joined organization members and update the extra-user quantity.
 * Pending invites are not billed. The client does not send a quantity.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { orgId?: string };
  const scope = await resolveMemberBillingScope(
    body.orgId || billingOrgHint(request),
  );
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, error: scope.error, code: scope.code },
      { status: scope.status },
    );
  }

  const stripe = getStripe();
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Billing is not configured." },
      { status: 503 },
    );
  }
  if (!stripe) {
    return NextResponse.json({ ok: true, updated: false, reason: "not_configured" });
  }

  try {
    const result = await syncSubscriptionSeats(stripe, admin, scope.orgId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not sync seats",
      },
      { status: 500 },
    );
  }
}
