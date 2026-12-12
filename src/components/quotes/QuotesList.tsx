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
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Pipeline</p>
          <h1 className="page-title">Quotes</h1>
          <p className="page-lede">
            Pipeline denser than ProBase — services, tax, deposit, live email
            send stubs, accept/decline, convert-to-job.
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

      <section
        className="summary-grid summary-grid-dense"
        aria-label="Quote pipeline"
      >
        <div className="panel settings-panel">
          <p className="field-label">Open value</p>
          <p className="summary-value">{formatMoney(summary.openCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Drafts</p>
          <p className="summary-value">{summary.draftCount}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Sent</p>
          <p className="summary-value">{summary.sentCount}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Accepted $</p>
          <p className="summary-value">
            {formatMoney(summary.acceptedCents)}
          </p>
        </div>
      </section>

      <div className="customers-toolbar panel settings-panel">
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

      <section className="panel settings-panel">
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
          <ul className="quote-card-list">
            {visible.map((quote) => {
              const customer = customerById.get(quote.customerId);
              const site = customer?.sites.find(
                (item) => item.id === quote.siteId,
              );
              const status = effectiveStatus(quote);
              return (
                <li key={quote.id}>
                  <Link
                    href={`/quotes/${quote.id}`}
                    className="quote-card"
                  >
                    <div className="quote-card-main">
                      <div className="quote-card-top">
                        <strong>
                          {quote.title || formatQuoteNumber(quote.number)}
                        </strong>
                        <span
                          className={`status-badge status-quote-${status}`}
                        >
                          {statusLabel(status)}
                        </span>
                      </div>
                      <p className="quote-card-meta">
                        {formatQuoteNumber(quote.number)}
                        {customer ? ` · ${displayName(customer)}` : ""}
                        {site ? ` · ${siteTitle(site)}` : ""}
                      </p>
                      <p className="quote-card-meta">
                        {quote.services.length} line
                        {quote.services.length === 1 ? "" : "s"}
                        {quote.depositCents > 0
                          ? ` · Dep ${formatMoney(quote.depositCents)}`
                          : ""}
                        {quote.validUntil
                          ? ` · Valid ${formatQuoteDate(quote.validUntil)}`
                          : ""}
                        {quote.sentVia
                          ? ` · ${quote.sentVia.toUpperCase()}`
                          : ""}
                        {quote.convertedJobId ? " · Job linked" : ""}
                      </p>
                    </div>
                    <div className="quote-card-amount">
                      <span>{formatMoney(quoteTotalCents(quote))}</span>
                      <span className="quote-card-chevron" aria-hidden>
                        ›
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
