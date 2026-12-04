"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  arSummary,
  effectiveStatus,
  filterInvoices,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceTotalCents,
  statusLabel,
  subscribeInvoices,
  type InvoiceSortKey,
  type InvoiceStatusFilter,
} from "@/lib/invoices";
import {
  getServerQuickBooksMeta,
  readClientQuickBooksMeta,
  subscribeQuickBooksMeta,
} from "@/lib/quickbooks/client-meta";

const SORT_OPTIONS: { value: InvoiceSortKey; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "due_soon", label: "Due soon" },
  { value: "highest", label: "Highest total" },
  { value: "lowest", label: "Lowest total" },
  { value: "number", label: "Invoice #" },
];

const FILTER_OPTIONS: { value: InvoiceStatusFilter; label: string }[] = [
  { value: "unpaid", label: "Unpaid" },
  { value: "overdue", label: "Overdue" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
];

export function InvoicesList() {
  const invoiceState = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const customerState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const qbMeta = useSyncExternalStore(
    subscribeQuickBooksMeta,
    readClientQuickBooksMeta,
    getServerQuickBooksMeta,
  );
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<InvoiceSortKey>("newest");
  const [filters, setFilters] = useState<InvoiceStatusFilter[]>([]);

  const summary = useMemo(
    () => arSummary(invoiceState.invoices),
    [invoiceState.invoices],
  );
  const qbInvoiceCount = useMemo(
    () =>
      invoiceState.invoices.filter((invoice) => invoice.id.startsWith("qb-inv-"))
        .length,
    [invoiceState.invoices],
  );

  const visible = useMemo(
    () =>
      filterInvoices(
        invoiceState.invoices,
        query,
        filters,
        sort,
        customerState.customers,
      ),
    [invoiceState.invoices, query, filters, sort, customerState.customers],
  );

  const customerById = useMemo(
    () => new Map(customerState.customers.map((customer) => [customer.id, customer])),
    [customerState.customers],
  );

  function toggleFilter(value: InvoiceStatusFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Accounts receivable</p>
          <h1 className="page-title">Invoices</h1>
          <p className="page-lede">
            Create, send, and track invoices for commercial accounts and
            residential stops — tax, totals, and AR status in one place.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/invoices/new" className="btn btn-primary">
            New invoice
          </Link>
        </div>
      </section>

      {qbMeta.connected ? (
        <div className="qb-invoice-banner panel settings-panel" role="status">
          <div>
            <p className="link-title">
              QuickBooks {qbMeta.mode === "demo" ? "demo" : "live"} ·{" "}
              {qbMeta.companyName || "connected"}
            </p>
            <p className="link-sub">
              {qbInvoiceCount} synced invoice
              {qbInvoiceCount === 1 ? "" : "s"} in this list
              {qbMeta.lastSyncAt
                ? ` · last sync ${new Intl.DateTimeFormat("en-US", {
                    timeZone: "America/Los_Angeles",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  }).format(new Date(qbMeta.lastSyncAt))} PT`
                : " · sync from Integrations when ready"}
            </p>
          </div>
          <Link href="/integrations/quickbooks" className="btn btn-ghost btn-tiny">
            Manage sync
          </Link>
        </div>
      ) : null}

      <section className="summary-grid summary-grid-dense" aria-label="AR summary">
        <div className="panel settings-panel">
          <p className="field-label">Unpaid</p>
          <p className="summary-value">{formatMoney(summary.unpaidCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Overdue</p>
          <p className="summary-value">{formatMoney(summary.overdueCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Paid (seed)</p>
          <p className="summary-value">{formatMoney(summary.paidCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Drafts</p>
          <p className="summary-value">{summary.draftCount}</p>
        </div>
      </section>

      <div className="customers-toolbar panel settings-panel">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Invoice #, customer, site, line item…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Sort</span>
          <select
            className="field-control"
            value={sort}
            onChange={(event) => setSort(event.target.value as InvoiceSortKey)}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span className="field-label">Status</span>
          <div className="chip-row">
            {FILTER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip${filters.includes(option.value) ? " is-selected" : ""}`}
                onClick={() => toggleFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
            {filters.length > 0 ? (
              <button
                type="button"
                className="text-link"
                onClick={() => setFilters([])}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <section className="panel settings-panel empty-state">
          <h2>No invoices yet</h2>
          <p className="body-copy">
            {invoiceState.invoices.length === 0 || filters.length || query
              ? "Nothing matches these filters. Clear search or create a new invoice."
              : "Create your first invoice against a customer and site."}
          </p>
          <div className="hero-actions">
            <Link href="/invoices/new" className="btn btn-primary">
              New invoice
            </Link>
          </div>
        </section>
      ) : (
        <section className="panel settings-panel" aria-label="Invoices">
          <p className="list-count">
            {visible.length} invoice{visible.length === 1 ? "" : "s"}
          </p>
          <ul className="customer-rows invoice-rows">
            {visible.map((invoice) => {
              const status = effectiveStatus(invoice);
              const customer = customerById.get(invoice.customerId);
              const site = customer?.sites.find((item) => item.id === invoice.siteId);
              return (
                <li key={invoice.id}>
                  <Link href={`/invoices/${invoice.id}`} className="customer-row invoice-row">
                    <div>
                      <div className="customer-row-top">
                        <span className="customer-name">
                          {formatInvoiceNumber(invoice.number)}
                        </span>
                        <span className={`status-badge status-invoice-${status}`}>
                          {statusLabel(status)}
                        </span>
                      </div>
                      <p className="customer-meta">
                        {customer ? displayName(customer) : "Unknown customer"}
                        {site ? ` · ${siteLabel(site)}` : ""}
                      </p>
                      {invoice.lineItems[0]?.description ? (
                        <p className="customer-meta customer-tags-preview">
                          {invoice.lineItems[0].description}
                          {invoice.lineItems.length > 1
                            ? ` · +${invoice.lineItems.length - 1} more`
                            : ""}
                        </p>
                      ) : null}
                    </div>
                    <div className="customer-dates invoice-row-amounts">
                      <span className="invoice-total">
                        {formatMoney(invoiceTotalCents(invoice))}
                      </span>
                      <span>
                        Issued <strong>{formatInvoiceDate(invoice.issueDate)}</strong>
                      </span>
                      <span>
                        Due <strong>{formatInvoiceDate(invoice.dueDate)}</strong>
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
