"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { InvoiceCredits } from "@/components/invoices/InvoiceCredits";
import { siteAddress } from "@/lib/customers";
import {
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  formatTaxRate,
  invoiceBalanceCents,
  invoiceSubtotalCents,
  invoiceTaxCents,
  invoiceTotalCents,
  lineSubtotalCents,
  statusLabel,
} from "@/lib/invoices";
import { invoiceRetentionHeldCents, retentionDueNowNote } from "@/lib/retention";
import {
  findPortalInvoice,
  getPortalContext,
  getServerPortalContext,
  paymentMethodLabel,
  subscribePortal,
} from "@/lib/portal";
import { getQuotesSnapshot } from "@/lib/quotes";
import { getJob } from "@/lib/schedule";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function PortalInvoiceDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [cardAvailable, setCardAvailable] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payPending, startPay] = useTransition();

  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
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

  const invoicePayStatus = invoice ? effectiveStatus(invoice) : null;
  const cardPayEligible =
    invoicePayStatus === "sent" || invoicePayStatus === "overdue";
  if (!cardPayEligible && cardAvailable) {
    setCardAvailable(false);
  }

  useEffect(() => {
    if (!invoice || !cardPayEligible) return;
    let cancelled = false;
    void fetch(`/api/portal/invoices/${encodeURIComponent(invoice.id)}/checkout`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = (await res.json()) as { available?: boolean };
        if (!cancelled) setCardAvailable(Boolean(json.available));
      })
      .catch(() => {
        if (!cancelled) setCardAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoice, cardPayEligible]);

  if (!workspace.ready) {
    return (
      <section className="portal-panel">
        <p>Loading invoice…</p>
      </section>
    );
  }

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
  const balance = invoiceBalanceCents(currentInvoice);
  const site = portal.customer?.sites.find(
    (item) => item.id === currentInvoice.siteId,
  );
  const showDue =
    status === "overdue" || portal.settings.showOverdueToCustomers;
  const paidJustNow = searchParams.get("paid") === "1";
  const payCancelled = searchParams.get("pay") === "cancelled";

  function payByCard() {
    setPayError(null);
    startPay(async () => {
      try {
        const res = await fetch(
          `/api/portal/invoices/${encodeURIComponent(currentInvoice.id)}/checkout`,
          { method: "POST" },
        );
        const json = (await res.json()) as {
          ok?: boolean;
          url?: string;
          error?: string;
        };
        if (!res.ok || !json.url) {
          setPayError(json.error || "Card pay is not available right now.");
          setCardAvailable(false);
          return;
        }
        window.location.href = json.url;
      } catch {
        setPayError("Could not start card payment. Try again.");
      }
    });
  }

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
          {currentInvoice.lineItems.map((line) =>
            line.heading ? (
              <li key={line.id}>
                <strong>{line.description}</strong>
              </li>
            ) : (
              <li key={line.id}>
                <span>
                  {line.description}
                  {line.quantity !== 1 ? ` · qty ${line.quantity}` : ""}
                </span>
                <strong>{formatMoney(lineSubtotalCents(line))}</strong>
              </li>
            ),
          )}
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
            <dt>Amount due now</dt>
            <dd>
              {status === "paid"
                ? formatMoney(0)
                : formatMoney(balance > 0 ? balance : invoiceTotalCents(currentInvoice))}
            </dd>
          </div>
        </dl>
        {invoiceRetentionHeldCents(currentInvoice) > 0 ? (
          <p className="portal-terms">
            {retentionDueNowNote(invoiceRetentionHeldCents(currentInvoice), formatMoney)}
          </p>
        ) : null}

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

      <InvoiceCredits invoice={currentInvoice} portal />

      {payable ? (
        <section className="portal-panel portal-panel-dense portal-pay no-print">
          <h3>How to pay</h3>
          {paidJustNow ? (
            <p className="portal-lead">
              Thanks — if your card payment went through, this invoice will show
              as paid in a moment. Refresh if it still looks open.
            </p>
          ) : null}
          {payCancelled ? (
            <p className="portal-lead">Card payment was cancelled. You can try again anytime.</p>
          ) : null}
          {cardAvailable ? (
            <p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={payPending || balance <= 0}
                onClick={payByCard}
              >
                {payPending ? "Starting checkout…" : `Pay ${formatMoney(balance)} by card`}
              </button>
            </p>
          ) : null}
          {payError ? <p className="portal-lead">{payError}</p> : null}
          {currentInvoice.qboInvoiceLink ? (
            <p>
              <a
                href={currentInvoice.qboInvoiceLink}
                target="_blank"
                rel="noopener noreferrer"
                className={cardAvailable ? "btn btn-ghost" : "btn btn-primary"}
              >
                {cardAvailable ? "Pay via QuickBooks" : "Pay online"}
              </a>
            </p>
          ) : null}
          <p className="portal-lead">
            {cardAvailable
              ? "Card pay opens a secure Stripe checkout. Questions? Contact "
              : currentInvoice.qboInvoiceLink
                ? "Opens a secure QuickBooks payment page. Questions? Contact "
                : "Online card pay is not set up for this business yet. Contact "}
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
