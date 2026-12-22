import { NextResponse, type NextRequest } from "next/server";
import {
  billingOrgHint,
  billingScopeError,
  resolveBillingScope,
} from "@/lib/billing/scope";
import { readWorkspaceSubscription } from "@/lib/billing/subscription";
import { billingAppUrl, billingPortalReturnUrl } from "@/lib/billing/urls";
import { getStripe } from "@/lib/stripe/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/** Stripe Customer Portal for the workspace's platform customer. */
export async function POST(request: NextRequest) {
  let body: { orgId?: string };
  try {
    body = (await readJsonBodyOrEmpty(request)) as { orgId?: string };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {} as { orgId?: string };
  }
  const resolved = await resolveBillingScope(
    body.orgId || billingOrgHint(request),
  );
  if (!resolved.ok) return billingScopeError(resolved);

  if (resolved.scope.kind === "local") {
    return NextResponse.json(
      {
        ok: false,
        error: "Sign in to a live workspace to manage billing.",
        code: "local_only",
      },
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

  try {
    const row = await readWorkspaceSubscription(admin, resolved.scope.orgId);
    if (!row?.stripe_customer_id) {
      return NextResponse.json(
        {
          ok: false,
          error: "No billing customer yet. Subscribe to a plan first.",
          code: "no_customer",
        },
        { status: 400 },
      );
    }

    // Platform account. Do not pass { stripeAccount }.
    const session = await stripe.billingPortal.sessions.create({
      customer: row.stripe_customer_id,
      return_url: billingPortalReturnUrl(billingAppUrl(request.nextUrl.origin)),
    });
    return NextResponse.json({ ok: true, url: session.url });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not open billing portal",
      },
      { status: 500 },
    );
  }
}
