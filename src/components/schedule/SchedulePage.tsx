"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCan } from "@/components/auth/RoleGate";
import {
  isMessagingNotApproved,
  MESSAGING_NOT_APPROVED_MESSAGE,
} from "@/lib/notify/messaging-approval";
import { AddStopSheet } from "@/components/schedule/AddStopSheet";
import { AssignSheet } from "@/components/schedule/AssignSheet";
import { DayMap, mapEngineHint, pinsFromJobs } from "@/components/schedule/DayMap";
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { DispatchShell } from "@/components/schedule/DispatchShell";
import { IntentChooser } from "@/components/schedule/IntentChooser";
import { EnRouteEtaTracker } from "@/components/schedule/EnRouteEtaTracker";
import { JobCard } from "@/components/schedule/JobCard";
import { MonthCalendar } from "@/components/schedule/MonthCalendar";
import { ReorderSheet } from "@/components/schedule/ReorderSheet";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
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
import {
  createOrOpenInvoiceForJob,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  readyToInvoiceSummary,
  subscribeInvoices,
} from "@/lib/invoices";
import { shouldAutoInvoiceOnComplete } from "@/lib/recurring";
import {
  STATUS_LABELS,
  addDaysIso,
  addMonthsIso,
  completeVisit,
  daySummary,
  filterJobs,
  formatDayHeading,
  formatMonthHeading,
  formatTime,
  formatWeekRange,
  isGhostStatus,
  jobsByCrew,
  markEnRoute,
  monthMatrix,
  moveJobInLane,
  pauseVisit,
  plannedFinishTime,
  removeJobFromRoute,
  resumeVisit,
  startVisit,
  todayIsoDate,
  weekDates,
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
  soloFieldTechs,
  subscribeTeam,
} from "@/lib/team";
import {
  doubleBookedIds,
  techColorValue,
} from "@/lib/schedule-blocks";

function parseView(raw: string | null): ScheduleView {
  if (raw === "week" || raw === "month" || raw === "day" || raw === "dispatch") {
    return raw;
  }
  return "day";
}

function pulseHeadline(counts: {
  total: number;
  live: number;
  done: number;
  unassigned: number;
}): string {
  if (counts.total === 0) return "Clear board today.";
  if (counts.live > 0) {
    return `${counts.live} live · ${counts.total - counts.done} still open.`;
  }
  if (counts.unassigned > 0) {
    return `${counts.unassigned} need a crew.`;
  }
  if (counts.done === counts.total) return "Every stop is done.";
  return `${counts.total - counts.done} left on the board.`;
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

export function SchedulePage({ viewTabs }: { viewTabs?: ReactNode } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const boardPath = "/jobs";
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
  const canCompleteInvoice = useCan("action.completeVisitInvoice");
  const canDispatch = useCan("nav.dispatch");
  const canInvoice = useCan("nav.invoices");
  const invoices = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );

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
  const [notifyMessage, setNotifyMessage] = useState<string | null>(null);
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
  const [assignJobId, setAssignJobId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    setViewState(urlView);
  }, [urlView]);

  useEffect(() => {
    if (urlDate && /^\d{4}-\d{2}-\d{2}$/.test(urlDate)) {
      setFocusDateState(urlDate);
    }
  }, [urlDate]);

  function showEnRouteNotify(
    result: { ok: boolean; reason?: string } | null,
  ) {
    if (result && !result.ok && isMessagingNotApproved(result.reason)) {
      setNotifyMessage(MESSAGING_NOT_APPROVED_MESSAGE);
      window.setTimeout(() => setNotifyMessage(null), 6000);
    }
  }

  function syncUrl(nextView: ScheduleView, nextDate: string, nextQuery = query) {
    const params = new URLSearchParams();
    params.set("view", nextView);
    params.set("date", nextDate);
    if (nextQuery.trim()) params.set("search", nextQuery.trim());
    router.replace(`${boardPath}?${params.toString()}`, { scroll: false });
  }

  function setView(next: ScheduleView) {
    setViewState(next);
    syncUrl(next, focusDate);
  }

  function setFocusDate(next: string | ((prev: string) => string)) {
    const value = typeof next === "function" ? next(focusDate) : next;
    setFocusDateState(value);
    syncUrl(view, value);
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
    if (
      job.kind === "job" &&
      job.customerId &&
      canCompleteInvoice &&
      shouldAutoInvoiceOnComplete(job)
    ) {
      void createOrOpenInvoiceForJob(job.id).then((result) => {
        if (result.ok) router.push(`/invoices/${result.invoice.id}`);
        else if (result.reason) window.alert(`Visit completed — ${result.reason}`);
      });
      return;
    }
    // Assessments / missing customer / manual billing / tech role — stay on board.
  }

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );
  const crewById = useMemo(
    () => new Map(team.crews.map((c) => [c.id, c])),
    [team.crews],
  );
  const memberIds = useMemo(
    () => team.members.map((member) => member.id),
    [team.members],
  );
  const memberById = useMemo(
    () => new Map(team.members.map((m) => [m.id, m])),
    [team.members],
  );

  const week = useMemo(() => weekDates(focusDate), [focusDate]);
  const month = useMemo(() => monthMatrix(focusDate), [focusDate]);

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
  const bookedIds = useMemo(() => doubleBookedIds(dayJobs), [dayJobs]);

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
  const pulse = useMemo(() => {
    const live = summary.live + summary.enRoute;
    return {
      total: summary.total,
      live,
      done: summary.done,
      unassigned: summary.unassigned,
    };
  }, [summary]);
  const headline = pulseHeadline(pulse);
  const readyInvoice = useMemo(
    () => readyToInvoiceSummary(invoices.invoices, customers.customers),
    [invoices.invoices, customers.customers],
  );
  const assignDayJobs = useMemo(
    () =>
      filterJobs(schedule.jobs, {
        date: focusDate,
        customers: customers.customers,
        showCancelledRescheduled: false,
      }),
    [schedule.jobs, focusDate, customers.customers],
  );
  const assignJob = assignJobId
    ? assignDayJobs.find((job) => job.id === assignJobId) ||
      dayJobs.find((job) => job.id === assignJobId) ||
      null
    : null;
  const solos = useMemo(
    () => soloFieldTechs(team.members, team.crews),
    [team.members, team.crews],
  );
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
    <div className={`profile-page settings-page schedule-page${hydrated ? " is-ready" : ""}`}>
      {notifyMessage ? (
        <p className="lane-conflict-banner" role="status">
          {notifyMessage}
        </p>
      ) : null}
      <section className="hero-band schedule-page-header">
        <div className="schedule-page-heading">
          <h1 className="page-title">Jobs</h1>
          <p className="page-summary">{headline}</p>
        </div>
        {pathname === "/jobs" ? null : (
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
                    : "Dispatch board"}
            </button>
          ))}
        </div>
        )}
        <div className="hero-actions">
          {canCreateJobs ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openIntent(focusDate)}
            >
              New job
            </button>
          ) : (
            <span className="edit-pill">Field view · assigned jobs</span>
          )}
        </div>
      </section>

      {viewTabs}

      <div className="home-pulse schedule-day-pulse" aria-label="Today's dispatch pulse">
        <div className="home-pulse-meters">
          <div className="home-meter">
            <span className="home-meter-value">{pulse.total}</span>
            <span className="home-meter-label">Today</span>
          </div>
          <div className="home-meter is-live">
            <span className="home-meter-value">{pulse.live}</span>
            <span className="home-meter-label">Live</span>
          </div>
          <div className="home-meter">
            <span className="home-meter-value">{pulse.done}</span>
            <span className="home-meter-label">Done</span>
          </div>
          <div className="home-meter is-warn">
            <span className="home-meter-value">{pulse.unassigned}</span>
            <span className="home-meter-label">Unassigned</span>
          </div>
        </div>
      </div>

      {canInvoice && readyInvoice.draftCount > 0 ? (
        <Link href="/invoices/batch" className="home-ready-invoice panel">
          <div>
            <p className="section-kicker">Ready to Invoice</p>
            <p className="home-ready-total">
              {formatMoney(readyInvoice.totalCents)}
              <span>
                · {readyInvoice.draftCount} draft
                {readyInvoice.draftCount === 1 ? "" : "s"} ·{" "}
                {readyInvoice.customerCount} customer
                {readyInvoice.customerCount === 1 ? "" : "s"}
              </span>
            </p>
          </div>
          <span className="btn btn-primary btn-tiny">Review and send</span>
        </Link>
      ) : null}

      <div className="panel settings-panel schedule-toolbar">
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

        <div className="schedule-filter-toggle">
          <button
            type="button"
            className={`btn btn-ghost btn-tiny${filtersOpen || filters.length > 0 ? " is-selected" : ""}`}
            aria-expanded={filtersOpen || filters.length > 0}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            Filters{filters.length > 0 ? ` · ${filters.length}` : ""}
          </button>
        </div>
        {filtersOpen || filters.length > 0 ? (
          <div className="field schedule-filter-chips">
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
        ) : null}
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
                Assign, mark en route, and reorder each crew from the day board.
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
                          techColor={techColorValue(job.assigneeId, memberIds)}
                          doubleBooked={bookedIds.has(job.id)}
                          onAssign={
                            canDispatch &&
                            !isGhostStatus(job.status) &&
                            job.status !== "done"
                              ? () => setAssignJobId(job.id)
                              : undefined
                          }
                          onEnRoute={
                            canRunLoop
                              ? () => markEnRoute(job.id, showEnRouteNotify)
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
                    techColor={techColorValue(job.assigneeId, memberIds)}
                    doubleBooked={bookedIds.has(job.id)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {view === "week" ? (
        <WeekCalendar
          week={week}
          jobs={weekJobs}
          memberById={memberById}
          memberIds={memberIds}
          siteFor={(job) => {
            const customer = job.customerId
              ? customerById.get(job.customerId)
              : undefined;
            const site = customer?.sites.find((item) => item.id === job.siteId);
            return site?.name || job.address || "No site";
          }}
          labelFor={labelFor}
          canEdit={canCreateJobs}
          onOpenDay={(date) => {
            setFocusDate(date);
            setView("day");
          }}
          onAddJob={(date) => openIntent(date)}
        />
      ) : null}

      {view === "month" ? (
        <MonthCalendar
          focusDate={focusDate}
          jobs={monthJobs}
          memberIds={memberIds}
          labelFor={labelFor}
          canEdit={canCreateJobs}
          onOpenDay={(date) => {
            setFocusDate(date);
            setView("day");
          }}
          onAddJob={(date) => openIntent(date)}
        />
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
      {assignJob ? (
        <AssignSheet
          date={focusDate}
          jobs={[assignJob]}
          dayJobs={assignDayJobs}
          crews={team.crews}
          soloTechs={solos}
          crewMembers={activeMembers}
          onClose={() => setAssignJobId(null)}
          onAssigned={() => setAssignJobId(null)}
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
