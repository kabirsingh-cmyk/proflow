import { NextResponse, type NextRequest } from "next/server";
import { createStripeOnboardingLink } from "@/lib/stripe/account-link";
import { resolveStripeScope } from "@/lib/stripe/connection";
import { getStripe } from "@/lib/stripe/client";
import {
  isStripeConfigured,
  missingStripeEnvKeys,
} from "@/lib/stripe/env";
import { orgHintFrom, scopeErrorJson } from "@/lib/stripe/request";
import { enforceStripeRateLimit } from "@/lib/api-rate-limit";
import {
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readJsonBodyOrEmpty,
} from "@/lib/json-body";

/**
 * POST: create (or resume) Standard Connect onboarding Account Link.
 * Returns { url } for the browser to open Stripe-hosted onboarding.
 */
export async function POST(request: NextRequest) {
  const limited = await enforceStripeRateLimit();
  if (limited) return limited;

  let body: { orgId?: string } = {};
  try {
    body = (await readJsonBodyOrEmpty(request)) as { orgId?: string };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }
  const resolved = await resolveStripeScope(
    body.orgId || orgHintFrom(request),
    "manage",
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

  try {
    const link = await createStripeOnboardingLink({
      stripe,
      scope: resolved.scope,
      requestOrigin: request.nextUrl.origin,
    });
    return NextResponse.json({
      ok: true,
      url: link.url,
      accountId: link.accountId,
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
