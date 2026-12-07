import { Suspense } from "react";
import { PortalQuoteDetail } from "@/components/portal/PortalQuoteDetail";

export default function PortalQuoteDetailPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading quote…</div>}>
      <PortalQuoteDetail />
    </Suspense>
  );
}
