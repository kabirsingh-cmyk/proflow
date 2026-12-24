/**
 * Classify a Supabase email signUp result.
 *
 * When Confirm email is on, signing up with an email that already has an
 * account returns HTTP 200, no session, and a user with an empty identities
 * list. Auth does not send a confirmation email in that case. Treating every
 * missing session as "check your email" makes the UI look like mail went out.
 */

export type SignupOutcome =
  | { kind: "session" }
  | { kind: "existing_account" }
  | { kind: "confirm_email" };

export function classifySignupResult(input: {
  session: unknown;
  user: { identities?: unknown[] | null } | null | undefined;
}): SignupOutcome {
  if (input.session) return { kind: "session" };
  // Only an explicit empty identities list is the obfuscated existing-account
  // response. A missing list on a real user is still a new unconfirmed signup.
  if (
    input.user &&
    Array.isArray(input.user.identities) &&
    input.user.identities.length === 0
  ) {
    return { kind: "existing_account" };
  }
  if (!input.user) return { kind: "existing_account" };
  return { kind: "confirm_email" };
}

export const EXISTING_ACCOUNT_SIGNUP_MESSAGE =
  "That email already has an account. Sign in instead. If you usually use Google or Microsoft, use that button. No confirmation email is sent for an existing account.";

export const EXISTING_ACCOUNT_INVITE_SIGNUP_MESSAGE =
  "That email already has an account. Sign in instead. If you usually use Google or Microsoft, use that button. No confirmation email is sent for an existing account. If that account already belongs to another workspace, use a different email for this invite.";

export const CONFIRM_EMAIL_SIGNUP_MESSAGE =
  "Check your email for a confirmation link to finish creating this account. If it does not arrive, resend the confirmation email.";

export const RESEND_CONFIRMATION_MESSAGE =
  "If that address still needs confirmation, a new link is on the way. Check your inbox and spam folder. If you already have an account, sign in instead.";

export const CONFIRM_LINK_SIGNIN_MESSAGE =
  "That confirmation link could not finish signing you in. If the email is already confirmed, sign in with your password.";

export const EMAIL_CONFIRMED_SIGNIN_MESSAGE =
  "Email confirmed. Sign in to continue.";

export const CONFIRM_LINK_EXPIRED_MESSAGE =
  "That confirmation link expired. Resend the confirmation email.";

/** Keep an invite on Sign in / Create account links so the token survives the switch. */
export function authPathWithInvite(
  path: "/login" | "/signup",
  inviteToken: string | null | undefined,
): string {
  const token = inviteToken?.trim() || "";
  if (!token) return path;
  return `${path}?invite=${encodeURIComponent(token)}`;
}

/** URL invite wins; otherwise keep a token stashed from the invite page. */
export function resolveInviteToken(
  urlToken: string | null | undefined,
  storedToken: string | null | undefined,
): string | null {
  const fromUrl = urlToken?.trim() || "";
  if (fromUrl) return fromUrl;
  const stored = storedToken?.trim() || "";
  return stored || null;
}

export function safeInternalPath(
  raw: string | null | undefined,
  fallback = "/",
): string {
  const value = raw?.trim() || "";
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  return fallback;
}

export function confirmationNextPath(
  inviteToken: string | null | undefined,
): string {
  const token = inviteToken?.trim() || "";
  if (!token) return "/";
  return `/signup?invite=${encodeURIComponent(token)}`;
}

export function confirmationCallbackUrl(
  origin: string,
  inviteToken: string | null | undefined,
): string {
  const next = confirmationNextPath(inviteToken);
  return `${origin.replace(/\/+$/, "")}/auth/callback?next=${encodeURIComponent(next)}`;
}

/** Resend uses the implicit hash flow on this Auth client, so land on a browser page. */
export function confirmationResendUrl(
  origin: string,
  inviteToken: string | null | undefined,
): string {
  const next = confirmationNextPath(inviteToken);
  return `${origin.replace(/\/+$/, "")}/auth/confirm?next=${encodeURIComponent(next)}`;
}

export function inviteTokenFromNextPath(next: string): string | null {
  try {
    const url = new URL(safeInternalPath(next), "https://jobsflow.local");
    return url.searchParams.get("invite")?.trim() || null;
  } catch {
    return null;
  }
}

/** After a confirmation link cannot create a session, send them to sign in. */
export function loginPathAfterConfirmFailure(next: string): string {
  const safeNext = safeInternalPath(next);
  const params = new URLSearchParams();
  params.set("error", "confirm");
  const invite = inviteTokenFromNextPath(safeNext);
  if (invite) params.set("invite", invite);
  if (safeNext !== "/") params.set("next", safeNext);
  return `/login?${params.toString()}`;
}

export type ConfirmHashOutcome =
  | { kind: "none" }
  | { kind: "success" }
  | { kind: "error"; message: string };

/** Read a resent-confirmation hash without creating a session from it. */
export function parseConfirmHash(
  hash: string | null | undefined,
): ConfirmHashOutcome {
  const raw = hash?.startsWith("#") ? hash.slice(1) : hash?.trim() || "";
  if (!raw) return { kind: "none" };
  const params = new URLSearchParams(raw);
  if (params.get("access_token")?.trim()) return { kind: "success" };
  if (
    params.get("error")?.trim() ||
    params.get("error_code")?.trim() ||
    params.get("error_description")?.trim()
  ) {
    return { kind: "error", message: CONFIRM_LINK_EXPIRED_MESSAGE };
  }
  return { kind: "none" };
}

/** Hash tokens are not a PKCE session. Send the confirmed user to sign in. */
export function loginPathAfterEmailConfirmed(next: string): string {
  const safeNext = safeInternalPath(next);
  const invite = inviteTokenFromNextPath(safeNext);
  const query = [
    `info=${encodeURIComponent(EMAIL_CONFIRMED_SIGNIN_MESSAGE)}`,
  ];
  if (invite) query.push(`invite=${encodeURIComponent(invite)}`);
  if (safeNext !== "/") query.push(`next=${encodeURIComponent(safeNext)}`);
  return `/login?${query.join("&")}`;
}

export function clearBrowserHash() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.hash = "";
  window.history.replaceState(window.history.state, "", url.toString());
}
