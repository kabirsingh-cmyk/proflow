import { Suspense } from "react";
import { PortalQuotesList } from "@/components/portal/PortalQuotes";

export default function PortalQuotesPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading quotes…</div>}>
      <PortalQuotesList />
    </Suspense>
  );
}
