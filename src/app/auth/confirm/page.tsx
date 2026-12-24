"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  loginPathAfterConfirmFailure,
  safeInternalPath,
} from "@/lib/auth/signup-outcome";
import { createClient } from "@/lib/supabase/client";

function AuthConfirmInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeInternalPath(searchParams.get("next"));
  const [message, setMessage] = useState("Finishing email confirmation…");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const code = searchParams.get("code");
        if (code) {
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (cancelled) return;
          if (exchangeError) {
            router.replace(loginPathAfterConfirmFailure(next));
            return;
          }
        }
        // Browser client also reads implicit tokens from the URL hash.
        const { data, error } = await supabase.auth.getSession();
        if (cancelled) return;
        if (error || !data.session) {
          router.replace(loginPathAfterConfirmFailure(next));
          return;
        }
        const { data: aal } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (cancelled) return;
        if (aal?.currentLevel === "aal1" && aal.nextLevel === "aal2") {
          router.replace(`/mfa?next=${encodeURIComponent(next)}`);
          return;
        }
        router.replace(next);
        router.refresh();
      } catch {
        if (!cancelled) {
          setMessage("Could not finish confirmation. Redirecting to sign in…");
          router.replace(loginPathAfterConfirmFailure(next));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [next, router, searchParams]);

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <p className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Jobsflow</span>
        </p>
        <h1 className="auth-title">Confirming your email</h1>
        <p className="auth-copy">{message}</p>
      </div>
    </div>
  );
}

export default function AuthConfirmPage() {
  return (
    <Suspense fallback={<div className="auth-shell" />}>
      <AuthConfirmInner />
    </Suspense>
  );
}
