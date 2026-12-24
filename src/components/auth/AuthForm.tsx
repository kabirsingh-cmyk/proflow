"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MfaChallengePanel } from "@/components/auth/MfaChallengePanel";
import {
  normalizePhone,
  readInviteToken,
  stashInviteToken,
  stashSignupMeta,
} from "@/lib/auth/pending-signup";
import {
  authPathWithInvite,
  classifySignupResult,
  CONFIRM_EMAIL_SIGNUP_MESSAGE,
  CONFIRM_LINK_SIGNIN_MESSAGE,
  confirmationCallbackUrl,
  confirmationResendUrl,
  EXISTING_ACCOUNT_INVITE_SIGNUP_MESSAGE,
  EXISTING_ACCOUNT_SIGNUP_MESSAGE,
  EMAIL_CONFIRMED_SIGNIN_MESSAGE,
  RESEND_CONFIRMATION_MESSAGE,
  resolveInviteToken,
} from "@/lib/auth/signup-outcome";
import { INVITE_REQUIRED_ERROR } from "@/lib/auth/join-gate";
import { shouldEnterOnboardingAfterAuth } from "@/lib/onboarding";
import { createClient } from "@/lib/supabase/client";
import { resolveAuthRedirectOrigin } from "@/lib/supabase/origin";
import {
  ensureWorkspace,
  resetWorkspace,
  takeInviteAcceptError,
} from "@/lib/workspace/store";
import { clearAppLocalStorage } from "@/lib/auth/clear-app-storage";

type MfaPending = {
  joinSlug: string | null;
  inviteToken: string | null;
  joinRole: null;
};

type Mode = "login" | "signup";
type Channel = "email" | "phone";
type OAuthProvider = "google" | "azure";

function humanizeAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("workspace not found")) {
    return "That workspace code was not found. Check the join code and try again.";
  }
  if (lower.includes("invite")) {
    return message;
  }
  if (lower.includes("sign in with the invited email")) {
    return message;
  }
  if (
    lower.includes("email logins are disabled") ||
    lower.includes("email_provider_disabled")
  ) {
    return "Email sign-in is turned off for this project. In Supabase → Authentication → Sign In / Providers, enable Email.";
  }
  if (
    lower.includes("phone logins are disabled") ||
    lower.includes("phone_provider_disabled") ||
    (lower.includes("sms") && lower.includes("disabled"))
  ) {
    return "Phone sign-in is turned off. In Supabase → Authentication → Providers, enable Phone and configure an SMS provider.";
  }
  if (lower.includes("unsupported provider") || lower.includes("provider is not enabled")) {
    return "That sign-in provider is not enabled yet in Supabase → Authentication → Providers.";
  }
  if (lower.includes("invalid login")) {
    return "Email or password is incorrect.";
  }
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "That email already has an account. Sign in instead.";
  }
  if (lower.includes("already a member of another workspace")) {
    return "That account already belongs to another workspace. Use a different email for this invite.";
  }
  if (lower.includes("email not confirmed")) {
    return "This account still needs email confirmation. Check your inbox, or resend the confirmation email.";
  }
  if (
    lower.includes("rate limit") ||
    lower.includes("over_email_send_rate_limit") ||
    lower.includes("only request this after")
  ) {
    return "Too many emails just now. Wait a minute and try again.";
  }
  if (lower.includes("token") && (lower.includes("expired") || lower.includes("invalid"))) {
    return "That code is invalid or expired. Request a new one.";
  }
  if (lower.includes("invalid phone") || lower.includes("phone number")) {
    return "Enter a valid phone number with country code (e.g. +1 415 555 0100).";
  }
  return message;
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.997 8.997 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.163 6.656 3.58 9 3.58Z"
      />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#F25022" d="M1 1h7.5v7.5H1z" />
      <path fill="#00A4EF" d="M9.5 1H17v7.5H9.5z" />
      <path fill="#7FBA00" d="M1 9.5h7.5V17H1z" />
      <path fill="#FFB900" d="M9.5 9.5H17V17H9.5z" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 3.5 21 20.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M9.6 6.1A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3.2 3.7M6.4 7.4A15.7 15.7 0 0 0 2.5 12S6 18.5 12 18.5c1.4 0 2.7-.3 3.8-.8"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.2 10.4a2.6 2.6 0 0 0 3.5 3.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const joinFromUrl = searchParams.get("join")?.trim().toLowerCase() || "";
  const inviteFromUrl = searchParams.get("invite")?.trim() || "";
  const inviteHint = resolveInviteToken(inviteFromUrl, null);
  const authErrorFromUrl = searchParams.get("error") === "auth";
  const confirmErrorFromUrl = searchParams.get("error") === "confirm";
  const confirmedInfoFromUrl = searchParams.get("info")?.trim() || "";
  const [channel, setChannel] = useState<Channel>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [fullName, setFullName] = useState("");
  const [inviteToken, setInviteToken] = useState(inviteHint ?? "");
  const [confirmPending, setConfirmPending] = useState(false);
  const [inviteOrgName, setInviteOrgName] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<string | null>(null);
  const [needsConfirmResend, setNeedsConfirmResend] = useState(false);
  const [error, setError] = useState<string | null>(
    confirmErrorFromUrl
      ? CONFIRM_LINK_SIGNIN_MESSAGE
      : authErrorFromUrl
        ? "Sign-in link expired or failed. Try signing in again."
        : null,
  );
  const [info, setInfo] = useState<string | null>(
    confirmedInfoFromUrl === EMAIL_CONFIRMED_SIGNIN_MESSAGE
      ? EMAIL_CONFIRMED_SIGNIN_MESSAGE
      : null,
  );
  const [busy, setBusy] = useState(false);
  const [mfaPending, setMfaPending] = useState<MfaPending | null>(null);
  const inviteJoinStarted = useRef(false);

  useEffect(() => {
    // Plain /login must not pick up someone else's leftover invite.
    // Signup still keeps a stashed token for confirmation handoff.
    const token =
      mode === "login"
        ? inviteFromUrl || null
        : resolveInviteToken(inviteFromUrl, readInviteToken());
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data, error: inviteError } = await supabase.rpc(
          "get_organization_invite",
          { invite_token: token },
        );
        if (inviteError) throw inviteError;
        const row = Array.isArray(data) ? data[0] : data;
        if (!row || typeof row !== "object") {
          throw new Error("Invite not found or expired");
        }
        const invite = row as {
          email?: string;
          full_name?: string;
          membership_role?: string;
          organization_name?: string;
          organization_slug?: string;
        };
        if (cancelled) return;
        setInviteToken(token);
        stashInviteToken(token);
        if (invite.email) setEmail(invite.email);
        if (invite.full_name) setFullName(invite.full_name);
        if (invite.organization_name) setInviteOrgName(invite.organization_name);
        if (invite.membership_role) setInviteRole(invite.membership_role);
        setInfo(
          `You're invited to ${invite.organization_name ?? "a workspace"}${
            invite.membership_role ? ` as ${invite.membership_role}` : ""
          }. Use the invited email.`,
        );
      } catch (err) {
        if (!cancelled) {
          setError(
            humanizeAuthError(
              err instanceof Error ? err.message : "Invite not found or expired",
            ),
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inviteFromUrl, mode]);

  function safeNextPath() {
    const nextPath = searchParams.get("next");
    return nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
      ? nextPath
      : "/";
  }

  function currentInviteToken() {
    if (mode === "login") {
      return inviteFromUrl || inviteToken || null;
    }
    return resolveInviteToken(inviteToken, readInviteToken());
  }

  function preparePendingSignup() {
    const token = currentInviteToken();
    stashInviteToken(token);
    if (mode === "signup") {
      stashSignupMeta({
        full_name: fullName.trim() || undefined,
        business_name: token
          ? undefined
          : businessName.trim() || undefined,
        require_join: Boolean(token),
      });
    } else {
      stashSignupMeta(null);
    }
    return {
      joinSlug: null,
      inviteToken: token,
      joinRole: null,
    };
  }

  async function finishAuthenticated(
    joinSlug: string | null,
    token: string | null,
    role: null,
  ) {
    resetWorkspace();
    const joinedExisting = Boolean(joinSlug || token);
    const workspace = await ensureWorkspace({
      preferJoinSlug: joinSlug,
      preferInviteToken: token,
      preferJoinRole: role,
      requireJoin: Boolean(joinedExisting),
    });
    const inviteError = takeInviteAcceptError();
    if (workspace.error) {
      throw new Error(workspace.error);
    }
    if (inviteFromUrl && inviteError) {
      setError(humanizeAuthError(inviteError));
      return;
    }
    const nextPath = safeNextPath();
    const enterOnboarding =
      mode === "signup" &&
      shouldEnterOnboardingAfterAuth(workspace, joinedExisting) &&
      (nextPath === "/" || !searchParams.get("next"));
    router.replace(enterOnboarding ? "/onboarding" : nextPath);
    router.refresh();
  }

  /** After password/OTP, pause for TOTP when the account has MFA enrolled. */
  async function continueOrChallengeMfa(pending: MfaPending) {
    const supabase = createClient();
    const { data: aal, error: aalError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalError) throw aalError;
    if (aal.currentLevel === "aal1" && aal.nextLevel === "aal2") {
      setMfaPending(pending);
      setInfo(null);
      setError(null);
      return;
    }
    await finishAuthenticated(
      pending.joinSlug,
      pending.inviteToken,
      pending.joinRole,
    );
  }

  useEffect(() => {
    const token =
      mode === "login"
        ? inviteFromUrl || null
        : resolveInviteToken(inviteFromUrl, readInviteToken());
    if (!token || inviteJoinStarted.current) return;
    inviteJoinStarted.current = true;
    (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase.auth.getSession();
        if (!data.session) {
          inviteJoinStarted.current = false;
          return;
        }
        setBusy(true);
        await continueOrChallengeMfa({
          joinSlug: null,
          inviteToken: token,
          joinRole: null,
        });
      } catch (err) {
        setError(
          humanizeAuthError(
            err instanceof Error ? err.message : "Could not accept invite",
          ),
        );
      } finally {
        setBusy(false);
      }
    })();
    // Accept a pending invite once this browser already has a session,
    // including after a confirmation link lands on the signup page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteFromUrl, mode]);

  async function validateJoinIfNeeded() {
    if (mode !== "signup" || currentInviteToken() || !joinFromUrl) return;
    throw new Error(INVITE_REQUIRED_ERROR);
  }

  async function onEmailSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const {
        joinSlug,
        inviteToken: token,
        joinRole: role,
      } = preparePendingSignup();
      await validateJoinIfNeeded();

      if (mode === "signup") {
        const origin = resolveAuthRedirectOrigin(window.location.origin);
        const { data: signData, error: signError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: confirmationCallbackUrl(origin, token),
            data: {
              full_name: fullName.trim(),
              business_name: businessName.trim() || "Jobsflow workspace",
              join_slug: joinSlug,
              join_role: role,
              invite_token: token,
            },
          },
        });
        if (signError) throw signError;

        const outcome = classifySignupResult({
          session: signData.session,
          user: signData.user,
        });
        if (outcome.kind === "existing_account") {
          setConfirmPending(false);
          setError(
            token
              ? EXISTING_ACCOUNT_INVITE_SIGNUP_MESSAGE
              : EXISTING_ACCOUNT_SIGNUP_MESSAGE,
          );
          return;
        }
        if (outcome.kind === "confirm_email") {
          setConfirmPending(true);
          setInfo(CONFIRM_EMAIL_SIGNUP_MESSAGE);
          return;
        }
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signError) {
          if (signError.message.toLowerCase().includes("email not confirmed")) {
            setNeedsConfirmResend(true);
          }
          throw signError;
        }
      }

      await continueOrChallengeMfa({
        joinSlug,
        inviteToken: token,
        joinRole: role,
      });
    } catch (err) {
      setError(
        humanizeAuthError(
          err instanceof Error ? err.message : "Authentication failed",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onResendConfirmation() {
    const to = email.trim();
    if (!to) {
      setError("Enter the email address that needs confirmation.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const token = currentInviteToken();
      const origin = resolveAuthRedirectOrigin(window.location.origin);
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: to,
        options: {
          emailRedirectTo: confirmationResendUrl(origin, token),
        },
      });
      if (resendError) throw resendError;
      setConfirmPending(true);
      setNeedsConfirmResend(true);
      setInfo(RESEND_CONFIRMATION_MESSAGE);
    } catch (err) {
      setError(
        humanizeAuthError(
          err instanceof Error ? err.message : "Could not resend confirmation",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onSendOtp(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const {
        joinSlug,
        inviteToken: token,
        joinRole: role,
      } = preparePendingSignup();
      await validateJoinIfNeeded();
      const e164 = normalizePhone(phone);
      if (!e164 || e164.length < 8) {
        throw new Error("Invalid phone number");
      }
      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: e164,
        options: {
          data:
            mode === "signup"
              ? {
                  full_name: fullName.trim(),
                  business_name: businessName.trim() || "Jobsflow workspace",
                  join_slug: joinSlug,
                  join_role: role,
                  invite_token: token,
                }
              : undefined,
        },
      });
      if (otpError) throw otpError;
      setPhone(e164);
      setOtpSent(true);
      setInfo("We sent a 6-digit code by SMS. Enter it below.");
    } catch (err) {
      setError(
        humanizeAuthError(
          err instanceof Error ? err.message : "Could not send code",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onVerifyOtp(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const {
        joinSlug,
        inviteToken: token,
        joinRole: role,
      } = preparePendingSignup();
      const e164 = normalizePhone(phone);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        phone: e164,
        token: otp.trim(),
        type: "sms",
      });
      if (verifyError) throw verifyError;
      await continueOrChallengeMfa({
        joinSlug,
        inviteToken: token,
        joinRole: role,
      });
    } catch (err) {
      setError(
        humanizeAuthError(
          err instanceof Error ? err.message : "Could not verify code",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onOAuth(provider: OAuthProvider) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      preparePendingSignup();
      await validateJoinIfNeeded();
      const next = safeNextPath();
      const origin = resolveAuthRedirectOrigin(window.location.origin);
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          queryParams:
            provider === "azure"
              ? { prompt: "select_account" }
              : { prompt: "select_account", access_type: "offline" },
        },
      });
      if (oauthError) throw oauthError;
      // Browser navigates away to the provider.
    } catch (err) {
      setError(
        humanizeAuthError(
          err instanceof Error ? err.message : "OAuth sign-in failed",
        ),
      );
      setBusy(false);
    }
  }

  const signupFields =
    mode === "signup" ? (
      <>
        <label className="field">
          <span>Your name</span>
          <input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoComplete="name"
            required={channel === "email"}
          />
        </label>
        {inviteToken ? (
          <p className="auth-info auth-info-tight">
            Joining <strong>{inviteOrgName ?? "workspace"}</strong>
            {inviteRole ? ` as ${inviteRole}` : ""}. Use the invited email.
          </p>
        ) : (
          <>
            <label className="field">
              <span>Business name</span>
              <input
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                autoComplete="organization"
                placeholder="Edwards Commercial HVAC"
              />
            </label>
            {joinFromUrl ? (
              <p className="auth-info auth-info-tight">{INVITE_REQUIRED_ERROR}</p>
            ) : (
              <p className="field-hint">
                Joining an existing shop needs an invite from the owner.
              </p>
            )}
          </>
        )}
      </>
    ) : null;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <p className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Jobsflow</span>
        </p>
        <h1 className="auth-title">
          {mfaPending
            ? "Check your authenticator"
            : mode === "login"
              ? "Sign in"
              : inviteToken
                ? "Accept invite"
                : "Create your workspace"}
        </h1>
        <p className="auth-copy">
          {mfaPending
            ? "Password accepted — confirm the second factor to enter Jobsflow."
            : mode === "login"
              ? inviteToken
                ? "Sign in with the invited email to join the shop."
                : "Email, phone, Google, or Microsoft — same org for your crew."
              : inviteToken
                ? "Create your account with the invited email to join the shop."
                : "One org for your crew — multi-user from day one."}
        </p>

        {mfaPending ? (
          <MfaChallengePanel
            onVerified={async () => {
              const pending = mfaPending;
              setMfaPending(null);
              setBusy(true);
              try {
                await finishAuthenticated(
                  pending.joinSlug,
                  pending.inviteToken,
                  pending.joinRole,
                );
              } catch (err) {
                setError(
                  humanizeAuthError(
                    err instanceof Error ? err.message : "Authentication failed",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onCancel={() => {
              void (async () => {
                try {
                  const supabase = createClient();
                  await supabase.auth.signOut({ scope: "local" });
                } catch {
                  /* ignore */
                }
                clearAppLocalStorage();
                setMfaPending(null);
                setError(null);
                setInfo(null);
              })();
            }}
          />
        ) : null}

        {!mfaPending ? (
          <>
        <div className="auth-channel" role="tablist" aria-label="Sign-in method">
          <button
            type="button"
            role="tab"
            aria-selected={channel === "email"}
            className={channel === "email" ? "is-active" : undefined}
            onClick={() => {
              setChannel("email");
              setOtpSent(false);
              setShowPassword(false);
              setError(null);
              setInfo(null);
            }}
            disabled={busy}
          >
            Email
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === "phone"}
            className={channel === "phone" ? "is-active" : undefined}
            onClick={() => {
              setChannel("phone");
              setShowPassword(false);
              setError(null);
              setInfo(null);
            }}
            disabled={busy}
          >
            Phone
          </button>
        </div>

        {channel === "email" ? (
          <form className="auth-form" onSubmit={onEmailSubmit}>
            {signupFields}
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                readOnly={Boolean(inviteToken && mode === "signup")}
              />
            </label>
            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="auth-password-field">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  minLength={6}
                  required
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  aria-controls="auth-password"
                  disabled={busy}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setShowPassword((visible) => !visible)}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>
            {mode === "login" ? (
              <p className="auth-forgot">
                <Link href="/forgot-password">Forgot password?</Link>
              </p>
            ) : null}
            {error ? <p className="auth-error">{error}</p> : null}
            {info ? <p className="auth-info">{info}</p> : null}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy
                ? "Working…"
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </button>
            {mode === "signup" || needsConfirmResend || confirmPending ? (
              <button
                type="button"
                className="auth-text-btn"
                disabled={busy}
                onClick={() => void onResendConfirmation()}
              >
                {confirmPending
                  ? "Didn't get the email? Resend confirmation"
                  : "Resend confirmation email"}
              </button>
            ) : null}
          </form>
        ) : otpSent ? (
          <form className="auth-form" onSubmit={onVerifyOtp}>
            <p className="auth-info auth-info-tight">
              Code sent to <strong>{phone}</strong>
            </p>
            <label className="field">
              <span>6-digit code</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={8}
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                required
              />
            </label>
            {error ? <p className="auth-error">{error}</p> : null}
            {info ? <p className="auth-info">{info}</p> : null}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Verifying…" : "Verify & continue"}
            </button>
            <button
              type="button"
              className="auth-text-btn"
              disabled={busy}
              onClick={() => {
                setOtpSent(false);
                setOtp("");
                setInfo(null);
                setError(null);
              }}
            >
              Use a different number
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={onSendOtp}>
            {signupFields}
            <label className="field">
              <span>Phone</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                placeholder="+1 415 555 0100"
                required
              />
            </label>
            {error ? <p className="auth-error">{error}</p> : null}
            {info ? <p className="auth-info">{info}</p> : null}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Sending…" : "Send code"}
            </button>
          </form>
        )}

        <div className="auth-divider" role="separator">
          <span>or</span>
        </div>

        <div className="auth-oauth">
          <button
            type="button"
            className="auth-oauth-btn auth-oauth-btn-google"
            disabled={busy}
            onClick={() => void onOAuth("google")}
          >
            <GoogleIcon />
            {mode === "login" ? "Sign in with Google" : "Continue with Google"}
          </button>
          <button
            type="button"
            className="auth-oauth-btn"
            disabled={busy}
            onClick={() => void onOAuth("azure")}
          >
            <MicrosoftIcon />
            {mode === "login"
              ? "Sign in with Microsoft"
              : "Continue with Microsoft"}
          </button>
        </div>

        <p className="auth-switch">
          {mode === "login" ? (
            <>
              New here?{" "}
              <Link href={authPathWithInvite("/signup", inviteToken)}>
                Create an account
              </Link>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <Link href={authPathWithInvite("/login", inviteToken)}>
                Sign in
              </Link>
            </>
          )}
        </p>
          </>
        ) : null}

        <p className="auth-legal">
          <Link href="/legal/terms">Terms</Link>
          <span aria-hidden="true"> · </span>
          <Link href="/legal/privacy">Privacy</Link>
        </p>
      </div>
    </div>
  );
}
