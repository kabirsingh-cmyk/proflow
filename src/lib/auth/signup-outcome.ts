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
  const identities = input.user?.identities;
  if (!input.user || !Array.isArray(identities) || identities.length === 0) {
    return { kind: "existing_account" };
  }
  return { kind: "confirm_email" };
}

export const EXISTING_ACCOUNT_SIGNUP_MESSAGE =
  "That email already has an account. Sign in instead. If you usually use Google or Microsoft, use that button. No confirmation email is sent for an existing account.";

export const CONFIRM_EMAIL_SIGNUP_MESSAGE =
  "Check your email for a confirmation link to finish creating this account.";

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
