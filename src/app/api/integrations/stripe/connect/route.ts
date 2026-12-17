import { NextResponse, type NextRequest } from "next/server";
import { getStripe } from "@/lib/stripe/client";
import {
  accountFields,
  readStripeConnection,
  resolveStripeScope,
  upsertStripeConnection,
} from "@/lib/stripe/connection";
import {
  isStripeConfigured,
  missingStripeEnvKeys,
} from "@/lib/stripe/env";
import { orgHintFrom, scopeErrorJson } from "@/lib/stripe/request";

/**
 * POST: create (or resume) Express Connect onboarding Account Link.
 * Returns { url } for the browser to open Stripe-hosted onboarding.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { orgId?: string };
  const resolved = await resolveStripeScope(
    body.orgId || orgHintFrom(request),
  );
  if (!resolved.ok) return scopeErrorJson(resolved);

  if (resolved.scope.kind === "local") {
    return NextResponse.json(
      {
        ok: false,
        error: "Sign in to a live workspace to connect Stripe.",
        code: "local_only",
      },
      { status: 400 },
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "Stripe is not configured in this environment yet.",
        missingEnv: missingStripeEnvKeys(),
      },
      { status: 400 },
    );
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json(
      { ok: false, error: "Stripe is not configured." },
      { status: 400 },
    );
  }

  const scope = resolved.scope;
  const origin = request.nextUrl.origin;
  // Query params before hash so PaymentsTab can flash status, then strip them.
  const refreshUrl = `${origin}/settings?stripe=refresh#payments`;
  const returnUrl = `${origin}/api/integrations/stripe/callback?org=${encodeURIComponent(scope.orgId)}`;

  try {
    let row = await readStripeConnection(scope);
    let accountId = row?.stripe_account_id;

    if (!accountId) {
      const account = await stripe.accounts.create({
        type: "express",
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: {
          jobsflow_org_id: scope.orgId,
        },
      });
      accountId = account.id;
      row = await upsertStripeConnection(
        scope,
        accountId,
        accountFields(account),
      );
    }

    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: refreshUrl,
      return_url: returnUrl,
      type: "account_onboarding",
    });

    return NextResponse.json({
      ok: true,
      url: link.url,
      accountId,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Stripe Connect failed",
      },
      { status: 500 },
    );
  }
}
