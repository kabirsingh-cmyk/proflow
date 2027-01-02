import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeInternalPath } from "@/lib/auth/safe-path";
import {
  isBillingGateExempt,
  userHasBillingWriteAccess,
} from "@/lib/billing/gate";
import { isBillingReadMethod } from "@/lib/billing/gate-paths";
import {
  assertRequiredSupabaseEnv,
  getSupabaseAnonKey,
  getSupabaseUrl,
  shouldSkipAuthForMissingSupabase,
} from "@/lib/supabase/env";

const PUBLIC_PREFIXES = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/mfa",
  "/auth",
  "/legal",
  "/api/integrations/quickbooks/callback",
  // Worker-called; checks its own bearer key (no user session).
  "/api/integrations/quickbooks/cron",
  "/api/backoffice/cron",
  // Intuit-called; checks Intuit's signature (no user session).
  "/api/integrations/quickbooks/webhook",
  // Resend-called; checks Svix signature (no user session).
  "/api/integrations/resend/inbound",
  // Stripe-called; checks Stripe-Signature (no user session).
  "/api/integrations/stripe/webhook",
  // Twilio-called; checks X-Twilio-Signature (no user session).
  "/api/integrations/twilio/status",
  // Service worker script; the browser must fetch it without a session.
  "/visit-offline-sw.js",
];

/**
 * Fail closed: if AAL cannot be read, treat MFA as required so we never
 * let an enrolled user through on a broken check (Kabir #59).
 */
async function needsMfaChallenge(
  supabase: ReturnType<typeof createServerClient>,
): Promise<boolean> {
  try {
    const { data, error } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) return true;
    return data.currentLevel === "aal1" && data.nextLevel === "aal2";
  } catch {
    return true;
  }
}

function withCustomerLinkHeaders(pathname: string, response: NextResponse): NextResponse {
  if (pathname.startsWith("/c/") || pathname.startsWith("/api/c/")) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Robots-Tag", "noindex");
  }
  return response;
}

function isPublicPath(pathname: string): boolean {
  if (
    pathname.startsWith("/assessments/") &&
    pathname.includes("/customer-upload")
  ) {
    return true;
  }
  if (pathname === "/f" || pathname.startsWith("/f/") || pathname.startsWith("/api/f/")) {
    return true;
  }
  if (pathname.startsWith("/c/") || pathname.startsWith("/api/c/")) {
    return true;
  }
  if (
    pathname.startsWith("/api/assessments/") &&
    pathname.endsWith("/photo-link")
  ) {
    return true;
  }
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  assertRequiredSupabaseEnv();

  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key) {
    if (shouldSkipAuthForMissingSupabase()) {
      return withCustomerLinkHeaders(request.nextUrl.pathname, supabaseResponse);
    }
    const pathname = request.nextUrl.pathname;
    if (!isPublicPath(pathname)) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/login";
      const nextPath = `${pathname}${request.nextUrl.search}`;
      redirectUrl.search = "";
      redirectUrl.searchParams.set("next", nextPath);
      return NextResponse.redirect(redirectUrl);
    }
    return withCustomerLinkHeaders(pathname, supabaseResponse);
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;
  const pathname = request.nextUrl.pathname;
  const userId =
    typeof user?.sub === "string" && user.sub.trim() ? user.sub.trim() : null;

  function copySessionCookies(to: NextResponse) {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      to.cookies.set(cookie.name, cookie.value);
    });
    return to;
  }

  if (!user && pathname === "/mfa") {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.search = "";
    return copySessionCookies(NextResponse.redirect(redirectUrl));
  }

  if (!user && !isPublicPath(pathname)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    // Keep query string (e.g. ?view=dispatch&date=…) so post-login lands on the board.
    const nextPath = `${pathname}${request.nextUrl.search}`;
    redirectUrl.search = "";
    redirectUrl.searchParams.set("next", nextPath);
    return copySessionCookies(NextResponse.redirect(redirectUrl));
  }

  // Signed-in but MFA still required — keep them on /mfa until AAL2.
  if (user && pathname !== "/mfa" && pathname !== "/auth/callback") {
    const mfaRequired = await needsMfaChallenge(supabase);
    if (mfaRequired && !isPublicPath(pathname)) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/mfa";
      const nextPath = `${pathname}${request.nextUrl.search}`;
      redirectUrl.search = "";
      redirectUrl.searchParams.set("next", nextPath);
      return copySessionCookies(NextResponse.redirect(redirectUrl));
    }
    if (mfaRequired && (pathname === "/login" || pathname === "/signup")) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/mfa";
      const next = safeInternalPath(request.nextUrl.searchParams.get("next"), "");
      redirectUrl.search = "";
      if (next) {
        redirectUrl.searchParams.set("next", next);
      }
      return copySessionCookies(NextResponse.redirect(redirectUrl));
    }
  }

  // Recovery session lands here after /auth/callback — do not bounce to home.
  // /mfa stays reachable while AAL1→AAL2 is pending.
  // A signed-in invite link must stay on the auth page so the client can accept it.
  const inviteOnAuthPage =
    Boolean(request.nextUrl.searchParams.get("invite")?.trim()) &&
    (pathname === "/login" || pathname === "/signup");
  if (
    user &&
    !inviteOnAuthPage &&
    (pathname === "/login" ||
      pathname === "/signup" ||
      pathname === "/forgot-password")
  ) {
    const target = safeInternalPath(request.nextUrl.searchParams.get("next"));
    // Parse path + search from `next` (URL.pathname alone drops ?query).
    const redirectUrl = new URL(target, request.nextUrl.origin);
    redirectUrl.hash = "";
    return copySessionCookies(NextResponse.redirect(redirectUrl));
  }

  // Server decides writes from stored subscription status, not from the client.
  // Canceled or expired workspaces stay readable.
  if (
    userId &&
    !isBillingReadMethod(request.method) &&
    !isBillingGateExempt(pathname) &&
    !isPublicPath(pathname)
  ) {
    const allowed = await userHasBillingWriteAccess(supabase, userId);
    if (!allowed) {
      if (pathname.startsWith("/api/")) {
        return copySessionCookies(
          NextResponse.json(
            {
              ok: false,
              code: "subscription_required",
              error: "This workspace is read-only until billing is active.",
            },
            { status: 402 },
          ),
        );
      }
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/profile";
      redirectUrl.search = "billing=required";
      redirectUrl.hash = "billing";
      return copySessionCookies(NextResponse.redirect(redirectUrl));
    }
  }

  return withCustomerLinkHeaders(pathname, supabaseResponse);
}
