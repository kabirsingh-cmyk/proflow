"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  effectiveStatus,
  formatInvoiceNumber,
  formatMoney,
  invoiceTotalCents,
  statusLabel,
} from "@/lib/invoices";
import {
  getPortalContext,
  getServerPortalContext,
  subscribePortal,
} from "@/lib/portal";

export function PortalInvoicesList() {
  const searchParams = useSearchParams();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );

  return (
    <section className="portal-panel">
      <p className="section-kicker">Billing</p>
      <h2>Invoices</h2>
      <p className="portal-lead">
        Sent invoices for your account. Pay with any mock rail — nothing leaves
        this app.
      </p>
      {portal.invoices.length === 0 ? (
        <p className="portal-empty">You&apos;re all set — no invoices yet.</p>
      ) : (
        <ul className="portal-list">
          {portal.invoices.map((invoice) => (
            <li key={invoice.id}>
              <Link href={`/portal/invoices/${invoice.id}`} className="portal-row">
                <div>
                  <strong>{formatInvoiceNumber(invoice.number)}</strong>
                  <span>
                    Issued {invoice.issueDate}
                    {portal.settings.showOverdueToCustomers
                      ? ` · Due ${invoice.dueDate}`
                      : ""}
                  </span>
                </div>
                <div className="portal-row-end">
                  <span className={`portal-badge status-${effectiveStatus(invoice)}`}>
                    {statusLabel(effectiveStatus(invoice))}
                  </span>
                  <strong>{formatMoney(invoiceTotalCents(invoice))}</strong>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
