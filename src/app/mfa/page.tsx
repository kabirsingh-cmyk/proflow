"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MfaChallengePanel } from "@/components/auth/MfaChallengePanel";
import { createClient } from "@/lib/supabase/client";
import { clearAppLocalStorage } from "@/lib/auth/clear-app-storage";

function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
}

function MfaPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const [busy, setBusy] = useState(false);

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <p className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Jobsflow</span>
        </p>
        <h1 className="auth-title">Check your authenticator</h1>
        <p className="auth-copy">
          You signed in — confirm the second factor to continue into Jobsflow.
        </p>

        <MfaChallengePanel
          onVerified={async () => {
            setBusy(true);
            router.replace(next);
            router.refresh();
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
              router.replace("/login");
            })();
          }}
        />

        {busy ? <p className="auth-info">Continuing…</p> : null}

        <p className="auth-legal">
          <Link href="/legal/terms">Terms</Link>
          <span aria-hidden="true"> · </span>
          <Link href="/legal/privacy">Privacy</Link>
        </p>
      </div>
    </div>
  );
}

export default function MfaPage() {
  return (
    <Suspense fallback={<div className="auth-shell" />}>
      <MfaPageInner />
    </Suspense>
  );
}
