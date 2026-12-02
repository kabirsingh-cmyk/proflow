"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { JobCard } from "@/components/schedule/JobCard";
import {
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  STATUS_LABELS,
  addDaysIso,
  daySummary,
  filterJobs,
  formatDayHeading,
  formatDayShort,
  jobsByCrew,
  moveJobInDay,
  todayIsoDate,
  weekDates,
  type ScheduleFilter,
  type ScheduleView,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

const FILTER_OPTIONS: { value: ScheduleFilter; label: string }[] = [
  { value: "scheduled", label: "Scheduled" },
  { value: "en_route", label: "En route" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "cancelled", label: "Cancelled" },
  { value: "unassigned", label: "Unassigned" },
  { value: "high_priority", label: "High priority" },
  { value: "overdue", label: "Overdue" },
  { value: "commercial", label: "Commercial" },
  { value: "residential", label: "Residential" },
];

export function SchedulePage() {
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

  const [view, setView] = useState<ScheduleView>("day");
  const [focusDate, setFocusDate] = useState(() => todayIsoDate());
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<ScheduleFilter[]>([]);
  const [crewId, setCrewId] = useState<string>("");
  const [assigneeId, setAssigneeId] = useState<string>("");

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );
  const crewById = useMemo(
    () => new Map(team.crews.map((c) => [c.id, c])),
    [team.crews],
  );
  const memberById = useMemo(
    () => new Map(team.members.map((m) => [m.id, m])),
    [team.members],
  );

  const week = useMemo(() => weekDates(focusDate), [focusDate]);

  const visible = useMemo(
    () =>
      filterJobs(schedule.jobs, {
        date: view === "day" ? focusDate : null,
        dates: view === "week" ? week : null,
        query,
        filters,
        crewId: crewId || null,
        assigneeId: assigneeId || null,
        customers: customers.customers,
      }),
    [
      schedule.jobs,
      view,
      focusDate,
      week,
      query,
      filters,
      crewId,
      assigneeId,
      customers.customers,
    ],
  );

  const dayJobs = useMemo(
    () =>
      filterJobs(schedule.jobs, {
        date: focusDate,
        query,
        filters,
        crewId: crewId || null,
        assigneeId: assigneeId || null,
        customers: customers.customers,
      }),
    [
      schedule.jobs,
      focusDate,
      query,
      filters,
      crewId,
      assigneeId,
      customers.customers,
    ],
  );

  const summary = useMemo(() => daySummary(dayJobs), [dayJobs]);
  const columns = useMemo(
    () => jobsByCrew(dayJobs, team.crews),
    [dayJobs, team.crews],
  );

  const activeMembers = useMemo(
    () =>
      team.members
        .filter((member) => member.status === "active")
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [team.members],
  );

  function toggleFilter(value: ScheduleFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function shiftDay(delta: number) {
    setFocusDate((current) => addDaysIso(current, delta));
  }

  function shiftWeek(delta: number) {
    setFocusDate((current) => addDaysIso(current, delta * 7));
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Dispatch</p>
          <h1 className="page-title">Schedule</h1>
          <p className="page-lede">
            Day board and week calendar for crews — assign techs, link sites,
            and move stops through scheduled → en route → done.
          </p>
        </div>
        <div className="hero-actions">
          <Link
            href={`/schedule/new?date=${encodeURIComponent(focusDate)}`}
            className="btn btn-primary"
          >
            New job
          </Link>
        </div>
      </section>

      <div className="status-row schedule-summary">
        <span>
          <strong>{summary.total}</strong> on board
        </span>
        <span>
          <strong>{summary.scheduled}</strong> scheduled
        </span>
        <span>
          <strong>{summary.enRoute + summary.inProgress}</strong> live
        </span>
        <span>
          <strong>{summary.done}</strong> done
        </span>
        <span>
          <strong>{summary.unassigned}</strong> unassigned
        </span>
        {summary.highPriority > 0 ? (
          <span className="saved-pill">
            {summary.highPriority} high priority
          </span>
        ) : null}
      </div>

      <div className="panel settings-panel schedule-toolbar">
        <div className="schedule-view-toggle" role="tablist" aria-label="View">
          <button
            type="button"
            className={`settings-tab${view === "day" ? " is-active" : ""}`}
            onClick={() => setView("day")}
          >
            Day board
          </button>
          <button
            type="button"
            className={`settings-tab${view === "week" ? " is-active" : ""}`}
            onClick={() => setView("week")}
          >
            Week
          </button>
        </div>

        <div className="schedule-date-nav">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => (view === "day" ? shiftDay(-1) : shiftWeek(-1))}
          >
            ←
          </button>
          <div className="schedule-date-label">
            <strong>
              {view === "day"
                ? formatDayHeading(focusDate)
                : `Week of ${formatDayShort(week[0])}`}
            </strong>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => setFocusDate(todayIsoDate())}
            >
              Today
            </button>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => (view === "day" ? shiftDay(1) : shiftWeek(1))}
          >
            →
          </button>
          <input
            type="date"
            className="field-control schedule-date-picker"
            value={focusDate}
            onChange={(event) => setFocusDate(event.target.value)}
            aria-label="Jump to date"
          />
        </div>

        <div className="schedule-filters-row">
          <label className="field search-field">
            <span className="field-label">Search</span>
            <input
              className="field-control"
              value={query}
              placeholder="Job, customer, site…"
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
            <span className="field-label">Tech</span>
            <select
              className="field-control"
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
            >
              <option value="">All techs</option>
              {activeMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.fullName}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span className="field-label">Filters</span>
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

      {view === "day" ? (
        <div className="day-board">
          {columns.map(({ crew, jobs }) => (
            <section
              key={crew?.id || "unassigned"}
              className="panel settings-panel crew-column"
            >
              <header className="crew-column-head">
                <div>
                  <p className="section-kicker">
                    {crew ? "Crew" : "Needs assign"}
                  </p>
                  <h2 className="crew-column-title">
                    {crew ? (
                      <>
                        <span
                          className="crew-swatch"
                          style={{ background: crew.color }}
                          aria-hidden
                        />
                        {crew.name}
                      </>
                    ) : (
                      "Unassigned"
                    )}
                  </h2>
                </div>
                <span className="crew-column-count">
                  {jobs.length} stop{jobs.length === 1 ? "" : "s"}
                </span>
              </header>
              {crew?.workStart ? (
                <p className="crew-column-hours">
                  Window {crew.workStart}–{crew.workEnd}
                  {crew.startLocation
                    ? ` · start ${crew.startLocation.split(",")[0]}`
                    : ""}
                </p>
              ) : null}
              <div className="crew-column-jobs">
                {jobs.length === 0 ? (
                  <p className="empty-column">No stops for this crew today.</p>
                ) : (
                  jobs.map((job, index) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      customer={
                        job.customerId
                          ? customerById.get(job.customerId)
                          : undefined
                      }
                      crew={job.crewId ? crewById.get(job.crewId) : undefined}
                      assignee={
                        job.assigneeId
                          ? memberById.get(job.assigneeId)
                          : undefined
                      }
                      onMoveUp={
                        index > 0
                          ? () => moveJobInDay(job.id, -1)
                          : undefined
                      }
                      onMoveDown={
                        index < jobs.length - 1
                          ? () => moveJobInDay(job.id, 1)
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="week-board">
          {week.map((date) => {
            const jobs = visible.filter((job) => job.date === date);
            const isFocus = date === focusDate;
            const isToday = date === todayIsoDate();
            return (
              <section
                key={date}
                className={`panel settings-panel week-day${isFocus ? " is-focus" : ""}${isToday ? " is-today" : ""}`}
              >
                <header className="week-day-head">
                  <button
                    type="button"
                    className="week-day-jump"
                    onClick={() => {
                      setFocusDate(date);
                      setView("day");
                    }}
                  >
                    <span className="week-day-name">{formatDayShort(date)}</span>
                    <span className="week-day-count">{jobs.length}</span>
                  </button>
                  <Link
                    href={`/schedule/new?date=${encodeURIComponent(date)}`}
                    className="btn btn-ghost btn-tiny"
                  >
                    +
                  </Link>
                </header>
                <div className="week-day-jobs">
                  {jobs.length === 0 ? (
                    <p className="empty-column">Open</p>
                  ) : (
                    jobs.map((job) => (
                      <JobCard
                        key={job.id}
                        job={job}
                        customer={
                          job.customerId
                            ? customerById.get(job.customerId)
                            : undefined
                        }
                        crew={job.crewId ? crewById.get(job.crewId) : undefined}
                        assignee={
                          job.assigneeId
                            ? memberById.get(job.assigneeId)
                            : undefined
                        }
                        compact
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="panel settings-panel empty-schedule">
          <p className="section-kicker">Nothing matched</p>
          <h2 className="page-title" style={{ fontSize: "1.8rem" }}>
            No jobs in this view
          </h2>
          <p className="page-lede">
            Clear filters or schedule a new stop for{" "}
            {formatDayHeading(focusDate)}.
          </p>
          <Link
            href={`/schedule/new?date=${encodeURIComponent(focusDate)}`}
            className="btn btn-primary"
          >
            New job
          </Link>
        </div>
      ) : null}

      <p className="schedule-footnote">
        Status labels:{" "}
        {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[])
          .map((key) => STATUS_LABELS[key])
          .join(" · ")}
        . Customer names resolve from{" "}
        <Link href="/customers">Customers</Link>; techs from{" "}
        <Link href="/team">Team</Link>.
      </p>
    </div>
  );
}
