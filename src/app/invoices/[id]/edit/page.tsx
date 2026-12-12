"use client";

import Link from "next/link";
import { use, useMemo, useSyncExternalStore } from "react";
import { InvoiceForm } from "@/components/invoices/InvoiceForm";
import {
  formatInvoiceNumber,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoicePaidCents,
  subscribeInvoices,
} from "@/lib/invoices";

export default function EditInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const state = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const invoice = useMemo(
    () => state.invoices.find((item) => item.id === id) ?? null,
    [state.invoices, id],
  );

  if (!invoice) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Invoice not found</h2>
          <p className="body-copy">It may have been removed from this workspace.</p>
          <Link href="/invoices" className="btn btn-primary">
            Back to invoices
          </Link>
        </section>
      </div>
    );
  }

  if (invoicePaidCents(invoice) > 0) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>This invoice has payments recorded</h2>
          <p className="body-copy">
            Delete its payments before changing the invoice.
          </p>
          <Link href={`/invoices/${invoice.id}`} className="btn btn-primary">
            Back to invoice
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href={`/invoices/${invoice.id}`} className="text-link">
              {formatInvoiceNumber(invoice.number)}
            </Link>
          </p>
          <h1 className="page-title">Edit invoice</h1>
          <p className="page-lede">
            Update line items, tax, customer/site, and dates. Paid and void
            invoices should stay read-only from the detail view.
          </p>
        </div>
      </section>
      <InvoiceForm mode="edit" initial={invoice} />
    </div>
  );
}
