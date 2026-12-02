import { Suspense } from "react";
import { InvoicesList } from "@/components/invoices/InvoicesList";

export default function InvoicesPage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InvoicesList />
    </Suspense>
  );
}
