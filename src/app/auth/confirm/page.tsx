"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  authPathWithInvite,
  clearBrowserHash,
  CONFIRM_LINK_EXPIRED_MESSAGE,
  inviteTokenFromNextPath,
  loginPathAfterConfirmFailure,
  loginPathAfterEmailConfirmed,
  parseConfirmHash,
} from "@/lib/auth/signup-outcome";
import { safeInternalPath } from "@/lib/auth/safe-path";
import { createClient } from "@/lib/supabase/client";

/** Survives Strict Mode remounts after the URL hash is cleared. */
let rememberedConfirmHash = "";

function currentConfirmHash() {
  if (typeof window === "undefined") return rememberedConfirmHash;
  const live = window.location.hash;
  if (live && live !== "#") {
    rememberedConfirmHash = live;
    return live;
  }
  return rememberedConfirmHash;
}

function AuthConfirmInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeInternalPath(searchParams.get("next"));
  const invite = inviteTokenFromNextPath(next);
  const [message, setMessage] = useState("Finishing email confirmation…");
  const [expired, setExpired] = useState(false);
  const handledHash = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (handledHash.current) return;
        const hashOutcome = parseConfirmHash(currentConfirmHash());
        if (hashOutcome.kind === "success") {
          // @supabase/ssr forces PKCE, which rejects implicit hash tokens.
          // Clearing the hash can re-run this effect; do not fall through
          // to the no-session confirm-failure redirect after that.
          handledHash.current = true;
          clearBrowserHash();
          router.replace(loginPathAfterEmailConfirmed(next));
          return;
        }
        if (hashOutcome.kind === "error") {
          handledHash.current = true;
          clearBrowserHash();
          if (!cancelled) {
            setExpired(true);
            setMessage(CONFIRM_LINK_EXPIRED_MESSAGE);
          }
          return;
        }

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
        <h1 className="auth-title">
          {expired ? "Confirmation link expired" : "Confirming your email"}
        </h1>
        <p className="auth-copy">{message}</p>
        {expired ? (
          <p className="auth-switch">
            <Link href={authPathWithInvite("/signup", invite)}>
              Resend confirmation email
            </Link>
          </p>
        ) : null}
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
