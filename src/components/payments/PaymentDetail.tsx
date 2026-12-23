"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  subscribeInvoices,
} from "@/lib/invoices";
import { invoicePaymentMethodLabel } from "@/lib/payments";
import {
  paymentBillingAddress,
  paymentListStatus,
  paymentPaidThrough,
  paymentTransactionNumber,
  shopCollectedPayments,
} from "@/lib/payments-page";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function PaymentDetail({ paymentId }: { paymentId: string }) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const invoices = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );

  const payment = useMemo(() => {
    return shopCollectedPayments(workspace.payments, invoices.invoices).find(
      (row) => row.id === paymentId,
    );
  }, [workspace.payments, invoices.invoices, paymentId]);

  const invoice = payment
    ? invoices.invoices.find((item) => item.id === payment.invoiceId)
    : undefined;
  const customer = invoice
    ? customers.customers.find((item) => item.id === invoice.customerId)
    : undefined;

  if (!payment) {
    return (
      <div className="profile-page settings-page is-ready">
        <p className="section-kicker">
          <Link href="/payments" className="text-link">
            Payments
          </Link>
        </p>
        <section className="panel settings-panel empty-state">
          <h2>Payment not found</h2>
          <p className="body-copy">
            This payment is not in the signed-in shop, or it is no longer on the
            invoice.
          </p>
        </section>
      </div>
    );
  }

  const status = paymentListStatus();
  const methodLabel = invoicePaymentMethodLabel(payment.method);

  return (
    <div className="profile-page settings-page is-ready payment-detail-page">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/payments" className="text-link">
              Payments
            </Link>
          </p>
          <h1 className="page-title">{formatMoney(payment.amountCents)}</h1>
          <p className="page-summary">
            {customer ? displayName(customer) : "Unknown customer"} · {methodLabel}
          </p>
        </div>
        <span className="status-badge status-invoice-paid">{status}</span>
      </section>

      <div className="payment-detail-grid">
        <section className="panel settings-panel">
          <h2>Payment details</h2>
          <dl className="payment-detail-kv">
            <dt>Transaction date</dt>
            <dd>{formatInvoiceDate(payment.receivedOn)}</dd>
            <dt>Method</dt>
            <dd>
              {methodLabel}
              {payment.source === "quickbooks" ? " · QuickBooks" : ""}
            </dd>
            <dt>Applied to</dt>
            <dd>
              {invoice ? (
                <Link href={`/invoices/${invoice.id}`} className="text-link">
                  Invoice {formatInvoiceNumber(invoice.number)}
                </Link>
              ) : (
                "—"
              )}
            </dd>
            <dt>Card details</dt>
            <dd>—</dd>
            <dt>Billing address</dt>
            <dd>{paymentBillingAddress(customer)}</dd>
            <dt>Paid through</dt>
            <dd>{paymentPaidThrough(payment)}</dd>
            <dt>Transaction number</dt>
            <dd>{paymentTransactionNumber(payment)}</dd>
            <dt>Reference</dt>
            <dd>{payment.reference || "—"}</dd>
            <dt>Additional details</dt>
            <dd>—</dd>
          </dl>
        </section>
        <aside className="panel settings-panel">
          <h2>Timeline</h2>
          <ol className="payment-timeline">
            <li>
              <strong>Collected</strong>
              <div className="payment-timeline-when">
                {formatInvoiceDate(payment.receivedOn)}
              </div>
            </li>
          </ol>
        </aside>
      </div>
    </div>
  );
}
