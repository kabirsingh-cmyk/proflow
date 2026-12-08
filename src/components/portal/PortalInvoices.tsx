"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  invoiceTotalCents,
  statusLabel,
  type InvoiceStatus,
} from "@/lib/invoices";
import {
  getPortalContext,
  getServerPortalContext,
  subscribePortal,
} from "@/lib/portal";
import { effectiveStatus as quoteEffectiveStatus } from "@/lib/quotes";

type InvoiceChip = "all" | "unpaid" | "overdue" | "paid";

function matchesChip(status: InvoiceStatus, chip: InvoiceChip): boolean {
  if (chip === "all") return true;
  if (chip === "unpaid") return status === "sent" || status === "overdue";
  if (chip === "overdue") return status === "overdue";
  return status === "paid";
}

export function PortalInvoicesList() {
  const searchParams = useSearchParams();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const [chip, setChip] = useState<InvoiceChip>("unpaid");
  const acceptedQuotes = portal.quotes.filter(
    (quote) => quoteEffectiveStatus(quote) === "accepted",
  );
  const openQuotes = portal.quotes.filter((quote) => {
    const status = quoteEffectiveStatus(quote);
    return status === "sent" || status === "expired";
  });

  const visible = useMemo(
    () =>
      portal.invoices.filter((invoice) =>
        matchesChip(effectiveStatus(invoice), chip),
      ),
    [portal.invoices, chip],
  );

  const chips: { id: InvoiceChip; label: string }[] = [
    { id: "unpaid", label: "Unpaid" },
    { id: "overdue", label: "Overdue" },
    { id: "paid", label: "Paid" },
    { id: "all", label: "All" },
  ];

  return (
    <section className="portal-panel portal-panel-dense">
      <p className="section-kicker">Billing</p>
      <div className="portal-detail-head">
        <h2>Invoices</h2>
      </div>
      <p className="portal-lead">
        Pay with any mock rail — Card, Venmo, Cash App, PayPal, Zelle, or cash.
        Nothing leaves this app.
      </p>

      {portal.invoices.length > 0 ? (
        <div
          className="portal-chip-row"
          role="toolbar"
          aria-label="Invoice filters"
        >
          {chips.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`portal-chip${chip === item.id ? " is-selected" : ""}`}
              onClick={() => setChip(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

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
      ) : visible.length === 0 ? (
        <p className="portal-empty">No invoices in this filter.</p>
      ) : (
        <ul className="portal-list">
          {visible.map((invoice) => {
            const status = effectiveStatus(invoice);
            const showDue =
              status === "overdue" || portal.settings.showOverdueToCustomers;
            return (
              <li key={invoice.id}>
                <Link
                  href={`/portal/invoices/${invoice.id}`}
                  className="portal-row portal-row-dense"
                >
                  <div>
                    <strong>{formatInvoiceNumber(invoice.number)}</strong>
                    <span>
                      Issued {formatInvoiceDate(invoice.issueDate)}
                      {showDue
                        ? ` · Due ${formatInvoiceDate(invoice.dueDate)}`
                        : ""}
                    </span>
                  </div>
                  <div className="portal-row-end">
                    <span className={`portal-badge status-${status}`}>
                      {statusLabel(status)}
                    </span>
                    <strong>{formatMoney(invoiceTotalCents(invoice))}</strong>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
