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
import { effectiveStatus as quoteEffectiveStatus } from "@/lib/quotes";

export function PortalInvoicesList() {
  const searchParams = useSearchParams();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const acceptedQuotes = portal.quotes.filter(
    (quote) => quoteEffectiveStatus(quote) === "accepted",
  );
  const openQuotes = portal.quotes.filter((quote) => {
    const status = quoteEffectiveStatus(quote);
    return status === "sent" || status === "expired";
  });

  return (
    <section className="portal-panel">
      <p className="section-kicker">Billing</p>
      <h2>Invoices</h2>
      <p className="portal-lead">
        Sent invoices for your account. Pay with any mock rail — nothing leaves
        this app.
      </p>
      {portal.invoices.length === 0 ? (
        <div className="portal-empty-block">
          <p className="portal-empty">No invoices yet — you&apos;re not stuck.</p>
          {acceptedQuotes.length > 0 ? (
            <p className="portal-lead">
              You approved {acceptedQuotes.length === 1 ? "a quote" : "quotes"}.
              Your provider will post the invoice here when work is billed.{" "}
              <Link href="/portal/quotes" className="text-link">
                Review quotes
              </Link>
            </p>
          ) : openQuotes.length > 0 ? (
            <p className="portal-lead">
              You still have quotes waiting for a reply.{" "}
              <Link href="/portal/quotes" className="text-link">
                Review quotes
              </Link>
            </p>
          ) : (
            <p className="portal-lead">
              When your provider bills a visit or an approved quote, the invoice
              lands here for payment.
            </p>
          )}
          <div className="portal-actions">
            <Link href="/portal/quotes" className="btn btn-ghost">
              Quotes
            </Link>
            <Link href="/portal/jobs" className="btn btn-ghost">
              Jobs
            </Link>
          </div>
        </div>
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
