"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { resolveAuthRedirectOrigin } from "@/lib/supabase/origin";

function humanizeResetError(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes("email logins are disabled") ||
    lower.includes("email_provider_disabled")
  ) {
    return "Email sign-in is turned off for this project. In Supabase → Authentication → Providers, enable Email.";
  }
  if (lower.includes("rate limit") || lower.includes("over_email_send_rate_limit")) {
    return "Too many reset emails just now. Wait a minute and try again.";
  }
  if (lower.includes("redirect") && lower.includes("not allowed")) {
    return "Password reset redirect URL is not allowlisted in Supabase → Authentication → URL Configuration.";
  }
  return message;
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const origin = resolveAuthRedirectOrigin(window.location.origin);
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`;
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo },
      );
      if (resetError) throw resetError;
      setSent(true);
    } catch (err) {
      setError(
        humanizeResetError(
          err instanceof Error ? err.message : "Could not send reset email",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <p className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Jobsflow</span>
        </p>
        <h1 className="auth-title">Reset password</h1>
        <p className="auth-copy">
          {sent
            ? "If that email has an account, we sent a reset link. Check your inbox and spam folder."
            : "Enter your work email and we’ll send a link to choose a new password."}
        </p>

        {sent ? (
          <div className="auth-form">
            <p className="auth-info">
              Sent to <strong>{email.trim()}</strong>. The link expires after a
              short time — request another if it does.
            </p>
            <Link href="/login" className="btn-primary auth-link-btn">
              Back to sign in
            </Link>
            <button
              type="button"
              className="auth-text-btn"
              disabled={busy}
              onClick={() => {
                setSent(false);
                setError(null);
              }}
            >
              Use a different email
            </button>
          </div>
        ) : (
          <form className="auth-form" onSubmit={onSubmit}>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            {error ? <p className="auth-error">{error}</p> : null}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}

        <p className="auth-switch">
          Remembered it? <Link href="/login">Sign in</Link>
        </p>

        <p className="auth-legal">
          <Link href="/legal/terms">Terms</Link>
          <span aria-hidden="true"> · </span>
          <Link href="/legal/privacy">Privacy</Link>
        </p>
      </div>
    </div>
  );
}
