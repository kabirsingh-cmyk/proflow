import { NextResponse, type NextRequest } from "next/server";
import { createStripeOnboardingLink } from "@/lib/stripe/account-link";
import { getStripe } from "@/lib/stripe/client";
import { resolveStripeScope } from "@/lib/stripe/connection";
import { isStripeConfigured } from "@/lib/stripe/env";
import { orgHintFrom } from "@/lib/stripe/request";
import { getStripeAppUrl } from "@/lib/stripe/urls";
import { enforceStripeRateLimit } from "@/lib/api-rate-limit";

function paymentsErrorRedirect(request: NextRequest, reason: string) {
  const dest = new URL("/profile", getStripeAppUrl(request.nextUrl.origin));
  dest.searchParams.set("stripe", "error");
  dest.searchParams.set("reason", reason.slice(0, 80));
  dest.hash = "payments";
  return NextResponse.redirect(dest);
}

/**
 * GET: Stripe Account Links expire. refresh_url lands on Profile, which
 * sends the signed-in shop here so we can mint a new link and redirect.
 */
export async function GET(request: NextRequest) {
  const limited = await enforceStripeRateLimit();
  if (limited) return limited;

  const resolved = await resolveStripeScope(orgHintFrom(request), "manage");
  if (!resolved.ok) {
    if (resolved.code === "not_signed_in") {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", "/profile?stripe=refresh#payments");
      return NextResponse.redirect(login);
    }
    return paymentsErrorRedirect(request, resolved.code);
  }
  if (resolved.scope.kind === "local") {
    return paymentsErrorRedirect(request, "local_only");
  }
  if (!isStripeConfigured()) {
    return paymentsErrorRedirect(request, "not_configured");
  }

  const stripe = getStripe();
  if (!stripe) return paymentsErrorRedirect(request, "not_configured");

  try {
    const link = await createStripeOnboardingLink({
      stripe,
      scope: resolved.scope,
      requestOrigin: request.nextUrl.origin,
    });
    return NextResponse.redirect(link.url);
  } catch (err) {
    return paymentsErrorRedirect(
      request,
      err instanceof Error ? err.message : "refresh_failed",
    );
  }
}
