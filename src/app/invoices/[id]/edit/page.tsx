"use client";

import Link from "next/link";
import { use, useMemo, useSyncExternalStore } from "react";
import { InvoiceForm } from "@/components/invoices/InvoiceForm";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  formatInvoiceNumber,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoicePaidCents,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export default function EditInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const invoice = useMemo(
    () => state.invoices.find((item) => item.id === id) ?? null,
    [state.invoices, id],
  );

  // Mount the form only after the real row is loaded. InvoiceForm copies
  // `initial` into state once, so a seed row would stick and Save would
  // overwrite the database invoice.
  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading invoice…" />
        </section>
      </div>
    );
  }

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
        </div>
      </section>
      <InvoiceForm mode="edit" initial={invoice} />
    </div>
  );
}
