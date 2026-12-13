"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { siteAddress } from "@/lib/customers";
import {
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  formatTaxRate,
  invoiceSubtotalCents,
  invoiceTaxCents,
  invoiceTotalCents,
  lineSubtotalCents,
  statusLabel,
} from "@/lib/invoices";
import {
  findPortalInvoice,
  getPortalContext,
  getServerPortalContext,
  paymentMethodLabel,
  subscribePortal,
} from "@/lib/portal";
import { getQuotesSnapshot } from "@/lib/quotes";
import { getJob } from "@/lib/schedule";

export function PortalInvoiceDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();

  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const invoice = findPortalInvoice(params.id);

  const linkedJob = invoice?.jobId ? (getJob(invoice.jobId) ?? null) : null;
  const linkedQuote = linkedJob
    ? (getQuotesSnapshot().quotes.find(
        (quote) =>
          quote.convertedJobId === linkedJob.id &&
          quote.customerId === invoice?.customerId,
      ) ?? null)
    : null;

  if (!invoice || invoice.customerId !== portal.customer?.id) {
    return (
      <section className="portal-panel">
        <h2>Invoice unavailable</h2>
        <p>This invoice is not on your account.</p>
        <Link href="/portal/invoices" className="btn btn-ghost">
          Back to invoices
        </Link>
      </section>
    );
  }

  const currentInvoice = invoice;
  const status = effectiveStatus(currentInvoice);
  const payable = status === "sent" || status === "overdue";
  const site = portal.customer?.sites.find(
    (item) => item.id === currentInvoice.siteId,
  );
  const showDue =
    status === "overdue" || portal.settings.showOverdueToCustomers;

  return (
    <div className="portal-detail portal-print-root">

      <div className="portal-detail-toolbar no-print">
        <Link href="/portal/invoices" className="portal-back">
          ← Invoices
        </Link>
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={() => window.print()}
        >
          Print / save
        </button>
      </div>

      <section className="portal-panel portal-panel-dense portal-doc">
        <div className="portal-doc-brand">
          {portal.settings.logoDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portal.settings.logoDataUrl}
              alt=""
              className="portal-doc-logo"
            />
          ) : (
            <span className="portal-mark" aria-hidden="true">
              ◆
            </span>
          )}
          <div>
            <p className="section-kicker">Invoice</p>
            <p className="portal-doc-brand-name">{portal.businessName}</p>
          </div>
        </div>

        <div className="portal-detail-head">
          <h2>{formatInvoiceNumber(currentInvoice.number)}</h2>
          <span className={`portal-badge status-${status}`}>
            {statusLabel(status)}
          </span>
        </div>

        <p className="portal-meta">
          Issued {formatInvoiceDate(currentInvoice.issueDate)}
          {showDue ? ` · Due ${formatInvoiceDate(currentInvoice.dueDate)}` : ""}
          {site ? ` · ${siteAddress(site)}` : ""}
        </p>

        {(linkedJob || linkedQuote) && (
          <div className="portal-crosslinks no-print">
            {linkedJob ? (
              <Link
                href={`/portal/jobs/${linkedJob.id}`}
                className="portal-chip is-link"
              >
                Job · {linkedJob.title || linkedJob.service || "Visit"}
              </Link>
            ) : null}
            {linkedQuote ? (
              <Link
                href={`/portal/quotes/${linkedQuote.id}`}
                className="portal-chip is-link"
              >
                Quote · #{linkedQuote.number}
              </Link>
            ) : null}
          </div>
        )}

        <ul className="portal-lines portal-lines-dense">
          {currentInvoice.lineItems.map((line) => (
            <li key={line.id}>
              <span>
                {line.description}
                {line.quantity !== 1 ? ` · qty ${line.quantity}` : ""}
              </span>
              <strong>{formatMoney(lineSubtotalCents(line))}</strong>
            </li>
          ))}
        </ul>

        <dl className="portal-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatMoney(invoiceSubtotalCents(currentInvoice))}</dd>
          </div>
          <div>
            <dt>Tax ({formatTaxRate(currentInvoice.taxRateBps)})</dt>
            <dd>{formatMoney(invoiceTaxCents(currentInvoice))}</dd>
          </div>
          <div className="is-strong">
            <dt>You owe</dt>
            <dd>
              {status === "paid"
                ? formatMoney(0)
                : formatMoney(invoiceTotalCents(currentInvoice))}
            </dd>
          </div>
        </dl>

        {status === "paid" ? (
          <div className="portal-receipt">
            Paid {formatMoney(invoiceTotalCents(currentInvoice))}
            {currentInvoice.paidAt
              ? ` on ${new Date(currentInvoice.paidAt).toLocaleDateString()}`
              : ""}
            {currentInvoice.paymentMethod
              ? ` · ${paymentMethodLabel(currentInvoice.paymentMethod)}`
              : ""}
          </div>
        ) : null}

        {currentInvoice.memo ? (
          <p className="portal-terms">{currentInvoice.memo}</p>
        ) : null}
      </section>

      {payable ? (
        <section className="portal-panel portal-panel-dense portal-pay no-print">
          <h3>How to pay</h3>
          {currentInvoice.qboInvoiceLink ? (
            <p>
              <a
                href={currentInvoice.qboInvoiceLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Pay online
              </a>
            </p>
          ) : null}
          <p className="portal-lead">
            {currentInvoice.qboInvoiceLink
              ? "Opens a secure QuickBooks payment page. Questions? Contact "
              : "Use the payment link in your invoice email, or contact "}
            {portal.businessName || "us"}
            {portal.settings.businessPhone
              ? ` at ${portal.settings.businessPhone}`
              : ""}
            {portal.settings.businessEmail
              ? `${portal.settings.businessPhone ? " or " : " at "}${portal.settings.businessEmail}`
              : ""}
            .
          </p>
        </section>
      ) : null}
    </div>
  );
}
