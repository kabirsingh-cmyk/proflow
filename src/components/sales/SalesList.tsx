"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ClickableRow } from "@/components/ClickableRow";
import {
  displayName,
  siteTitle,
  type Customer,
} from "@/lib/customers";
import { QUIET_QUOTE_DAYS, quoteIsQuiet } from "@/lib/dashboard-today";
import {
  effectiveStatus,
  filterQuotes,
  formatMoney,
  formatQuoteDate,
  formatQuoteLabel,
  formatQuoteNumber,
  quotePipelineSummary,
  quoteTotalCents,
  statusLabel,
  todayIsoDate,
  type Quote,
  type QuoteSortKey,
  type QuoteStatusFilter,
} from "@/lib/quotes";
import { type SalesType } from "@/lib/sales-page";

const SORT_OPTIONS: { value: QuoteSortKey; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "highest", label: "Highest total" },
  { value: "lowest", label: "Lowest total" },
  { value: "number", label: "Number" },
];

const QUOTE_FILTERS: { value: QuoteStatusFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Accepted" },
  { value: "declined", label: "Declined" },
  { value: "expired", label: "Expired" },
  { value: "void", label: "Void" },
];

type SalesRow = {
  kind: "quote" | "assessment";
  id: string;
  href: string;
  label: string;
  title: string;
  customer: string;
  site: string;
  status: string;
  statusClass: string;
  detail: string;
  when: string;
  amountCents: number | null;
  createdAt: string;
  number: number | null;
  visitDate: string | null;
  visitStartTime: string | null;
};

function sortRows(rows: SalesRow[], sort: QuoteSortKey): SalesRow[] {
  return rows.slice().sort((a, b) => {
    switch (sort) {
      case "oldest":
        return (
          a.createdAt.localeCompare(b.createdAt) ||
          (a.number ?? 0) - (b.number ?? 0)
        );
      case "highest":
        return (b.amountCents ?? -1) - (a.amountCents ?? -1);
      case "lowest":
        return (
          (a.amountCents ?? Number.MAX_SAFE_INTEGER) -
          (b.amountCents ?? Number.MAX_SAFE_INTEGER)
        );
      case "number":
        return (b.number ?? -1) - (a.number ?? -1);
      case "newest":
      default:
        return (
          b.createdAt.localeCompare(a.createdAt) ||
          (b.number ?? 0) - (a.number ?? 0)
        );
    }
  });
}

function SalesTable({ rows }: { rows: SalesRow[] }) {
  return (
    <div className="ledger-table-wrap">
      <table className="ledger-table">
        <thead>
          <tr>
            <th>Type</th>
            <th>Record</th>
            <th>Title</th>
            <th>Customer</th>
            <th>Site</th>
            <th>Status</th>
            <th>Details</th>
            <th>Date</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <ClickableRow
              as="tr"
              key={`${row.kind}-${row.id}`}
              href={row.href}
            >
              <td>{row.kind === "quote" ? "Quote" : "Assessment"}</td>
              <td>
                <Link href={row.href} className="ledger-row-link">
                  {row.label}
                </Link>
              </td>
              <td>{row.title}</td>
              <td>{row.customer}</td>
              <td>{row.site}</td>
              <td>
                <span className={row.statusClass}>{row.status}</span>
              </td>
              <td>{row.detail || "—"}</td>
              <td>{row.when}</td>
              <td className="num">
                {row.amountCents == null ? "—" : formatMoney(row.amountCents)}
              </td>
            </ClickableRow>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SalesList({
  quotes,
  customers,
}: {
  type?: SalesType;
  quotes: Quote[];
  customers: Customer[];
}) {
  const searchParams = useSearchParams();
  const customerFilter = searchParams.get("customer") ?? "";
  const siteFilter = searchParams.get("site") ?? "";
  const statusFromQuery = searchParams.get("status");
  const quietOnly = searchParams.get("quiet") === "1";
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<QuoteSortKey>("newest");
  const [quoteFilters, setQuoteFilters] = useState<QuoteStatusFilter[]>(() => {
    if (statusFromQuery && QUOTE_FILTERS.some((option) => option.value === statusFromQuery)) {
      return [statusFromQuery as QuoteStatusFilter];
    }
    return customerFilter ? [] : ["open"];
  });
  const customerById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const quoteById = useMemo(
    () => new Map(quotes.map((quote) => [quote.id, quote])),
    [quotes],
  );

  const rows = useMemo(() => {
    const next: SalesRow[] = [];
    let visibleQuotes = filterQuotes(
      quotes,
      query,
      quoteFilters,
      "newest",
      customers,
    );
    if (customerFilter) {
      visibleQuotes = visibleQuotes.filter(
        (quote) => quote.customerId === customerFilter,
      );
    }
    if (siteFilter) {
      visibleQuotes = visibleQuotes.filter((quote) => quote.siteId === siteFilter);
    }
    if (quietOnly) {
      const today = todayIsoDate();
      visibleQuotes = visibleQuotes.filter((quote) => quoteIsQuiet(quote, today));
    }
    for (const quote of visibleQuotes) {
      const customer = customerById.get(quote.customerId);
      const site = customer?.sites.find((item) => item.id === quote.siteId);
      const status = effectiveStatus(quote);
      const parentNumber = quote.parentQuoteId
        ? (quoteById.get(quote.parentQuoteId)?.number ?? null)
        : null;
      const extras = [
        `${quote.services.length} line${quote.services.length === 1 ? "" : "s"}`,
        quote.depositCents > 0
          ? `Dep ${formatMoney(quote.depositCents)}`
          : null,
        quote.sentVia ? quote.sentVia.toUpperCase() : null,
        quote.convertedJobId ? "Job linked" : null,
      ]
        .filter(Boolean)
        .join(" · ");
      next.push({
        kind: "quote",
        id: quote.id,
        href: `/quotes/${quote.id}`,
        label: formatQuoteLabel(quote, parentNumber),
        title: quote.title || formatQuoteNumber(quote.number),
        customer: customer ? displayName(customer) : "—",
        site: site ? siteTitle(site) : "—",
        status: statusLabel(status),
        statusClass: `status-badge status-quote-${status}`,
        detail: extras,
        when: quote.validUntil ? formatQuoteDate(quote.validUntil) : "—",
        amountCents: quoteTotalCents(quote),
        createdAt: quote.createdAt,
        number: quote.number,
        visitDate: null,
        visitStartTime: null,
      });
    }

    return sortRows(next, sort);
  }, [
    customerById,
    customerFilter,
    customers,
    query,
    quietOnly,
    quoteById,
    quoteFilters,
    quotes,
    siteFilter,
    sort,
  ]);

  function toggleQuoteFilter(value: QuoteStatusFilter) {
    setQuoteFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  return (
    <>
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
            onChange={(event) => setSort(event.target.value as QuoteSortKey)}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="chip-row" role="group" aria-label="Quote status">
          {QUOTE_FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`chip${quoteFilters.includes(option.value) ? " is-selected" : ""}`}
              onClick={() => toggleQuoteFilter(option.value)}
            >
              {option.label}
            </button>
          ))}
          {quoteFilters.length > 0 ? (
            <button
              type="button"
              className="text-link"
              onClick={() => setQuoteFilters([])}
            >
              Clear
            </button>
          ) : null}
        </div>
        {customerFilter ? (
          <p className="body-copy">Filtered to this customer.</p>
        ) : null}
        {quietOnly ? (
          <p className="body-copy">
            Sent {QUIET_QUOTE_DAYS} or more days ago, no reply yet.{" "}
            <Link href="/sales?type=quotes&layout=list&status=sent" className="text-link">
              Show all sent quotes
            </Link>
          </p>
        ) : null}
      </div>

      <section aria-label="Quotes list">
        {rows.length === 0 ? (
          <div className="empty-inline">
            <p className="body-copy">
              Nothing in this list matches. Start a quote when you are ready.
            </p>
          </div>
        ) : (
          <SalesTable rows={rows} />
        )}
      </section>
    </>
  );
}

export function salesListSummary({
  quotes,
}: {
  type?: SalesType;
  quotes: Quote[];
}): string {
  const quoteSummary = quotePipelineSummary(quotes);
  return `Open ${formatMoney(quoteSummary.openCents)} · ${quoteSummary.draftCount} draft${quoteSummary.draftCount === 1 ? "" : "s"} · ${quoteSummary.sentCount} sent · accepted ${formatMoney(quoteSummary.acceptedCents)}`;
}
