"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCan } from "@/components/auth/RoleGate";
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
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const canCreateJobs = useCan("action.createJobs");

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
  const [showGhosts, setShowGhosts] = useState(false);

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );
  const crewById = useMemo(
    () => new Map(team.crews.map((c) => [c.id, c])),
    [team.crews],
  );

  const rows = useMemo(() => {
    let list = filterJobs(schedule.jobs, {
      query,
      filters,
      crewId: crewId || null,
      customers: customers.customers,
      showCancelledRescheduled: showGhosts,
    }).filter((job) => job.kind !== "stop");

    if (dateFrom) list = list.filter((job) => job.date >= dateFrom);
    if (dateTo) list = list.filter((job) => job.date <= dateTo);

    return list.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return compareJobs(a, b);
    });
  }, [
    schedule.jobs,
    query,
    filters,
    crewId,
    customers.customers,
    showGhosts,
    dateFrom,
    dateTo,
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

  function toggleFilter(value: ScheduleFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  const insightsFilterActive =
    Boolean(searchParams.get("from")) ||
    Boolean(searchParams.get("to")) ||
    Boolean(searchParams.get("status")) ||
    searchParams.get("unassigned") === "1" ||
    Boolean(searchParams.get("crew"));

  const insightsFilterSummary = [
    dateFrom || dateTo
      ? `dates ${dateFrom || "…"}${dateTo ? ` → ${dateTo}` : ""}`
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
  ]
    .filter(Boolean)
    .join(" · ");

  function clearInsightsFilters() {
    setFilters([]);
    setCrewId("");
    setDateFrom("");
    setDateTo("");
    router.replace(pathname);
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Ops index</p>
          <h1 className="page-title">Jobs</h1>
          <p className="page-lede">
            Global visit list — ProBase 404s here. Filter across days, crews,
            and live Working / Paused states; open any row into visit execution.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/schedule?view=day" className="btn btn-ghost">
            Day board
          </Link>
          {canCreateJobs ? (
            <Link href="/schedule/new" className="btn btn-primary">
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
            <p className="insights-filter-kicker">From Insights</p>
            <p className="insights-filter-copy">
              Showing filtered jobs
              {insightsFilterSummary ? ` · ${insightsFilterSummary}` : ""}.
            </p>
          </div>
          <div className="insights-filter-actions">
            <Link href="/insights" className="text-link">
              Back to Insights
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

      <div className="status-row schedule-summary">
        <span>
          <strong>{summary.total}</strong> jobs
        </span>
        <span className="saved-pill">{summary.today} today</span>
        <span>
          <strong>{summary.working}</strong> working
        </span>
        <span>
          <strong>{summary.paused}</strong> paused
        </span>
        <span>
          <strong>{summary.scheduled}</strong> queued
        </span>
        <span>
          <strong>{summary.done}</strong> done
        </span>
      </div>

      <div className="panel settings-panel schedule-toolbar">
        <div className="schedule-filters-row">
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
        </div>

        <div className="field">
          <span className="field-label">Status &amp; flags</span>
          <div className="chip-row">
            {STATUS_FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip${filters.includes(option.value) ? " is-selected" : ""}`}
                onClick={() => toggleFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
            <button
              type="button"
              className={`chip${showGhosts ? " is-selected" : ""}`}
              onClick={() => setShowGhosts((v) => !v)}
            >
              Show cancelled
            </button>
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

      <section className="panel settings-panel jobs-index-panel">
        <header className="panel-head panel-head-spread">
          <div>
            <p className="section-kicker">Results</p>
            <h2 className="panel-title">
              {rows.length} visit{rows.length === 1 ? "" : "s"}
            </h2>
          </div>
        </header>

        {rows.length === 0 ? (
          <p className="empty-column">
            No jobs match. Adjust filters or schedule from the day board.
          </p>
        ) : (
          <ul className="jobs-index-list">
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
                  job.crewId ? crewById.get(job.crewId)?.name || "—" : "Unassigned"
                }
              />
            ))}
          </ul>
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
}: {
  job: Job;
  customerName: string;
  siteText: string;
  crewName: string;
}) {
  return (
    <li className={`jobs-index-row ${statusTone(job.status)}`}>
      <Link href={`/schedule/${job.id}`} className="jobs-index-main">
        <div className="jobs-index-when">
          <strong>{formatDayShort(job.date)}</strong>
          <span>
            {formatTime(job.startTime)} · {formatDuration(job.durationMinutes)}
          </span>
        </div>
        <div className="jobs-index-body">
          <p className="jobs-index-title">
            {job.kind === "assessment" ? "Assessment" : job.title}
          </p>
          <p className="jobs-index-meta">
            {customerName} · {siteText}
          </p>
          <p className="jobs-index-meta">
            {job.service || "Service"} · {crewName}
            {job.kind === "job" ? (
              <>
                {" · "}
                <span
                  className={`job-billing-chip billing-${
                    (job.billingType ||
                      "time_and_materials") as JobBillingType
                  }`}
                  title={
                    BILLING_TYPE_LABELS[
                      (job.billingType ||
                        "time_and_materials") as JobBillingType
                    ]
                  }
                >
                  {
                    BILLING_TYPE_SHORT_LABELS[
                      (job.billingType ||
                        "time_and_materials") as JobBillingType
                    ]
                  }
                </span>
              </>
            ) : null}
            {job.priceCents != null ? ` · ${formatMoney(job.priceCents)}` : ""}
          </p>
        </div>
        <span className={`job-status ${statusTone(job.status)}`}>
          {STATUS_LABELS[job.status]}
        </span>
      </Link>
      <div className="jobs-index-actions">
        <Link
          href={`/schedule?view=day&date=${encodeURIComponent(job.date)}`}
          className="btn btn-ghost btn-tiny"
        >
          Day
        </Link>
        {job.customerId ? (
          <Link
            href={`/customers/${job.customerId}`}
            className="btn btn-ghost btn-tiny"
          >
            Customer
          </Link>
        ) : null}
        {job.invoiceId ? (
          <Link
            href={`/invoices/${job.invoiceId}`}
            className="btn btn-ghost btn-tiny"
          >
            Invoice
          </Link>
        ) : null}
        <Link href={`/schedule/${job.id}`} className="btn btn-primary btn-tiny">
          Open visit
        </Link>
      </div>
    </li>
  );
}
