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
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function PaymentsPage() {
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
  const invoiceById = useMemo(
    () => new Map(invoices.invoices.map((invoice) => [invoice.id, invoice])),
    [invoices.invoices],
  );
  const customerById = useMemo(
    () => new Map(customers.customers.map((customer) => [customer.id, customer])),
    [customers.customers],
  );
  const rows = useMemo(
    () =>
      [...workspace.payments].sort((a, b) =>
        b.receivedOn.localeCompare(a.receivedOn),
      ),
    [workspace.payments],
  );
  const total = rows.reduce((sum, payment) => sum + payment.amountCents, 0);

  return (
    <div className="profile-page settings-page ledger-list">
      <section className="hero-band">
        <div>
          <h1 className="page-title">Payments</h1>
          <p className="page-summary">
            <strong>{formatMoney(total)}</strong> · {rows.length} payment
            {rows.length === 1 ? "" : "s"}
          </p>
        </div>
      </section>
      {rows.length === 0 ? (
        <p className="empty-column">No payments recorded yet.</p>
      ) : (
        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Received</th>
                <th>Customer</th>
                <th>Invoice</th>
                <th>Method</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((payment) => {
                const invoice = invoiceById.get(payment.invoiceId);
                const customer = invoice?.customerId
                  ? customerById.get(invoice.customerId)
                  : undefined;
                return (
                  <tr key={payment.id}>
                    <td>{payment.receivedOn}</td>
                    <td>{customer ? displayName(customer) : "—"}</td>
                    <td>
                      {invoice ? (
                        <Link href={`/invoices/${invoice.id}`} className="ledger-row-link">
                          {formatInvoiceNumber(invoice.number)}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{payment.method}</td>
                    <td className="num">{formatMoney(payment.amountCents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
