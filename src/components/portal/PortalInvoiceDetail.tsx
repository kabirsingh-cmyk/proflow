"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState, useTransition, useSyncExternalStore } from "react";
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
  type PaymentMethod,
} from "@/lib/invoices";
import {
  findPortalInvoice,
  getPortalContext,
  getServerPortalContext,
  paymentMethodLabel,
  portalPayInvoice,
  portalPaymentRails,
  portalUsualPaymentMethod,
  subscribePortal,
} from "@/lib/portal";
import { getQuotesSnapshot } from "@/lib/quotes";
import { getJob } from "@/lib/schedule";

export function PortalInvoiceDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [toast, setToast] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [selectedOverride, setSelectedOverride] =
    useState<PaymentMethod | null>(null);

  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const invoice = findPortalInvoice(params.id);
  const rails = portalPaymentRails(portal.settings);
  const usual = portalUsualPaymentMethod(portal.invoices);
  const selected = selectedOverride ?? usual ?? "stripe";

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

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2400);
  }

  function pay() {
    startTransition(() => {
      void portalPayInvoice(currentInvoice, selected).then(() => {
        flash(`Recorded mock paid via ${paymentMethodLabel(selected)}`);
      });
    });
  }

  return (
    <div className="portal-detail portal-print-root">
      {toast ? <div className="toast no-print">{toast}</div> : null}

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
            <p className="portal-receipt-note">
              Mock receipt — no live processor charged.
            </p>
          </div>
        ) : null}

        {currentInvoice.memo ? (
          <p className="portal-terms">{currentInvoice.memo}</p>
        ) : null}
      </section>

      {payable ? (
        <section className="portal-panel portal-panel-dense portal-pay no-print">
          <h3>How would you like to pay?</h3>
          <p className="portal-lead">
            Choose a rail. This shell records paid locally — Stripe, Cash App,
            Zelle, Venmo, and PayPal stay disconnected.
          </p>
          <div
            className="portal-rails is-grid"
            role="radiogroup"
            aria-label="Payment method"
          >
            {rails.map((rail) => {
              const isUsual = usual === rail.id;
              return (
                <button
                  key={rail.id}
                  type="button"
                  className={`portal-rail${selected === rail.id ? " is-selected" : ""}`}
                  onClick={() => setSelectedOverride(rail.id)}
                  aria-pressed={selected === rail.id}
                >
                  <strong>
                    {rail.label}
                    {isUsual ? (
                      <span className="portal-rail-usual">Usual</span>
                    ) : rail.connected ? (
                      <span className="portal-rail-usual">Enabled</span>
                    ) : (
                      <span className="portal-rail-usual is-muted">Stub</span>
                    )}
                  </strong>
                  <span>{rail.hint}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="btn btn-primary portal-pay-cta"
            disabled={pending}
            onClick={pay}
          >
            {pending
              ? "Recording…"
              : `Pay this invoice · ${formatMoney(invoiceTotalCents(currentInvoice))}`}
          </button>
          <p className="portal-fineprint">
            Mock payment only. No card data is collected and no external API is
            called.
          </p>
        </section>
      ) : null}
    </div>
  );
}
