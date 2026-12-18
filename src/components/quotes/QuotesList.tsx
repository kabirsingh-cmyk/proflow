"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteTitle,
  subscribeCustomers,
} from "@/lib/customers";
import {
  effectiveStatus,
  filterQuotes,
  formatMoney,
  formatQuoteDate,
  formatQuoteLabel,
  formatQuoteNumber,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  quotePipelineSummary,
  quoteTotalCents,
  statusLabel,
  subscribeQuotes,
  type QuoteSortKey,
  type QuoteStatusFilter,
} from "@/lib/quotes";

const SORT_OPTIONS: { value: QuoteSortKey; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "highest", label: "Highest total" },
  { value: "lowest", label: "Lowest total" },
  { value: "number", label: "Quote #" },
];

const FILTER_OPTIONS: { value: QuoteStatusFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Accepted" },
  { value: "declined", label: "Declined" },
  { value: "expired", label: "Expired" },
  { value: "void", label: "Void" },
];

export function QuotesList() {
  const quoteState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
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
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<QuoteSortKey>("newest");
  const [filters, setFilters] = useState<QuoteStatusFilter[]>(["open"]);

  const summary = useMemo(
    () => quotePipelineSummary(quoteState.quotes),
    [quoteState.quotes],
  );

  const visible = useMemo(
    () =>
      filterQuotes(
        quoteState.quotes,
        query,
        filters,
        sort,
        customerState.customers,
      ),
    [quoteState.quotes, query, filters, sort, customerState.customers],
  );

  const customerById = useMemo(
    () =>
      new Map(
        customerState.customers.map((customer) => [customer.id, customer]),
      ),
    [customerState.customers],
  );

  function toggleFilter(value: QuoteStatusFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  return (
    <div className={`profile-page settings-page ledger-list${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Quotes</h1>
          <p className="page-summary">
            Open <strong>{formatMoney(summary.openCents)}</strong> ·{" "}
            <strong>{summary.draftCount}</strong> draft
            {summary.draftCount === 1 ? "" : "s"} ·{" "}
            <strong>{summary.sentCount}</strong> sent · accepted{" "}
            <strong>{formatMoney(summary.acceptedCents)}</strong>
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/sales?board=quotes" className="btn btn-ghost">
            Board view
          </Link>
          <Link href="/quotes/new" className="btn btn-primary">
            New quote
          </Link>
        </div>
      </section>

      <div className="ledger-filters">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Quote #, customer, site, service…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Sort</span>
          <select
            className="field-control"
            value={sort}
            onChange={(event) =>
              setSort(event.target.value as QuoteSortKey)
            }
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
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

      <section aria-label="Quotes">
        {visible.length === 0 ? (
          <div className="empty-inline">
            <p className="body-copy">
              No quotes match. Send a quote from Schedule quick create when
              you&apos;re ready to price work.
            </p>
            <Link href="/quotes/new" className="btn btn-primary">
              New quote
            </Link>
          </div>
        ) : (
          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Quote</th>
                  <th>Title</th>
                  <th>Customer</th>
                  <th>Site</th>
                  <th>Status</th>
                  <th>Lines</th>
                  <th>Valid</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((quote) => {
                  const customer = customerById.get(quote.customerId);
                  const site = customer?.sites.find(
                    (item) => item.id === quote.siteId,
                  );
                  const status = effectiveStatus(quote);
                  const extras = [
                    quote.depositCents > 0
                      ? `Dep ${formatMoney(quote.depositCents)}`
                      : null,
                    quote.sentVia ? quote.sentVia.toUpperCase() : null,
                    quote.convertedJobId ? "Job linked" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <tr key={quote.id} className="quote-card">
                      <td>
                        <Link
                          href={`/quotes/${quote.id}`}
                          className="ledger-row-link"
                        >
                          {formatQuoteLabel(
                            quote,
                            quote.parentQuoteId
                              ? (quoteState.quotes.find(
                                  (item) => item.id === quote.parentQuoteId,
                                )?.number ?? null)
                              : null,
                          )}
                        </Link>
                      </td>
                      <td>{quote.title || formatQuoteNumber(quote.number)}</td>
                      <td>{customer ? displayName(customer) : "—"}</td>
                      <td>{site ? siteTitle(site) : "—"}</td>
                      <td>
                        <span className={`status-badge status-quote-${status}`}>
                          {statusLabel(status)}
                        </span>
                      </td>
                      <td>
                        {quote.services.length}
                        {extras ? ` · ${extras}` : ""}
                      </td>
                      <td>
                        {quote.validUntil
                          ? formatQuoteDate(quote.validUntil)
                          : "—"}
                      </td>
                      <td className="num">{formatMoney(quoteTotalCents(quote))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
