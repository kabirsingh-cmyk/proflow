import Link from "next/link";
import { Suspense } from "react";
import { InvoiceForm } from "@/components/invoices/InvoiceForm";

function NewInvoiceInner() {
  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/invoices" className="text-link">
              Invoices
            </Link>
          </p>
          <h1 className="page-title">New invoice</h1>
          <p className="page-lede">
            Draft against an existing customer and site. Tax and due dates follow
            your workspace payment defaults until you override them.
          </p>
        </div>
      </section>
      <InvoiceForm mode="create" />
    </div>
  );
}

export default function NewInvoicePage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <NewInvoiceInner />
    </Suspense>
  );
}
