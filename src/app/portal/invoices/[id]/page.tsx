import { Suspense } from "react";
import { PortalInvoiceDetail } from "@/components/portal/PortalInvoiceDetail";

export default function PortalInvoiceDetailPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading invoice…</div>}>
      <PortalInvoiceDetail />
    </Suspense>
  );
}
