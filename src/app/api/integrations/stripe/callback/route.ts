import { NextResponse, type NextRequest } from "next/server";
import { getStripe } from "@/lib/stripe/client";
import {
  accountFields,
  assertStripeAccountOwner,
  readStripeConnection,
  resolveStripeScope,
  upsertStripeConnection,
} from "@/lib/stripe/connection";
import { enforceStripeRateLimit } from "@/lib/api-rate-limit";

function back(request: NextRequest, stripe: string, extra?: Record<string, string>) {
  const dest = new URL("/profile", request.url);
  dest.searchParams.set("stripe", stripe);
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      dest.searchParams.set(key, value);
    }
  }
  dest.hash = "payments";
  return NextResponse.redirect(dest);
}

/**
 * Return URL after Stripe Connect onboarding. Refreshes account status from
 * Stripe, then sends the user back to Payments settings.
 */
export async function GET(request: NextRequest) {
  const limited = await enforceStripeRateLimit();
  if (limited) return limited;

  const orgId = request.nextUrl.searchParams.get("org");
  const resolved = await resolveStripeScope(orgId, "manage");
  if (!resolved.ok) return back(request, "error", { reason: resolved.code });
  if (resolved.scope.kind === "local") {
    return back(request, "error", { reason: "local_only" });
  }

  const stripe = getStripe();
  if (!stripe) return back(request, "error", { reason: "not_configured" });

  try {
    const row = await readStripeConnection(resolved.scope);
    if (!row?.stripe_account_id) {
      return back(request, "error", { reason: "no_account" });
    }
    const account = await stripe.accounts.retrieve(row.stripe_account_id);
    assertStripeAccountOwner(
      account,
      resolved.scope.orgId,
      row.stripe_account_id,
    );
    await upsertStripeConnection(
      resolved.scope,
      account.id,
      accountFields(account),
    );
    return back(
      request,
      account.charges_enabled ? "connected" : "pending",
    );
  } catch (err) {
    return back(request, "error", {
      reason: err instanceof Error ? err.message.slice(0, 80) : "refresh_failed",
    });
  }
}
