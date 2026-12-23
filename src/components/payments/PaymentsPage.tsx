"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ClickableRow } from "@/components/ClickableRow";
import {
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import { billedCustomerIds } from "@/lib/customer-profile";
import {
  formatInvoiceDate,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  defaultPaymentListFilters,
  filterPaymentRows,
  PAYMENT_DATE_FILTERS,
  PAYMENT_METHOD_FILTERS,
  PAYMENT_STATUS_FILTERS,
  paymentListMetrics,
  paymentListRows,
  type PaymentDateFilter,
  type PaymentListFilters,
  type PaymentMethodFilter,
  type PaymentSortKey,
  type PaymentStatusFilter,
} from "@/lib/payments-page";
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
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState<PaymentListFilters>(() => {
    const next = defaultPaymentListFilters();
    const method = searchParams.get("method");
    const date = searchParams.get("date");
    return {
      ...next,
      customerId: searchParams.get("customer") ?? "",
      customerIds: [],
      method:
        method && PAYMENT_METHOD_FILTERS.some((item) => item.value === method)
          ? (method as PaymentMethodFilter)
          : "all",
      date:
        date && PAYMENT_DATE_FILTERS.some((item) => item.value === date)
          ? (date as PaymentDateFilter)
          : "all",
    };
  });

  const rows = useMemo(
    () =>
      paymentListRows(
        workspace.payments,
        invoices.invoices,
        customers.customers,
      ),
    [workspace.payments, invoices.invoices, customers.customers],
  );
  const visible = useMemo(() => {
    const customer = customers.customers.find(
      (item) => item.id === filters.customerId,
    );
    const customerIds = customer
      ? [...billedCustomerIds(customer, customers.customers)]
      : filters.customerId
        ? [filters.customerId]
        : [];
    return filterPaymentRows(rows, { ...filters, customerIds });
  }, [rows, filters, customers.customers]);
  const metrics = useMemo(
    () => paymentListMetrics(invoices.invoices, workspace.payments),
    [invoices.invoices, workspace.payments],
  );
  const collectedCents = visible.reduce((sum, row) => sum + row.amountCents, 0);

  function patch(next: Partial<PaymentListFilters>) {
    setFilters((current) => ({ ...current, ...next }));
  }

  function toggleSort(key: PaymentSortKey) {
    setFilters((current) => {
      if (current.sortKey === key) {
        return {
          ...current,
          sortDir: current.sortDir === "asc" ? "desc" : "asc",
        };
      }
      return {
        ...current,
        sortKey: key,
        sortDir:
          key === "customer" || key === "method" || key === "status"
            ? "asc"
            : "desc",
      };
    });
  }

  function header(key: PaymentSortKey, label: string, numeric = false) {
    const arrow =
      filters.sortKey === key ? (filters.sortDir === "asc" ? "↑" : "↓") : "";
    return (
      <th className={numeric ? "num" : undefined}>
        <button
          type="button"
          className="payments-sort"
          onClick={() => toggleSort(key)}
        >
          {label}
          {arrow ? <span className="payments-sort-arrow">{arrow}</span> : null}
        </button>
      </th>
    );
  }

  return (
    <div className="profile-page settings-page ledger-list payments-page is-ready">
      <section className="hero-band">
        <div>
          <h1 className="page-title">Payments</h1>
          <p className="page-summary">
            Collected payments ·{" "}
            <strong>{formatMoney(collectedCents)}</strong> · {visible.length}{" "}
            payment{visible.length === 1 ? "" : "s"}
            {filters.customerId ? " · Filtered to this customer." : ""}
          </p>
        </div>
      </section>

      <div className="payments-metrics">
        <div className="payments-metric">
          <div className="payments-metric-label">Invoice payment time</div>
          <div className="payments-metric-value">
            {metrics.paidCount
              ? `${metrics.paymentTimeDays.toFixed(1)} days`
              : "—"}
          </div>
          <div className="payments-metric-hint">
            Average time from invoice date to paid for {metrics.paidCount} paid
            invoice{metrics.paidCount === 1 ? "" : "s"}.
          </div>
        </div>
        <div className="payments-metric">
          <div className="payments-metric-label">Invoices paid on time</div>
          <div className="payments-metric-value">
            {metrics.recentPaidCount ? `${metrics.onTimePct}%` : "—"}
          </div>
          <div className="payments-metric-hint">
            Paid invoices paid on or before the due date, last 60 days.
          </div>
        </div>
      </div>

      <div className="ledger-filters">
        <label className="field">
          <span className="field-label">Status</span>
          <select
            className="field-control"
            value={filters.status}
            onChange={(event) =>
              patch({ status: event.target.value as PaymentStatusFilter })
            }
          >
            {PAYMENT_STATUS_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Method</span>
          <select
            className="field-control"
            value={filters.method}
            onChange={(event) =>
              patch({ method: event.target.value as PaymentMethodFilter })
            }
          >
            {PAYMENT_METHOD_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Date</span>
          <select
            className="field-control"
            value={filters.date}
            onChange={(event) =>
              patch({ date: event.target.value as PaymentDateFilter })
            }
          >
            {PAYMENT_DATE_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {filters.date === "custom" ? (
          <>
            <label className="field">
              <span className="field-label">From</span>
              <input
                className="field-control"
                type="date"
                value={filters.customStart}
                onChange={(event) => patch({ customStart: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">To</span>
              <input
                className="field-control"
                type="date"
                value={filters.customEnd}
                onChange={(event) => patch({ customEnd: event.target.value })}
              />
            </label>
          </>
        ) : null}
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={filters.query}
            placeholder="Customer, invoice, method, amount…"
            onChange={(event) => patch({ query: event.target.value })}
          />
        </label>
      </div>

      {visible.length === 0 &&
      (filters.status !== "all" ||
        filters.method !== "all" ||
        filters.date !== "all" ||
        filters.query.trim()) ? (
        <section className="panel settings-panel empty-state">
          <h2>No payments match these filters</h2>
          <p className="body-copy">Clear search or widen the date range.</p>
        </section>
      ) : rows.length === 0 ? (
        <section className="panel settings-panel empty-state">
          <h2>No payments yet</h2>
          <p className="body-copy">
            Record a payment on an invoice, or wait for a customer card payment
            or QuickBooks sync.
          </p>
        </section>
      ) : (
        <section aria-label="Payments">
          <p className="list-count">
            {visible.length} payment{visible.length === 1 ? "" : "s"}
          </p>
          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  {header("customer", "Customer")}
                  {header("receivedOn", "Payment date")}
                  {header("status", "Status")}
                  {header("method", "Method")}
                  {header("amount", "Amount", true)}
                  {header("invoice", "Invoice")}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <ClickableRow
                    as="tr"
                    key={row.id}
                    href={`/payments/${row.id}`}
                    className="payment-list-row"
                  >
                    <td>
                      <Link
                        href={`/payments/${row.id}`}
                        className="ledger-row-link"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {row.customerLabel}
                      </Link>
                    </td>
                    <td>{formatInvoiceDate(row.receivedOn)}</td>
                    <td>
                      <span className="status-badge status-invoice-paid">
                        {row.status}
                      </span>
                    </td>
                    <td>
                      {row.methodLabel}
                      {row.source === "quickbooks" ? " · QuickBooks" : ""}
                    </td>
                    <td className="num">{formatMoney(row.amountCents)}</td>
                    <td>
                      <Link
                        href={`/invoices/${row.invoiceId}`}
                        className="ledger-row-link"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {row.invoiceLabel}
                      </Link>
                    </td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
