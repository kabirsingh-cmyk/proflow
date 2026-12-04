"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace, resetWorkspace } from "@/lib/workspace/store";

type Mode = "login" | "signup";

const JOIN_SLUG_KEY = "proflow.join.slug";

function humanizeAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("workspace not found")) {
    return "That workspace code was not found. Check the join code and try again.";
  }
  if (
    lower.includes("email logins are disabled") ||
    lower.includes("email_provider_disabled")
  ) {
    return "Email sign-in is turned off for this project. In Supabase → Authentication → Sign In / Providers, enable Email.";
  }
  if (lower.includes("invalid login")) {
    return "Email or password is incorrect.";
  }
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "That email already has an account. Sign in instead.";
  }
  if (lower.includes("email not confirmed")) {
    return "Confirm your email from the link we sent, then sign in.";
  }
  return message;
}

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [fullName, setFullName] = useState("");
  const [workspaceCode, setWorkspaceCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const join = searchParams.get("join")?.trim().toLowerCase();
    if (join) setWorkspaceCode(join);

    const err = searchParams.get("error");
    if (err === "auth") {
      setError("Sign-in link expired or failed. Try signing in again.");
    }
  }, [searchParams]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const joinSlug = workspaceCode.trim().toLowerCase() || null;
      const nextPath = searchParams.get("next");
      const safeNext =
        nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
          ? nextPath
          : "/schedule";

      if (mode === "signup") {
        if (joinSlug) {
          const { data: exists, error: existsError } = await supabase.rpc(
            "workspace_slug_exists",
            { org_slug: joinSlug },
          );
          if (existsError) throw existsError;
          if (!exists) {
            throw new Error("Workspace not found");
          }
          window.localStorage.setItem(JOIN_SLUG_KEY, joinSlug);
        } else {
          window.localStorage.removeItem(JOIN_SLUG_KEY);
        }

        const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
        const { data: signData, error: signError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo,
            data: {
              full_name: fullName.trim(),
              business_name: businessName.trim() || "Proflow workspace",
              join_slug: joinSlug,
            },
          },
        });
        if (signError) throw signError;

        if (!signData.session) {
          setInfo(
            joinSlug
              ? "Check your email to confirm your account, then sign in — you’ll join that workspace automatically."
              : "Check your email to confirm your account, then sign in to open your workspace.",
          );
          return;
        }
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signError) throw signError;
      }

      resetWorkspace();
      const workspace = await ensureWorkspace({
        preferJoinSlug: joinSlug,
        requireJoin: Boolean(joinSlug && mode === "signup"),
      });
      if (workspace.error) {
        throw new Error(workspace.error);
      }
      router.replace(safeNext);
      router.refresh();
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

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <p className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Proflow</span>
        </p>
        <h1 className="auth-title">
          {mode === "login" ? "Sign in" : "Create your workspace"}
        </h1>
        <p className="auth-copy">
          {mode === "login"
            ? "Shared customers, schedule, quotes, and invoices for your org."
            : "One org for your crew — multi-user from day one."}
        </p>

        <form className="auth-form" onSubmit={onSubmit}>
          {mode === "signup" ? (
            <>
              <label className="field">
                <span>Your name</span>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  autoComplete="name"
                  required
                />
              </label>
              <label className="field">
                <span>Business name</span>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  autoComplete="organization"
                  placeholder="Greenline Crew"
                  disabled={Boolean(workspaceCode.trim())}
                />
              </label>
              <label className="field">
                <span>Join workspace code (optional)</span>
                <input
                  value={workspaceCode}
                  onChange={(e) => setWorkspaceCode(e.target.value)}
                  placeholder="greenline-crew"
                  autoComplete="off"
                />
              </label>
            </>
          ) : null}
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
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={6}
              required
            />
          </label>
          {error ? <p className="auth-error">{error}</p> : null}
          {info ? <p className="auth-info">{info}</p> : null}
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Working…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        <p className="auth-switch">
          {mode === "login" ? (
            <>
              New here? <Link href="/signup">Create an account</Link>
            </>
          ) : (
            <>
              Already have an account? <Link href="/login">Sign in</Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
