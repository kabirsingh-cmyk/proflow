"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState, useTransition, useSyncExternalStore } from "react";
import {
  effectiveStatus as invoiceEffectiveStatus,
  formatInvoiceNumber,
  formatMoney,
  invoiceTotalCents,
  statusLabel as invoiceStatusLabel,
} from "@/lib/invoices";
import {
  findPortalQuote,
  getPortalContext,
  getServerPortalContext,
  portalQuoteNextStep,
  portalRespondToQuote,
  subscribePortal,
} from "@/lib/portal";
import {
  effectiveStatus,
  formatQuoteNumber,
  quoteTotalCents,
  serviceSubtotalCents,
  statusLabel,
} from "@/lib/quotes";

export function PortalQuoteDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [toast, setToast] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const quote = findPortalQuote(params.id);

  if (!quote || quote.customerId !== portal.customer?.id) {
    return (
      <section className="portal-panel">
        <h2>Quote unavailable</h2>
        <p>This quote is not on your account.</p>
        <Link href="/portal/quotes" className="btn btn-ghost">
          Back to quotes
        </Link>
      </section>
    );
  }

  const currentQuote = quote;
  const status = effectiveStatus(currentQuote);
  const actionable = status === "sent" || status === "expired";
  const next = portalQuoteNextStep(currentQuote, portal.invoices);

  function respond(accept: boolean) {
    startTransition(() => {
      void portalRespondToQuote(currentQuote, accept).then(() => {
        setToast(accept ? "Quote approved — see next steps below" : "Quote declined");
        window.setTimeout(() => setToast(null), 2400);
      });
    });
  }

  return (
    <div className="portal-detail">
      {toast ? <div className="toast">{toast}</div> : null}
      <Link href="/portal/quotes" className="portal-back">
        ← Quotes
      </Link>
      <section className="portal-panel">
        <p className="section-kicker">{portal.businessName}</p>
        <div className="portal-detail-head">
          <h2>{formatQuoteNumber(currentQuote.number)}</h2>
          <span className={`portal-badge status-${status}`}>
            {statusLabel(status)}
          </span>
        </div>
        <ul className="portal-lines">
          {currentQuote.services.map((service) => (
            <li key={service.id}>
              <span>
                {service.name}
                {service.quantity !== 1 ? ` · qty ${service.quantity}` : ""}
              </span>
              <strong>{formatMoney(serviceSubtotalCents(service))}</strong>
            </li>
          ))}
        </ul>
        <dl className="portal-totals">
          <div className="is-strong">
            <dt>Total</dt>
            <dd>{formatMoney(quoteTotalCents(currentQuote))}</dd>
          </div>
        </dl>
        {currentQuote.terms ? (
          <p className="portal-terms">{currentQuote.terms}</p>
        ) : null}
        {actionable ? (
          <div className="portal-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending}
              onClick={() => respond(true)}
            >
              Approve
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() => respond(false)}
            >
              Decline
            </button>
          </div>
        ) : null}
      </section>

      <section className={`portal-panel portal-next-step kind-${next.kind}`}>
        <p className="section-kicker">Next step</p>
        <h3>{next.title}</h3>
        <p className="portal-lead">{next.body}</p>

        {next.kind === "pay_invoice" && next.invoice ? (
          <div className="portal-next-cta">
            <div className="portal-next-invoice">
              <strong>{formatInvoiceNumber(next.invoice.number)}</strong>
              <span>
                {invoiceStatusLabel(invoiceEffectiveStatus(next.invoice))} ·{" "}
                {formatMoney(invoiceTotalCents(next.invoice))}
              </span>
            </div>
            <Link
              href={`/portal/invoices/${next.invoice.id}`}
              className="btn btn-primary"
            >
              {invoiceEffectiveStatus(next.invoice) === "paid"
                ? "View invoice"
                : "Review & pay"}
            </Link>
          </div>
        ) : null}

        {next.kind === "open_invoices" ? (
          <div className="portal-actions">
            {next.invoice ? (
              <Link
                href={`/portal/invoices/${next.invoice.id}`}
                className="btn btn-primary"
              >
                Open invoice
              </Link>
            ) : null}
            <Link href="/portal/invoices" className="btn btn-ghost">
              All invoices ({next.openInvoiceCount})
            </Link>
          </div>
        ) : null}

        {next.kind === "waiting_invoice" ? (
          <div className="portal-actions">
            <Link href="/portal/invoices" className="btn btn-ghost">
              Check invoices
            </Link>
            <Link href="/portal/jobs" className="btn btn-ghost">
              View jobs
            </Link>
          </div>
        ) : null}

        {next.kind === "declined" ? (
          <div className="portal-actions">
            <Link href="/portal/quotes" className="btn btn-ghost">
              Back to quotes
            </Link>
          </div>
        ) : null}
      </section>
    </div>
  );
}
