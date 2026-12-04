"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace, resetWorkspace } from "@/lib/workspace/store";

type Mode = "login" | "signup";

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [fullName, setFullName] = useState("");
  const [workspaceCode, setWorkspaceCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      if (mode === "signup") {
        const { error: signError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              business_name: businessName.trim() || "Proflow workspace",
              join_slug: workspaceCode.trim().toLowerCase() || null,
            },
          },
        });
        if (signError) throw signError;
        if (workspaceCode.trim()) {
          window.localStorage.setItem(
            "proflow.join.slug",
            workspaceCode.trim().toLowerCase(),
          );
        }
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signError) throw signError;
      }
      resetWorkspace();
      await ensureWorkspace();
      router.replace("/schedule");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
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
