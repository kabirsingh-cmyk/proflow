"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState, useTransition, useSyncExternalStore } from "react";
import { siteAddress } from "@/lib/customers";
import {
  effectiveStatus,
  formatInvoiceNumber,
  formatMoney,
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
  subscribePortal,
} from "@/lib/portal";

export function PortalInvoiceDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [toast, setToast] = useState<string | null>(null);
  const [selected, setSelected] = useState<PaymentMethod>("stripe");
  const [pending, startTransition] = useTransition();

  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const invoice = findPortalInvoice(params.id);
  const rails = portalPaymentRails(portal.settings);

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
    <div className="portal-detail">
      {toast ? <div className="toast">{toast}</div> : null}

      <Link href="/portal/invoices" className="portal-back">
        ← Invoices
      </Link>

      <section className="portal-panel">
        <p className="section-kicker">{portal.businessName}</p>
        <div className="portal-detail-head">
          <h2>{formatInvoiceNumber(currentInvoice.number)}</h2>
          <span className={`portal-badge status-${status}`}>
            {statusLabel(status)}
          </span>
        </div>
        <p className="portal-meta">
          Issued {currentInvoice.issueDate}
          {portal.settings.showOverdueToCustomers
            ? ` · Due ${currentInvoice.dueDate}`
            : ""}
          {site ? ` · ${siteAddress(site)}` : ""}
        </p>

        <ul className="portal-lines">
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
            <dt>Tax</dt>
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
      </section>

      {payable ? (
        <section className="portal-panel portal-pay">
          <h3>How would you like to pay?</h3>
          <p className="portal-lead">
            Choose a rail. This shell records intent / paid locally — Stripe,
            Cash App, Zelle, Venmo, and PayPal stay disconnected.
          </p>
          <div className="portal-rails" role="radiogroup" aria-label="Payment method">
            {rails.map((rail) => (
              <button
                key={rail.id}
                type="button"
                className={`portal-rail${selected === rail.id ? " is-selected" : ""}`}
                onClick={() => setSelected(rail.id)}
                aria-pressed={selected === rail.id}
              >
                <strong>
                  {rail.label}
                  {rail.connected ? (
                    <span className="portal-rail-usual">Enabled</span>
                  ) : (
                    <span className="portal-rail-usual is-muted">Stub</span>
                  )}
                </strong>
                <span>{rail.hint}</span>
              </button>
            ))}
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
