"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCan } from "@/components/auth/RoleGate";
import { AddStopSheet } from "@/components/schedule/AddStopSheet";
import { DayMap, mapEngineHint, pinsFromJobs } from "@/components/schedule/DayMap";
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { DispatchShell } from "@/components/schedule/DispatchShell";
import { IntentChooser } from "@/components/schedule/IntentChooser";
import { EnRouteEtaTracker } from "@/components/schedule/EnRouteEtaTracker";
import { JobCard } from "@/components/schedule/JobCard";
import { ReorderSheet } from "@/components/schedule/ReorderSheet";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  attachedChecklistsReady,
  requiredChecklistBlockers,
} from "@/lib/checklists";
import { createOrOpenInvoiceForJob } from "@/lib/invoices";
import {
  STATUS_LABELS,
  addDaysIso,
  addMonthsIso,
  completeVisit,
  daySummary,
  filterJobs,
  formatDayHeading,
  formatDayShort,
  formatMoney,
  formatMonthHeading,
  formatTime,
  formatWeekRange,
  isGhostStatus,
  jobsByCrew,
  markEnRoute,
  minutesFromMidnight,
  monthMatrix,
  moveJobInLane,
  pauseVisit,
  plannedFinishTime,
  removeJobFromRoute,
  resumeVisit,
  startVisit,
  todayIsoDate,
  weekDates,
  weekRevenue,
  type Job,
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

function parseView(raw: string | null): ScheduleView {
  if (raw === "week" || raw === "month" || raw === "day" || raw === "dispatch") {
    return raw;
  }
  return "day";
}

const FILTER_OPTIONS: { value: ScheduleFilter; label: string }[] = [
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
  { value: "commercial", label: "Commercial" },
  { value: "residential", label: "Residential" },
];

const WEEK_HOURS = Array.from({ length: 13 }, (_, i) => i + 7); // 7–19

export function SchedulePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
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
  const canDispatch = useCan("nav.dispatch");

  const urlDate = searchParams.get("date");
  const urlView = parseView(searchParams.get("view"));
  const [view, setViewState] = useState<ScheduleView>(urlView);
  const [focusDate, setFocusDateState] = useState(() =>
    urlDate && /^\d{4}-\d{2}-\d{2}$/.test(urlDate) ? urlDate : todayIsoDate(),
  );
  const [query, setQuery] = useState(() => searchParams.get("search") || "");
  const [filters, setFilters] = useState<ScheduleFilter[]>([]);
  const [crewId, setCrewId] = useState<string>("");
  const [assigneeId, setAssigneeId] = useState<string>("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [satellite, setSatellite] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [reorderJobs, setReorderJobs] = useState<Job[] | null>(null);
  const [reorderCrewId, setReorderCrewId] = useState<string | null>(null);
  const [addStopOpen, setAddStopOpen] = useState(false);
  const [addStopCrewId, setAddStopCrewId] = useState<string | null>(null);
  const [addStopAssigneeId, setAddStopAssigneeId] = useState<string | null>(
    null,
  );
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [intentOpen, setIntentOpen] = useState(false);
  const [intentDate, setIntentDate] = useState<string | undefined>(undefined);

  function syncUrl(nextView: ScheduleView, nextDate: string, nextQuery = query) {
    const params = new URLSearchParams();
    params.set("view", nextView);
    params.set("date", nextDate);
    if (nextQuery.trim()) params.set("search", nextQuery.trim());
    router.replace(`/schedule?${params.toString()}`, { scroll: false });
  }

  function setView(next: ScheduleView) {
    setViewState(next);
    syncUrl(next, focusDate);
  }

  function setFocusDate(next: string | ((prev: string) => string)) {
    setFocusDateState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      syncUrl(view, value);
      return value;
    });
  }

  function completeFromBoard(job: Job) {
    if (!attachedChecklistsReady(job.attachedChecklists)) {
      const blockers = requiredChecklistBlockers(job.attachedChecklists);
      window.alert(
        blockers[0]
          ? `Finish required checklist items on the visit first — ${blockers[0]}`
          : "Finish required checklist items on the visit before Complete.",
      );
      router.push(`/schedule/${job.id}`);
      return;
    }
    completeVisit(job.id);
    if (job.kind === "job" && job.customerId) {
      const result = createOrOpenInvoiceForJob(job.id);
      if (result.ok) {
        router.push(`/invoices/${result.invoice.id}`);
        return;
      }
    }
    // Assessments / missing customer — stay on board after mark done.
  }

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
  const month = useMemo(() => monthMatrix(focusDate), [focusDate]);
  const monthPrefix = focusDate.slice(0, 7);

  const filterOpts = {
    query,
    filters,
    crewId: crewId || null,
    assigneeId: assigneeId || null,
    customers: customers.customers,
    showCancelledRescheduled: showCancelled,
  };

  const dayJobs = useMemo(
    () => filterJobs(schedule.jobs, { ...filterOpts, date: focusDate }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedule.jobs, focusDate, query, filters, crewId, assigneeId, customers.customers, showCancelled],
  );

  const weekJobs = useMemo(
    () => filterJobs(schedule.jobs, { ...filterOpts, dates: week }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedule.jobs, week, query, filters, crewId, assigneeId, customers.customers, showCancelled],
  );

  const monthJobs = useMemo(
    () =>
      filterJobs(schedule.jobs, {
        ...filterOpts,
        dates: month.flat().filter((d): d is string => Boolean(d)),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedule.jobs, month, query, filters, crewId, assigneeId, customers.customers, showCancelled],
  );

  const summary = useMemo(() => daySummary(dayJobs), [dayJobs]);
  const revenue = useMemo(() => weekRevenue(weekJobs), [weekJobs]);
  const plannedFinish = useMemo(
    () => plannedFinishTime(dayJobs.filter((job) => !isGhostStatus(job.status))),
    [dayJobs],
  );
  const columns = useMemo(
    () => jobsByCrew(dayJobs.filter((j) => !isGhostStatus(j.status) || showCancelled), team.crews),
    [dayJobs, team.crews, showCancelled],
  );
  const ghostLane = useMemo(
    () => dayJobs.filter((job) => isGhostStatus(job.status)),
    [dayJobs],
  );

  function openIntent(date?: string) {
    setIntentDate(date || focusDate);
    setIntentOpen(true);
  }

  const activeMembers = useMemo(
    () =>
      team.members
        .filter((member) => member.status === "active")
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [team.members],
  );

  function labelFor(job: Job) {
    if (job.kind === "stop") return job.title;
    const customer = job.customerId
      ? customerById.get(job.customerId)
      : undefined;
    const title = job.kind === "assessment" ? "Assessment" : job.title;
    return customer ? `${title} · ${displayName(customer)}` : title;
  }

  const mapPins = useMemo(
    () => pinsFromJobs(dayJobs, labelFor),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayJobs, customerById],
  );

  function toggleFilter(value: ScheduleFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function shift(delta: number) {
    if (view === "day" || view === "dispatch") {
      setFocusDate((d) => addDaysIso(d, delta));
    } else if (view === "week") setFocusDate((d) => addDaysIso(d, delta * 7));
    else setFocusDate((d) => addMonthsIso(d, delta));
  }

  const dateLabel =
    view === "day" || view === "dispatch"
      ? formatDayHeading(focusDate)
      : view === "week"
        ? formatWeekRange(focusDate)
        : formatMonthHeading(focusDate);

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Dispatch</p>
          <h1 className="page-title">Schedule</h1>
          <p className="page-lede">
            Month · Week · Day · Dispatch board — assign to crews/solos, run
            status on the board, shared via org auth. Map pins geocoded stops;
            En route ETA refreshes from the tech browser (~45s). On-my-way notify uses the mock bus.
          </p>
        </div>
        <div className="hero-actions">
          {canDispatch ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setView("dispatch")}
              >
                Dispatch board
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDispatchOpen(true)}
              >
                On-demand
              </button>
            </>
          ) : null}
          {canCreateJobs ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openIntent(focusDate)}
            >
              + Add Job
            </button>
          ) : (
            <span className="edit-pill">Field view · assigned jobs</span>
          )}
        </div>
      </section>

      <div className="status-row schedule-summary">
        <span>
          <strong>{summary.total}</strong> on board
        </span>
        <span className="saved-pill">{summary.completedOf}</span>
        {summary.live > 0 ? (
          <span className="saved-pill">
            {summary.inProgress} working · {summary.paused} paused
          </span>
        ) : null}
        <span>
          <strong>{summary.unassigned}</strong> unassigned
        </span>
        {summary.onDemand > 0 ? (
          <span className="edit-pill">{summary.onDemand} on-demand</span>
        ) : null}
        {summary.highPriority > 0 ? (
          <span className="saved-pill">{summary.highPriority} high priority</span>
        ) : null}
        <Link href="/jobs" className="text-link">
          All jobs →
        </Link>
      </div>

      <div className="panel settings-panel schedule-toolbar">
        <div className="schedule-view-toggle" role="tablist" aria-label="View">
          {(["month", "week", "day", "dispatch"] as ScheduleView[]).map((id) => (
            <button
              key={id}
              type="button"
              className={`settings-tab${view === id ? " is-active" : ""}`}
              onClick={() => setView(id)}
            >
              {id === "month"
                ? "Month"
                : id === "week"
                  ? "Week"
                  : id === "day"
                    ? "Day"
                    : "Dispatch"}
            </button>
          ))}
        </div>

        <div className="schedule-date-nav">
          <button type="button" className="btn btn-ghost" onClick={() => shift(-1)}>
            ←
          </button>
          <div className="schedule-date-label">
            <strong>{dateLabel}</strong>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => setFocusDate(todayIsoDate())}
            >
              Today
            </button>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => shift(1)}>
            →
          </button>
          <input
            type="date"
            className="field-control schedule-date-picker"
            value={focusDate}
            onChange={(event) => setFocusDate(event.target.value)}
            aria-label="Jump to date"
          />
          <button
            type="button"
            className={`btn btn-ghost btn-tiny${showCancelled ? " is-selected" : ""}`}
            onClick={() => setShowCancelled((v) => !v)}
            title="Show cancelled & rescheduled"
          >
            Cancelled &amp; rescheduled
          </button>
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

      {view === "dispatch" ? (
        <DispatchShell
          date={focusDate}
          onOpenOnDemand={() => setDispatchOpen(true)}
        />
      ) : null}

      {view === "day"
        ? dayJobs
            .filter((job) => job.status === "en_route")
            .map((job) => <EnRouteEtaTracker key={`eta-${job.id}`} job={job} />)
        : null}

      {view === "day" ? (
        <>
          <div className="day-ops-bar panel settings-panel">
            <div className="day-ops-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setReorderJobs(null);
                  setReorderCrewId(crewId || null);
                  setReorderOpen(true);
                }}
              >
                Reorder / Optimize
              </button>
              {canCreateJobs ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setAddStopCrewId(crewId || null);
                      setAddStopAssigneeId(assigneeId || null);
                      setAddStopOpen(true);
                    }}
                  >
                    + Add stop
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => openIntent(focusDate)}
                  >
                    + Add Job
                  </button>
                </>
              ) : null}
            </div>
            <div className="day-progress-block">
              <p className="day-progress">{summary.completedOf}</p>
              {plannedFinish ? (
                <p className="day-planned-finish">
                  Planned finish {formatTime(plannedFinish)}
                </p>
              ) : null}
              <p className="field-hint">
                Per-crew itinerary: reorder, optimize, add/remove stops. Map pins
                follow stop order.
              </p>
            </div>
          </div>

          <div className="day-split">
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
                        ? ` · Depot ${crew.startLocation}`
                        : ""}
                    </p>
                  ) : null}
                  <div className="day-ops-actions crew-route-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={!jobs.length}
                      onClick={() => {
                        setReorderJobs(jobs);
                        setReorderCrewId(crew?.id || null);
                        setReorderOpen(true);
                      }}
                    >
                      Reorder / Optimize
                    </button>
                    {canCreateJobs ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        onClick={() => {
                          setAddStopCrewId(crew?.id || null);
                          setAddStopAssigneeId(null);
                          setAddStopOpen(true);
                        }}
                      >
                        + Add stop
                      </button>
                    ) : null}
                  </div>
                  <div className="crew-column-jobs">
                    {jobs.length === 0 ? (
                      <p className="empty-column">No stops for this crew today.</p>
                    ) : (
                      jobs.map((job, index) => {
                        const canRunLoop =
                          !isGhostStatus(job.status) &&
                          job.status !== "done" &&
                          job.kind !== "stop";
                        return (
                        <JobCard
                          key={job.id}
                          job={job}
                          stopIndex={index + 1}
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
                          onEnRoute={
                            canRunLoop
                              ? () => markEnRoute(job.id)
                              : undefined
                          }
                          onStart={
                            canRunLoop ? () => startVisit(job.id) : undefined
                          }
                          onPause={
                            canRunLoop ? () => pauseVisit(job.id) : undefined
                          }
                          onResume={
                            canRunLoop ? () => resumeVisit(job.id) : undefined
                          }
                          onComplete={
                            canRunLoop
                              ? () => completeFromBoard(job)
                              : undefined
                          }
                          onMoveUp={
                            index > 0 && !isGhostStatus(job.status)
                              ? () => moveJobInLane(job.id, -1)
                              : undefined
                          }
                          onMoveDown={
                            index < jobs.length - 1 && !isGhostStatus(job.status)
                              ? () => moveJobInLane(job.id, 1)
                              : undefined
                          }
                          onRemoveFromRoute={
                            !isGhostStatus(job.status) && job.status !== "done"
                              ? () => removeJobFromRoute(job.id)
                              : undefined
                          }
                        />
                        );
                      })
                    )}
                  </div>
                </section>
              ))}
            </div>

            <aside className="panel settings-panel day-map-panel">
              <header className="panel-head panel-head-spread">
                <div>
                  <p className="section-kicker">Map</p>
                  <h2 className="panel-title">Stops</h2>
                </div>
                <button
                  type="button"
                  className={`btn btn-ghost btn-tiny${satellite ? " is-selected" : ""}`}
                  onClick={() => setSatellite((v) => !v)}
                >
                  Satellite
                </button>
              </header>
              <DayMap pins={mapPins} satellite={satellite} />
              <p className="field-hint" style={{ marginTop: "0.75rem" }}>
                {mapPins.length} pin{mapPins.length === 1 ? "" : "s"} ·{" "}
                {mapEngineHint()}
              </p>
            </aside>
          </div>

          {showCancelled && ghostLane.length > 0 ? (
            <section className="panel settings-panel ghost-lane">
              <header className="crew-column-head">
                <div>
                  <p className="section-kicker">Lane</p>
                  <h2 className="crew-column-title">Cancelled &amp; rescheduled</h2>
                </div>
                <span className="crew-column-count">{ghostLane.length}</span>
              </header>
              <div className="ghost-lane-grid">
                {ghostLane.map((job) => (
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
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {view === "week" ? (
        <>
          <div className="week-revenue panel settings-panel">
            <span className="rev-done">
              <strong>
                {revenue.doneCount} done · {formatMoney(revenue.doneCents)}
              </strong>
            </span>
            <span className="rev-sched">
              <strong>
                {revenue.scheduledCount} scheduled ·{" "}
                {formatMoney(revenue.scheduledCents)} projected
              </strong>
            </span>
          </div>
          <div className="week-grid-wrap panel settings-panel">
            <div className="week-grid">
              <div className="week-grid-corner" />
              {week.map((date) => {
                const count = weekJobs.filter((j) => j.date === date).length;
                const isToday = date === todayIsoDate();
                return (
                  <button
                    key={date}
                    type="button"
                    className={`week-grid-dayhead${isToday ? " is-today" : ""}`}
                    onClick={() => {
                      setFocusDate(date);
                      setView("day");
                    }}
                  >
                    <span>{formatDayShort(date)}</span>
                    <span className="week-day-count">{count}</span>
                  </button>
                );
              })}
              {WEEK_HOURS.map((hour) => (
                <div key={`row-${hour}`} className="week-grid-row">
                  <div className="week-grid-time">
                    {hour > 12 ? hour - 12 : hour}
                    {hour >= 12 ? " PM" : " AM"}
                  </div>
                  {week.map((date) => {
                    const cellJobs = weekJobs.filter((job) => {
                      if (job.date !== date) return false;
                      const m = minutesFromMidnight(job.startTime);
                      return m >= hour * 60 && m < (hour + 1) * 60;
                    });
                    return (
                      <div key={`${date}-${hour}`} className="week-grid-cell">
                        {cellJobs.map((job) => {
                          const crew = job.crewId
                            ? crewById.get(job.crewId)
                            : undefined;
                          return (
                            <Link
                              key={job.id}
                              href={`/schedule/${job.id}`}
                              className={`week-block ${statusToneClass(job)}`}
                              style={{
                                borderLeftColor: crew?.color || "#94a3b8",
                              }}
                              title={labelFor(job)}
                            >
                              <strong>{formatTime(job.startTime)}</strong>
                              <span>
                                {job.kind === "assessment"
                                  ? "Assessment"
                                  : job.title}
                              </span>
                            </Link>
                          );
                        })}
                        {!cellJobs.length ? (
                          <button
                            type="button"
                            className="week-cell-add"
                            aria-label={`Add job ${date} ${hour}:00`}
                            onClick={() => openIntent(date)}
                          >
                            +
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {view === "month" ? (
        <div className="month-grid panel settings-panel">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="month-dow">
              {d}
            </div>
          ))}
          {month.flat().map((date, index) => {
            if (!date) return <div key={`empty-${index}`} className="month-cell" />;
            const inMonth = date.startsWith(monthPrefix);
            const jobs = monthJobs.filter((job) => job.date === date);
            const isToday = date === todayIsoDate();
            return (
              <button
                key={date}
                type="button"
                className={`month-cell${inMonth ? "" : " is-outside"}${isToday ? " is-today" : ""}`}
                onClick={() => {
                  setFocusDate(date);
                  setView("day");
                }}
              >
                <span className="month-cell-num">{Number(date.slice(8))}</span>
                <div className="month-bars">
                  {jobs.slice(0, 3).map((job) => {
                    const crew = job.crewId
                      ? crewById.get(job.crewId)
                      : undefined;
                    return (
                      <span
                        key={job.id}
                        className={`month-bar ${isGhostStatus(job.status) ? "is-ghost" : ""}`}
                        style={{ background: crew?.color || "#7a8f86" }}
                        title={
                          job.kind === "assessment" ? "Assessment" : job.title
                        }
                      >
                        {job.kind === "assessment" ? "Assessment" : job.title}
                      </span>
                    );
                  })}
                  {jobs.length > 3 ? (
                    <span className="month-more">+{jobs.length - 3} more</span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      <p className="schedule-footnote">
        Status:{" "}
        {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[])
          .map((key) => STATUS_LABELS[key])
          .join(" · ")}
        . Customers from <Link href="/customers">Customers</Link>; techs from{" "}
        <Link href="/team">Team</Link>.
      </p>

      {reorderOpen ? (
        <ReorderSheet
          date={focusDate}
          jobs={reorderJobs ?? dayJobs}
          labelFor={labelFor}
          crew={
            reorderCrewId
              ? crewById.get(reorderCrewId) || null
              : crewId
                ? crewById.get(crewId) || null
                : null
          }
          onClose={() => {
            setReorderOpen(false);
            setReorderJobs(null);
            setReorderCrewId(null);
          }}
        />
      ) : null}
      {addStopOpen ? (
        <AddStopSheet
          date={focusDate}
          crewId={addStopCrewId}
          assigneeId={addStopAssigneeId}
          laneLabel={
            addStopCrewId
              ? crewById.get(addStopCrewId)?.name || null
              : addStopAssigneeId
                ? memberById.get(addStopAssigneeId)?.fullName || null
                : null
          }
          onClose={() => {
            setAddStopOpen(false);
            setAddStopCrewId(null);
            setAddStopAssigneeId(null);
          }}
        />
      ) : null}
      {dispatchOpen ? (
        <DispatchModal
          onClose={() => setDispatchOpen(false)}
          onNewJob={() => {
            setDispatchOpen(false);
            openIntent(focusDate);
          }}
        />
      ) : null}
      {intentOpen ? (
        <IntentChooser
          date={intentDate}
          onClose={() => setIntentOpen(false)}
        />
      ) : null}
    </div>
  );
}

function statusToneClass(job: Job): string {
  if (isGhostStatus(job.status)) return "is-ghost";
  if (job.status === "done") return "is-done";
  if (
    job.status === "en_route" ||
    job.status === "in_progress" ||
    job.status === "paused"
  ) {
    return "is-live";
  }
  return "is-sched";
}
