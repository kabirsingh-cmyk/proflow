"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { humanizeSecurityError } from "@/lib/auth/security";

type FactorRow = {
  id: string;
  friendly_name?: string;
  factor_type: string;
};

/**
 * Shared TOTP challenge UI for login (/login inline + /mfa after OAuth).
 * Verifies against the first verified totp factor.
 */
export function MfaChallengePanel({
  onVerified,
  onCancel,
  title = "Authenticator code",
  copy = "Enter the 6-digit code from your authenticator app to finish signing in.",
}: {
  onVerified: () => void | Promise<void>;
  onCancel?: () => void;
  title?: string;
  copy?: string;
}) {
  const [factors, setFactors] = useState<FactorRow[]>([]);
  const [factorId, setFactorId] = useState<string>("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data, error: listError } = await supabase.auth.mfa.listFactors();
        if (listError) throw listError;
        const totp = (data?.totp ?? []).map((f) => ({
          id: f.id,
          friendly_name: f.friendly_name,
          factor_type: f.factor_type,
        }));
        if (!cancelled) {
          setFactors(totp);
          setFactorId(totp[0]?.id ?? "");
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            humanizeSecurityError(
              err instanceof Error ? err.message : "Could not load authenticators",
            ),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!factorId) {
      setError("No authenticator is enrolled on this account.");
      return;
    }
    const trimmed = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(trimmed)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { data: challenge, error: challengeError } =
        await supabase.auth.mfa.challenge({ factorId });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: trimmed,
      });
      if (verifyError) throw verifyError;
      await onVerified();
    } catch (err) {
      setError(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not verify code",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={onSubmit}>
      <div>
        <h2 className="auth-title" style={{ fontSize: "1.35rem" }}>
          {title}
        </h2>
        <p className="auth-copy">{copy}</p>
      </div>

      {loading ? <p className="auth-info">Loading authenticators…</p> : null}

      {!loading && factors.length > 1 ? (
        <label className="field">
          <span>Authenticator</span>
          <select
            value={factorId}
            onChange={(e) => setFactorId(e.target.value)}
            disabled={busy}
          >
            {factors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.friendly_name?.trim() || "Authenticator app"}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="field">
        <span>6-digit code</span>
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          disabled={busy || loading || !factorId}
          required
        />
      </label>

      {error ? <p className="auth-error">{error}</p> : null}

      <button type="submit" className="btn-primary" disabled={busy || loading || !factorId}>
        {busy ? "Verifying…" : "Verify and continue"}
      </button>

      {onCancel ? (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      ) : null}
    </form>
  );
}
