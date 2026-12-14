"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

function humanizeUpdateError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("same as the old") || lower.includes("same_password")) {
    return "Pick a password you haven’t used recently.";
  }
  if (lower.includes("weak") || lower.includes("at least")) {
    return "Use at least 6 characters for your new password.";
  }
  if (
    lower.includes("session") ||
    lower.includes("not authenticated") ||
    lower.includes("jwt")
  ) {
    return "That reset link expired or already was used. Request a new one.";
  }
  return message;
}

export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!cancelled) {
          setReady(Boolean(data.session));
          if (!data.session) {
            setError(
              "That reset link expired or already was used. Request a new one.",
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setReady(false);
          setError(
            humanizeUpdateError(
              err instanceof Error ? err.message : "Could not verify reset link",
            ),
          );
        }
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords don’t match.");
      return;
    }
    if (password.length < 6) {
      setError("Use at least 6 characters for your new password.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) throw updateError;
      setDone(true);
      router.refresh();
    } catch (err) {
      setError(
        humanizeUpdateError(
          err instanceof Error ? err.message : "Could not update password",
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
        <h1 className="auth-title">
          {done ? "Password updated" : "Choose a new password"}
        </h1>
        <p className="auth-copy">
          {done
            ? "You’re signed in with the new password. Head into Jobsflow when you’re ready."
            : "Pick something you’ll remember — at least 6 characters."}
        </p>

        {checking ? (
          <p className="auth-info">Checking your reset link…</p>
        ) : done ? (
          <div className="auth-form">
            <Link href="/" className="btn-primary auth-link-btn">
              Continue to Jobsflow
            </Link>
          </div>
        ) : ready ? (
          <form className="auth-form" onSubmit={onSubmit}>
            <label className="field">
              <span>New password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
            </label>
            <label className="field">
              <span>Confirm password</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
            </label>
            {error ? <p className="auth-error">{error}</p> : null}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Save new password"}
            </button>
          </form>
        ) : (
          <div className="auth-form">
            {error ? <p className="auth-error">{error}</p> : null}
            <Link href="/forgot-password" className="btn-primary auth-link-btn">
              Request a new link
            </Link>
            <p className="auth-switch" style={{ marginTop: 0 }}>
              Or <Link href="/login">sign in</Link>
            </p>
          </div>
        )}

        <p className="auth-legal">
          <Link href="/legal/terms">Terms</Link>
          <span aria-hidden="true"> · </span>
          <Link href="/legal/privacy">Privacy</Link>
        </p>
      </div>
    </div>
  );
}
