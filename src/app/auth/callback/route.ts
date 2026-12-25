import { NextResponse } from "next/server";
import { safeInternalPath } from "@/lib/auth/safe-path";
import { loginPathAfterConfirmFailure } from "@/lib/auth/signup-outcome";
import { createClient } from "@/lib/supabase/server";
import { getAuthRedirectOrigin } from "@/lib/supabase/origin";

async function redirectAfterSession(
  supabase: Awaited<ReturnType<typeof createClient>>,
  origin: string,
  next: string,
) {
  // OAuth / magic-link sessions may still need TOTP before app access.
  try {
    const { data: aal } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal1" && aal?.nextLevel === "aal2") {
      const mfaUrl = new URL(`${origin}/mfa`);
      mfaUrl.searchParams.set("next", next);
      return NextResponse.redirect(mfaUrl.toString());
    }
  } catch {
    // Fall through to the original next path if AAL check fails.
  }
  return NextResponse.redirect(`${origin}${next}`);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type");
  const next = safeInternalPath(searchParams.get("next"));
  const origin = getAuthRedirectOrigin(request);
  const supabase = await createClient();

  if (!code && !tokenHash && searchParams.get("error")) {
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return redirectAfterSession(supabase, origin, next);
    }
    // PKCE can fail on another device after Auth has already confirmed the email.
    return NextResponse.redirect(
      `${origin}${loginPathAfterConfirmFailure(next)}`,
    );
  }

  if (
    tokenHash &&
    (otpType === "signup" ||
      otpType === "email" ||
      otpType === "invite" ||
      otpType === "magiclink" ||
      otpType === "recovery" ||
      otpType === "email_change")
  ) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    if (!error) {
      return redirectAfterSession(supabase, origin, next);
    }
    return NextResponse.redirect(
      `${origin}${loginPathAfterConfirmFailure(next)}`,
    );
  }

  // Resent confirmation mail from this Auth client uses the implicit hash flow.
  // The hash is not sent to the server, so the browser has to finish the session.
  const confirmUrl = new URL(`${origin}/auth/confirm`);
  confirmUrl.searchParams.set("next", next);
  return NextResponse.redirect(confirmUrl.toString());
}
