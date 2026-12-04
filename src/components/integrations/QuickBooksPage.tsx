"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { QuickBooksPanel } from "@/components/integrations/QuickBooksPanel";

function QuickBooksPageInner() {
  const params = useSearchParams();
  const error = params.get("error");
  const connected = params.get("connected");

  return (
    <div className="profile-page settings-page qb-page is-ready">
      <section className="hero-band qb-page-hero">
        <div>
          <p className="section-kicker">Accounting connector</p>
          <h1 className="page-title">QuickBooks</h1>
          <p className="page-lede">
            Intuit OAuth for Kabir’s app, plus a demo books path that syncs
            customers and invoices into the existing Money surface — no Xero or
            Sage in this slice.
          </p>
        </div>
        <div className="qb-orb" aria-hidden="true" />
      </section>

      <QuickBooksPanel
        variant="page"
        initialError={error}
        initialConnected={connected}
      />
    </div>
  );
}

export function QuickBooksPage() {
  return (
    <Suspense
      fallback={
        <div className="profile-page settings-page qb-page">
          <section className="hero-band">
            <p className="section-kicker">Accounting connector</p>
            <h1 className="page-title">QuickBooks</h1>
          </section>
        </div>
      }
    >
      <QuickBooksPageInner />
    </Suspense>
  );
}
