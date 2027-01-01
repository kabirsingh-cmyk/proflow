"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCan, useMembershipRole } from "@/components/auth/RoleGate";
import { ClickableRow } from "@/components/ClickableRow";
import { StatusFilterDropdown } from "@/components/schedule/StatusFilterDropdown";
import { jobsNeedingInvoice } from "@/lib/dashboard-today";
import { canSeeJobListPrice } from "@/lib/jobs-page";
import {
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  STATUS_LABELS,
  compareJobs,
  filterJobs,
  formatDayShort,
  formatDuration,
  formatMoney,
  formatTime,
  isGhostStatus,
  statusTone,
  todayIsoDate,
  scheduleTimeZone,
  type Job,
  type JobStatus,
  type ScheduleFilter,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  BILLING_TYPE_LABELS,
  BILLING_TYPE_SHORT_LABELS,
  type JobBillingType,
} from "@/lib/price-book";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
} from "@/lib/team";

const STATUS_FILTERS: { value: ScheduleFilter; label: string }[] = [
  { value: "scheduled", label: "Scheduled" },
  { value: "en_route", label: "En route" },
  { value: "in_progress", label: "Working" },
  { value: "paused", label: "Paused" },
  { value: "done", label: "Done" },
  { value: "cancelled", label: "Cancelled" },
  { value: "rescheduled", label: "Rescheduled" },
  { value: "unassigned", label: "Unassigned" },
  { value: "on_demand", label: "On demand" },
  { value: "high_priority", label: "High priority" },
  { value: "overdue", label: "Overdue" },
  { value: "flat_rate", label: "Flat rate" },
  { value: "time_and_materials", label: "T&M" },
];

function parseStatusFilters(raw: string | null): ScheduleFilter[] {
  if (!raw) return [];
  const allowed = new Set(STATUS_FILTERS.map((option) => option.value));
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part): part is ScheduleFilter =>
      allowed.has(part as ScheduleFilter),
    );
}

export function JobsList() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const invoices = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const canCreateJobs = useCan("action.createJobs");
  const showPrice = canSeeJobListPrice(useMembershipRole());

  const initialStatus = parseStatusFilters(searchParams.get("status"));
  const initialUnassigned = searchParams.get("unassigned") === "1";
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<ScheduleFilter[]>(() => {
    const next = [...initialStatus];
    if (initialUnassigned && !next.includes("unassigned")) {
      next.push("unassigned");
    }
    return next;
  });
  const [crewId, setCrewId] = useState(searchParams.get("crew") ?? "");
  const [dateFrom, setDateFrom] = useState(searchParams.get("from") ?? "");
  const [dateTo, setDateTo] = useState(searchParams.get("to") ?? "");
  const customerFilter = searchParams.get("customer") ?? "";
  const siteFilter = searchParams.get("site") ?? "";
  const completedOnly = searchParams.get("completed") === "1";
  const uninvoicedOnly =
    useCan("nav.invoices") && searchParams.get("uninvoiced") === "1";
  const [showGhosts, setShowGhosts] = useState(false);

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );
  const crewById = useMemo(
    () => new Map(team.crews.map((c) => [c.id, c])),
    [team.crews],
  );
  const memberById = useMemo(
    () => new Map(team.members.map((member) => [member.id, member])),
    [team.members],
  );

  const rows = useMemo(() => {
    const source = uninvoicedOnly
      ? jobsNeedingInvoice(schedule.jobs, invoices.invoices)
      : schedule.jobs;
    let list = filterJobs(source, {
      query,
      filters,
      crewId: crewId || null,
      customers: customers.customers,
      showCancelledRescheduled: showGhosts,
    }).filter((job) => job.kind !== "stop" && job.kind !== "assessment");

    const listDate = (job: Job) => {
      if (!completedOnly) return job.date;
      if (!job.completedAt) return job.date;
      try {
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: scheduleTimeZone(),
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(job.completedAt));
      } catch {
        return job.completedAt.slice(0, 10);
      }
    };
    if (dateFrom) list = list.filter((job) => listDate(job) >= dateFrom);
    if (dateTo) list = list.filter((job) => listDate(job) <= dateTo);
    if (customerFilter) {
      list = list.filter((job) => job.customerId === customerFilter);
    }
    if (siteFilter) list = list.filter((job) => job.siteId === siteFilter);

    return list.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return compareJobs(a, b);
    });
  }, [
    schedule.jobs,
    invoices.invoices,
    uninvoicedOnly,
    query,
    filters,
    crewId,
    customers.customers,
    showGhosts,
    dateFrom,
    dateTo,
    customerFilter,
    siteFilter,
    completedOnly,
  ]);

  const summary = useMemo(() => {
    // Match chips to the filtered result set so Insights drills don't
    // show board-wide totals above a narrower list.
    const active = rows.filter((job) => !isGhostStatus(job.status));
    const byStatus = (status: JobStatus) =>
      active.filter((job) => job.status === status).length;
    return {
      total: active.length,
      working: byStatus("in_progress"),
      paused: byStatus("paused"),
      scheduled: byStatus("scheduled") + byStatus("en_route"),
      done: byStatus("done"),
      today: active.filter((job) => job.date === todayIsoDate()).length,
    };
  }, [rows]);

  const insightsFilterActive =
    Boolean(searchParams.get("from")) ||
    Boolean(searchParams.get("to")) ||
    Boolean(searchParams.get("status")) ||
    searchParams.get("unassigned") === "1" ||
    Boolean(searchParams.get("crew")) ||
    Boolean(searchParams.get("customer")) ||
    Boolean(searchParams.get("site")) ||
    searchParams.get("completed") === "1" ||
    uninvoicedOnly;

  const insightsFilterSummary = [
    uninvoicedOnly ? "finished, not invoiced" : null,
    dateFrom || dateTo
      ? `${completedOnly ? "completed dates" : "dates"} ${dateFrom || "…"}${dateTo ? ` → ${dateTo}` : ""}`
      : null,
    filters.length
      ? filters
          .map(
            (value) =>
              STATUS_FILTERS.find((option) => option.value === value)?.label ??
              value,
          )
          .join(", ")
      : null,
    crewId
      ? `crew ${team.crews.find((crew) => crew.id === crewId)?.name ?? crewId}`
      : null,
    customerFilter
      ? `customer ${
          customerById.get(customerFilter)
            ? displayName(customerById.get(customerFilter)!)
            : customerFilter
        }`
      : null,
    siteFilter ? `site ${siteFilter}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function clearInsightsFilters() {
    setFilters([]);
    setCrewId("");
    setDateFrom("");
    setDateTo("");
    router.replace(`${pathname}?view=list`);
  }

  return (
    <div className={`profile-page settings-page ledger-list${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Jobs</h1>
          <p className="page-summary">
            <strong>{summary.total}</strong> jobs · <strong>{summary.today}</strong> today ·{" "}
            <strong>{summary.working}</strong> working · <strong>{summary.paused}</strong> paused ·{" "}
            <strong>{summary.scheduled}</strong> queued · <strong>{summary.done}</strong> done
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/jobs?view=day" className="btn btn-ghost">
            Schedule
          </Link>
          {canCreateJobs ? (
            <Link href="/jobs/new" className="btn btn-primary">
              + Add Job
            </Link>
          ) : (
            <span className="edit-pill">Field view · assigned jobs</span>
          )}
        </div>
      </section>

      {insightsFilterActive ? (
        <div className="insights-filter-banner" role="status">
          <div>
            <p className="insights-filter-kicker">From Dashboard</p>
            <p className="insights-filter-copy">
              Showing filtered jobs
              {insightsFilterSummary ? ` · ${insightsFilterSummary}` : ""}.
            </p>
          </div>
          <div className="insights-filter-actions">
            <Link href="/" className="text-link">
              Back to Dashboard
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={clearInsightsFilters}
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : null}

      <div className="ledger-filters">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Customer, service, site…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Crew</span>
          <select
            className="field-control"
            value={crewId}
            onChange={(event) => setCrewId(event.target.value)}
          >
            <option value="">All crews</option>
            {team.crews.map((crew) => (
              <option key={crew.id} value={crew.id}>
                {crew.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">From</span>
          <input
            type="date"
            className="field-control"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">To</span>
          <input
            type="date"
            className="field-control"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </label>
        <StatusFilterDropdown
          options={STATUS_FILTERS}
          selected={filters}
          onChange={setFilters}
        />
        <div className="chip-row">
          <button
            type="button"
            className={`chip${showGhosts ? " is-selected" : ""}`}
            onClick={() => setShowGhosts((v) => !v)}
          >
            Show cancelled
          </button>
        </div>
      </div>

      <section className="jobs-index-panel" aria-label="Jobs">
        {rows.length === 0 ? (
          <p className="empty-column">
            No jobs match. Adjust filters or schedule from the day board.
          </p>
        ) : (
          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Job</th>
                  <th>Customer</th>
                  <th>Site</th>
                  <th>Crew</th>
                  <th>Type</th>
                  {showPrice ? <th className="num">Price</th> : null}
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((job) => (
                  <JobIndexRow
                    key={job.id}
                    job={job}
                    customerName={
                      job.customerId
                        ? customerById.get(job.customerId)
                          ? displayName(customerById.get(job.customerId)!)
                          : "—"
                        : "—"
                    }
                    siteText={
                      job.customerId
                        ? (() => {
                            const customer = customerById.get(job.customerId);
                            const site = customer?.sites.find(
                              (item) => item.id === job.siteId,
                            );
                            return site ? siteLabel(site) : job.address || "—";
                          })()
                        : job.address || "—"
                    }
                    crewName={
                      job.crewId
                        ? crewById.get(job.crewId)?.name || "—"
                        : job.assigneeId
                          ? memberById.get(job.assigneeId)
                            ? memberDisplayName(memberById.get(job.assigneeId)!)
                            : "—"
                          : "Unassigned"
                    }
                    showPrice={showPrice}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function JobIndexRow({
  job,
  customerName,
  siteText,
  crewName,
  showPrice,
}: {
  job: Job;
  customerName: string;
  siteText: string;
  crewName: string;
  showPrice: boolean;
}) {
  const billingType = (job.billingType ||
    "time_and_materials") as JobBillingType;
  return (
    <ClickableRow
      as="tr"
      href={`/jobs/${job.id}`}
      className={`jobs-index-row ${statusTone(job.status)}`}
    >
      <td>
        {formatDayShort(job.date)} · {formatTime(job.startTime)} ·{" "}
        {formatDuration(job.durationMinutes)}
      </td>
      <td>
        <Link href={`/jobs/${job.id}`} className="ledger-row-link">
          {job.kind === "assessment" ? "Assessment" : job.title}
        </Link>
      </td>
      <td>{customerName}</td>
      <td>{siteText}</td>
      <td>
        {job.service || "Service"} · {crewName}
      </td>
      <td>
        {job.kind === "job" ? (
          <span
            className={`job-billing-chip billing-${billingType}`}
            title={BILLING_TYPE_LABELS[billingType]}
          >
            {BILLING_TYPE_SHORT_LABELS[billingType]}
          </span>
        ) : (
          "—"
        )}
      </td>
      {showPrice ? (
        <td className="num">
          {job.priceCents != null ? formatMoney(job.priceCents) : "—"}
        </td>
      ) : null}
      <td>
        <span className={`job-status ${statusTone(job.status)}`}>
          {STATUS_LABELS[job.status]}
        </span>
      </td>
      <td>
        <span className="ledger-actions">
          <Link
            href={`/jobs?view=day&date=${encodeURIComponent(job.date)}`}
            className="text-link"
          >
            Day
          </Link>
          {job.customerId ? (
            <Link href={`/customers/${job.customerId}`} className="text-link">
              Customer
            </Link>
          ) : null}
          {showPrice && job.invoiceId ? (
            <Link href={`/invoices/${job.invoiceId}`} className="text-link">
              Invoice
            </Link>
          ) : null}
          <Link href={`/jobs/${job.id}`} className="text-link">
            Open job
          </Link>
        </span>
      </td>
    </ClickableRow>
  );
}
