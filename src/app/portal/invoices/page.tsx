import { Suspense } from "react";
import { PortalInvoicesList } from "@/components/portal/PortalInvoices";

export default function PortalInvoicesPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading invoices…</div>}>
      <PortalInvoicesList />
    </Suspense>
  );
}
