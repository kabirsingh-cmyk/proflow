import { Suspense } from "react";
import { BatchInvoicesPage } from "@/components/invoices/BatchInvoicesPage";

export default function BatchInvoicesRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <BatchInvoicesPage />
    </Suspense>
  );
}
