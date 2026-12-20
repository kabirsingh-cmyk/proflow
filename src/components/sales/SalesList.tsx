"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ASSESSMENT_STATUS_LABELS,
  assessmentListMeta,
  openAssessments,
  type Assessment,
} from "@/lib/assessments";
import {
  displayName,
  siteTitle,
  type Customer,
} from "@/lib/customers";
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
  type Quote,
  type QuoteSortKey,
  type QuoteStatusFilter,
} from "@/lib/quotes";
import type { SalesType } from "@/lib/sales-page";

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

type AssessmentFilter = "open" | "waiting" | "scheduled" | "all";

const ASSESSMENT_FILTERS: { value: AssessmentFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "waiting", label: "Waiting" },
  { value: "scheduled", label: "Visit scheduled" },
  { value: "all", label: "All" },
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
};

function assessmentMatches(
  assessment: Assessment,
  filter: AssessmentFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "open") {
    return openAssessments([assessment]).length === 1;
  }
  if (filter === "waiting") return assessment.status === "waiting_on_customer";
  return assessment.status === "visit_scheduled";
}

function assessmentHaystack(
  assessment: Assessment,
  customer: Customer | undefined,
): string {
  const site = customer?.sites.find((item) => item.id === assessment.siteId);
  return [
    customer ? displayName(customer) : "",
    site ? siteTitle(site) : "",
    assessment.photoQuestion,
    assessment.notes,
    ASSESSMENT_STATUS_LABELS[assessment.status],
    assessmentListMeta(assessment),
  ]
    .join(" ")
    .toLowerCase();
}

export function SalesList({
  type,
  quotes,
  assessments,
  customers,
}: {
  type: SalesType;
  quotes: Quote[];
  assessments: Assessment[];
  customers: Customer[];
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<QuoteSortKey>("newest");
  const [quoteFilters, setQuoteFilters] = useState<QuoteStatusFilter[]>([
    "open",
  ]);
  const [assessmentFilter, setAssessmentFilter] =
    useState<AssessmentFilter>("open");

  const customerById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const quoteById = useMemo(
    () => new Map(quotes.map((quote) => [quote.id, quote])),
    [quotes],
  );

  const showQuotes = type !== "assessments";
  const showAssessments = type !== "quotes";

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const next: SalesRow[] = [];

    if (showQuotes) {
      const visibleQuotes = filterQuotes(
        quotes,
        query,
        quoteFilters,
        "newest",
        customers,
      );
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
        });
      }
    }

    if (showAssessments) {
      for (const assessment of assessments) {
        if (!assessmentMatches(assessment, assessmentFilter)) continue;
        const customer = customerById.get(assessment.customerId);
        if (q && !assessmentHaystack(assessment, customer).includes(q)) {
          continue;
        }
        const site = customer?.sites.find(
          (item) => item.id === assessment.siteId,
        );
        const linked = assessment.quoteId
          ? quoteById.get(assessment.quoteId)
          : undefined;
        next.push({
          kind: "assessment",
          id: assessment.id,
          href: `/assessments/${assessment.id}`,
          label: "Assessment",
          title:
            assessment.photoQuestion.trim() ||
            assessmentListMeta(assessment) ||
            "Assessment",
          customer: customer ? displayName(customer) : "—",
          site: site ? siteTitle(site) : "—",
          status: ASSESSMENT_STATUS_LABELS[assessment.status],
          statusClass: `status-badge status-${assessment.status}`,
          detail: assessmentListMeta(assessment),
          when: assessment.visitDate
            ? formatQuoteDate(assessment.visitDate)
            : "—",
          amountCents: linked ? quoteTotalCents(linked) : null,
          createdAt: assessment.createdAt,
          number: null,
        });
      }
    }

    next.sort((a, b) => {
      switch (sort) {
        case "oldest":
          return (
            a.createdAt.localeCompare(b.createdAt) ||
            (a.number ?? 0) - (b.number ?? 0)
          );
        case "highest":
          return (b.amountCents ?? -1) - (a.amountCents ?? -1);
        case "lowest":
          return (a.amountCents ?? Number.MAX_SAFE_INTEGER) -
            (b.amountCents ?? Number.MAX_SAFE_INTEGER);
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

    return next;
  }, [
    assessmentFilter,
    assessments,
    customerById,
    customers,
    query,
    quoteById,
    quoteFilters,
    quotes,
    showAssessments,
    showQuotes,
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
        {showQuotes ? (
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
        ) : null}
        {showAssessments ? (
          <div className="chip-row" role="group" aria-label="Assessment status">
            {ASSESSMENT_FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip${assessmentFilter === option.value ? " is-selected" : ""}`}
                onClick={() => setAssessmentFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <section aria-label="Sales list">
        {rows.length === 0 ? (
          <div className="empty-inline">
            <p className="body-copy">
              Nothing in this list matches. Start a quote or an assessment when
              you are ready.
            </p>
          </div>
        ) : (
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
                  <tr key={`${row.kind}-${row.id}`}>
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
                      {row.amountCents == null
                        ? "—"
                        : formatMoney(row.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export function salesListSummary({
  type,
  quotes,
  assessments,
}: {
  type: SalesType;
  quotes: Quote[];
  assessments: Assessment[];
}): string {
  const quoteSummary = quotePipelineSummary(quotes);
  const openAssessmentCount = openAssessments(assessments).length;
  if (type === "quotes") {
    return `Open ${formatMoney(quoteSummary.openCents)} · ${quoteSummary.draftCount} draft${quoteSummary.draftCount === 1 ? "" : "s"} · ${quoteSummary.sentCount} sent · accepted ${formatMoney(quoteSummary.acceptedCents)}`;
  }
  if (type === "assessments") {
    return `${openAssessmentCount} open assessment${openAssessmentCount === 1 ? "" : "s"}`;
  }
  return `${openAssessmentCount} open assessment${openAssessmentCount === 1 ? "" : "s"} · Open quotes ${formatMoney(quoteSummary.openCents)} · ${quoteSummary.draftCount} draft${quoteSummary.draftCount === 1 ? "" : "s"} · ${quoteSummary.sentCount} sent · accepted ${formatMoney(quoteSummary.acceptedCents)}`;
}
