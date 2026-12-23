"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ClickableRow } from "@/components/ClickableRow";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteAddress,
  siteTitle,
  statusOf,
  subscribeCustomers,
} from "@/lib/customers";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  REQUEST_STATUSES,
  filterRequests,
  requestsWithAssessments,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  requestDisplayStatus,
  requestMetrics,
  requestOverviewCounts,
  requestStatusLabel,
  subscribeRequests,
  type DateFilter,
  type RequestStatus,
  type ServiceRequest,
} from "@/lib/requests";
import { formatDayShort, todayIsoDate } from "@/lib/schedule";

type SortKey = "client" | "request" | "requested" | "status";

export function RequestsPage() {
  const searchParams = useSearchParams();
  const customerFilter = searchParams.get("customer") ?? "";
  const siteFilter = searchParams.get("site") ?? "";
  const kindFilter = searchParams.get("kind") === "assessment" ? "assessment" : "all";
  const statusFromQuery = searchParams.get("status");
  const requestsState = useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const today = todayIsoDate();
  const [statusFilter, setStatusFilter] = useState<RequestStatus | "all">(() =>
    REQUEST_STATUSES.some((item) => item.id === statusFromQuery)
      ? (statusFromQuery as RequestStatus)
      : "all",
  );
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("requested");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const customersById = useMemo(
    () => new Map(customersState.customers.map((customer) => [customer.id, customer])),
    [customersState.customers],
  );
  const assessmentsById = useMemo(
    () =>
      new Map(
        assessmentsState.assessments.map((assessment) => [assessment.id, assessment]),
      ),
    [assessmentsState.assessments],
  );

  const requestRows = requestsWithAssessments(
    requestsState.requests,
    assessmentsState.assessments,
  );
  const overview = requestOverviewCounts(
    requestRows,
    assessmentsState.assessments,
    today,
  );
  const metrics = requestMetrics(requestsState.requests, today);
  const filtered =
    statusFilter !== "all" ||
    dateFilter !== "all" ||
    Boolean(customerFilter) ||
    Boolean(siteFilter) ||
    kindFilter !== "all";

  const rows = filterRequests(
    requestRows,
    assessmentsState.assessments,
    statusFilter,
    dateFilter,
    today,
    customFrom,
    customTo,
    {
      customerId: customerFilter || undefined,
      siteId: siteFilter || undefined,
      kind: kindFilter,
    },
  )
    .slice()
    .sort((a, b) => {
      const customerA = customersById.get(a.customerId);
      const customerB = customersById.get(b.customerId);
      let av = a.requestedOn;
      let bv = b.requestedOn;
      if (sortKey === "client") {
        av = customerA ? displayName(customerA) : "";
        bv = customerB ? displayName(customerB) : "";
      } else if (sortKey === "request") {
        av = a.title;
        bv = b.title;
      } else if (sortKey === "status") {
        av = requestStatusLabel(
          requestDisplayStatus(
            a,
            a.assessmentId ? assessmentsById.get(a.assessmentId) : null,
            today,
          ),
        );
        bv = requestStatusLabel(
          requestDisplayStatus(
            b,
            b.assessmentId ? assessmentsById.get(b.assessmentId) : null,
            today,
          ),
        );
      }
      const cmp = av.localeCompare(bv);
      return sortDir === "asc" ? cmp : -cmp;
    });

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "requested" ? "desc" : "asc");
    }
  }

  function statusOfRequest(request: ServiceRequest) {
    return requestDisplayStatus(
      request,
      request.assessmentId ? assessmentsById.get(request.assessmentId) : null,
      today,
    );
  }

  return (
    <div className={`profile-page settings-page ledger-list${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Requests</h1>
          <p className="page-summary">
            Inbox for requests created in Jobsflow or submitted by a client.
            {customerFilter ? " Filtered to this customer." : ""}
            {kindFilter === "assessment" ? " Assessments only." : ""}
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/requests/new" className="btn btn-primary">
            New request
          </Link>
        </div>
      </section>

      <div className="request-metrics">
        <section className="panel">
          <h2>Overview</h2>
          <div className="request-overview">
            {REQUEST_STATUSES.map((status) => (
              <button
                key={status.id}
                type="button"
                className="request-overview-item"
                onClick={() => setStatusFilter(status.id)}
              >
                <strong>{overview[status.id]}</strong>
                <span>{status.label}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>New requests</h2>
          <p className="request-metric-value">
            {metrics.last30}
            <span className={metrics.newTrend < 0 ? "request-trend is-down" : "request-trend"}>
              {metrics.newTrend >= 0 ? "+" : ""}
              {metrics.newTrend.toFixed(0)}%
            </span>
          </p>
          <p className="body-copy">Created in the last 30 days</p>
        </section>
        <section className="panel">
          <h2>Conversion rate</h2>
          <p className="request-metric-value">
            {metrics.rateLast.toFixed(0)}%
            <span className={metrics.rateTrend < 0 ? "request-trend is-down" : "request-trend"}>
              {metrics.rateTrend >= 0 ? "+" : ""}
              {metrics.rateTrend.toFixed(0)}%
            </span>
          </p>
          <p className="body-copy">
            Requests created in the last 30 days that became a quote or job
          </p>
        </section>
      </div>

      <div className="request-filters">
        <strong>{filtered ? "Filtered requests" : "All requests"}</strong>
        <select
          value={statusFilter}
          onChange={(event) =>
            setStatusFilter(event.target.value as RequestStatus | "all")
          }
          aria-label="Status"
        >
          <option value="all">Status</option>
          {REQUEST_STATUSES.map((status) => (
            <option key={status.id} value={status.id}>
              {status.label}
            </option>
          ))}
        </select>
        <select
          value={dateFilter}
          onChange={(event) => setDateFilter(event.target.value as DateFilter)}
          aria-label="Created date"
        >
          <option value="all">Created date · All</option>
          <option value="last_week">Last week</option>
          <option value="last_30">Last 30 days</option>
          <option value="last_month">Last month</option>
          <option value="this_year">This year</option>
          <option value="last_12">Last 12 months</option>
          <option value="custom">Custom range</option>
        </select>
        {dateFilter === "custom" ? (
          <>
            <input
              type="date"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
              aria-label="From"
            />
            <input
              type="date"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
              aria-label="To"
            />
          </>
        ) : null}
        {filtered ? (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setStatusFilter("all");
              setDateFilter("all");
              setCustomFrom("");
              setCustomTo("");
            }}
          >
            Clear
          </button>
        ) : null}
      </div>

      <div className="ledger-table-wrap">
        <table className="ledger-table">
          <thead>
            <tr>
              <th>
                <button type="button" className="text-link" onClick={() => toggleSort("client")}>
                  Client
                </button>
              </th>
              <th>
                <button type="button" className="text-link" onClick={() => toggleSort("request")}>
                  Request
                </button>
              </th>
              <th>Property</th>
              <th>Contact</th>
              <th>
                <button type="button" className="text-link" onClick={() => toggleSort("requested")}>
                  Requested
                </button>
              </th>
              <th>
                <button type="button" className="text-link" onClick={() => toggleSort("status")}>
                  Status
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6}>No requests match these filters.</td>
              </tr>
            ) : (
              rows.map((request) => {
                const customer = customersById.get(request.customerId);
                const site = customer?.sites.find((item) => item.id === request.siteId);
                const status = statusOfRequest(request);
                return (
                  <ClickableRow
                    as="tr"
                    key={request.id}
                    href={
                      request.id.startsWith("req-from-") && request.assessmentId
                        ? `/assessments/${request.assessmentId}`
                        : `/requests/${request.id}`
                    }
                    className="ledger-row-link"
                  >
                    <td>
                      {customer ? (
                        <Link
                          href={`/customers/${customer.id}`}
                          className="ledger-row-link"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {displayName(customer)}
                        </Link>
                      ) : (
                        "Unknown customer"
                      )}
                      {customer && statusOf(customer) === "lead" ? (
                        <span className="request-lead">Lead</span>
                      ) : null}
                    </td>
                    <td>{request.title}</td>
                    <td>
                      {site ? (
                        <>
                          {siteTitle(site)}
                          <div className="body-copy">{siteAddress(site)}</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {customer?.phone || "—"}
                      <div className="body-copy">{customer?.email || ""}</div>
                    </td>
                    <td>{formatDayShort(request.requestedOn)}</td>
                    <td>
                      <span className={`status-pill request-status-${status}`}>
                        {requestStatusLabel(status)}
                      </span>
                    </td>
                  </ClickableRow>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
