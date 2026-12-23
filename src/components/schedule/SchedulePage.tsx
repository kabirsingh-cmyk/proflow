"use client";

import Link from "next/link";
import {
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
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { DispatchShell } from "@/components/schedule/DispatchShell";
import { IntentChooser } from "@/components/schedule/IntentChooser";
import { EnRouteEtaTracker } from "@/components/schedule/EnRouteEtaTracker";
import { JobRightNav } from "@/components/schedule/JobRightNav";
import { JobsBoardList } from "@/components/schedule/JobsBoardList";
import { MonthCalendar } from "@/components/schedule/MonthCalendar";
import { ResourceDayCalendar } from "@/components/schedule/ResourceDayCalendar";
import { ResourceWeekCalendar } from "@/components/schedule/ResourceWeekCalendar";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  boardDropKeepsAssignment,
  schedulerRowIdForJob,
  schedulerRows,
} from "@/lib/jobs-calendar";
import { boardStatusRoute } from "@/lib/jobs-board-status";
import {
  attachedChecklistsReady,
  requiredChecklistBlockers,
} from "@/lib/checklists";
import { shouldAutoInvoiceOnComplete } from "@/lib/recurring";
import { canRescheduleVisit } from "@/lib/week-grid-dnd";
import {
  createOrOpenInvoiceForJob,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  readyToInvoiceSummary,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  STATUS_LABELS,
  addDaysIso,
  addMonthsIso,
  cancelThisVisit,
  completeVisit,
  daySummary,
  dispatchJobs,
  filterJobs,
  formatDayHeading,
  formatMonthHeading,
  formatWeekRange,
  isGhostStatus,
  markEnRoute,
  monthMatrix,
  pauseVisit,
  rescheduleJobToSlot,
  resizeJobWindow,
  resumeVisit,
  setJobStatus,
  startVisit,
  todayIsoDate,
  weekDates,
  type Job,
  type JobStatus,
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
  const canCompleteInvoice = useCan("action.completeVisitInvoice");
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
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [intentOpen, setIntentOpen] = useState(false);
  const [intentDate, setIntentDate] = useState<string | undefined>(undefined);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [syncedUrlView, setSyncedUrlView] = useState(urlView);
  const [syncedUrlDate, setSyncedUrlDate] = useState(urlDate);

  if (urlView !== syncedUrlView) {
    setSyncedUrlView(urlView);
    setViewState(urlView);
  }

  if (urlDate !== syncedUrlDate) {
    setSyncedUrlDate(urlDate);
    if (urlDate && /^\d{4}-\d{2}-\d{2}$/.test(urlDate)) {
      setFocusDateState(urlDate);
    }
  }

  function syncUrl(
    nextView: ScheduleView,
    nextDate: string,
    nextQuery = query,
    nextJob = searchParams.get("job"),
  ) {
    const params = new URLSearchParams();
    params.set("view", nextView);
    params.set("date", nextDate);
    if (nextQuery.trim()) params.set("search", nextQuery.trim());
    if (nextJob) params.set("job", nextJob);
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
  const solos = useMemo(
    () => soloFieldTechs(team.members, team.crews),
    [team.members, team.crews],
  );
  const soloIds = useMemo(() => new Set(solos.map((member) => member.id)), [solos]);
  const calendarRows = useMemo(
    () => schedulerRows(team.crews, solos),
    [team.crews, solos],
  );
  const selectedJobId = searchParams.get("job");
  const selectedJob = selectedJobId
    ? schedule.jobs.find((job) => job.id === selectedJobId) || null
    : null;
  const [boardToast, setBoardToast] = useState<string | null>(null);

  function flashBoard(message: string) {
    setBoardToast(message);
    window.setTimeout(() => setBoardToast(null), 2200);
  }

  function openJobNav(jobId: string) {
    syncUrl(view, focusDate, query, jobId);
  }

  function closeJobNav() {
    syncUrl(view, focusDate, query, null);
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
    }
  }

  function changeJobStatus(jobId: string, status: JobStatus) {
    const job = schedule.jobs.find((item) => item.id === jobId);
    if (!job) return;
    const route = boardStatusRoute(job.status, status);
    if (route.kind === "noop") return;
    if (route.kind === "complete") {
      completeFromBoard(job);
      return;
    }
    if (route.kind === "en_route") {
      markEnRoute(job.id, (result) => {
        if (result && !result.ok && isMessagingNotApproved(result.reason)) {
          setBoardToast(MESSAGING_NOT_APPROVED_MESSAGE);
          window.setTimeout(() => setBoardToast(null), 6000);
        }
      });
      return;
    }
    if (route.kind === "start") {
      startVisit(job.id);
      return;
    }
    if (route.kind === "resume") {
      resumeVisit(job.id);
      return;
    }
    if (route.kind === "pause") {
      pauseVisit(job.id);
      return;
    }
    if (route.kind === "cancel") {
      cancelThisVisit(job.id);
      return;
    }
    setJobStatus(job.id, route.status);
  }

  function assignJobToRow(job: Job, rowId: string, date: string) {
    if (rowId === "unassigned") {
      dispatchJobs([job.id], { date, mode: "unassign" });
      return;
    }
    if (rowId.startsWith("crew-") || team.crews.some((crew) => crew.id === rowId)) {
      const crew = team.crews.find((item) => item.id === rowId);
      const keepAssignee =
        job.assigneeId && crew?.memberIds.includes(job.assigneeId)
          ? job.assigneeId
          : crew?.memberIds[0] || null;
      dispatchJobs([job.id], {
        date,
        mode: "crew",
        crewId: rowId,
        assigneeId: keepAssignee,
      });
      return;
    }
    dispatchJobs([job.id], { date, mode: "solo", assigneeId: rowId });
  }

  function dropJobOnDay(jobId: string, target: { rowId: string; hour: number }) {
    const job = schedule.jobs.find((item) => item.id === jobId);
    if (!job) return;
    if (!canCreateJobs || !canRescheduleVisit(job)) {
      flashBoard("Live, finished, or cancelled visits stay put.");
      return;
    }
    const currentRow = schedulerRowIdForJob(job, soloIds, team.crews);
    if (!boardDropKeepsAssignment(currentRow, target.rowId)) {
      assignJobToRow(job, target.rowId, focusDate);
    }
    const startTime = `${String(target.hour).padStart(2, "0")}:00`;
    const moved = rescheduleJobToSlot(jobId, focusDate, startTime);
    if (!moved.ok) flashBoard(moved.reason);
  }

  function dropJobOnWeek(
    jobId: string,
    target: { rowId: string; date: string },
  ) {
    const job = schedule.jobs.find((item) => item.id === jobId);
    if (!job) return;
    if (!canCreateJobs || !canRescheduleVisit(job)) {
      flashBoard("Live, finished, or cancelled visits stay put.");
      return;
    }
    const currentRow = schedulerRowIdForJob(job, soloIds, team.crews);
    if (!boardDropKeepsAssignment(currentRow, target.rowId)) {
      assignJobToRow(job, target.rowId, target.date);
    }
    const moved = rescheduleJobToSlot(jobId, target.date, job.startTime || "08:00");
    if (!moved.ok) flashBoard(moved.reason);
  }

  function resizeDayJob(
    jobId: string,
    startTime: string,
    durationMinutes: number,
  ) {
    const result = resizeJobWindow(jobId, startTime, durationMinutes);
    if (!result.ok) flashBoard(result.reason);
  }

  function customerNameFor(job: Job) {
    if (!job.customerId) return "—";
    const customer = customerById.get(job.customerId);
    return customer ? displayName(customer) : "—";
  }

  function siteTextFor(job: Job) {
    const customer = job.customerId ? customerById.get(job.customerId) : undefined;
    const site = customer?.sites.find((item) => item.id === job.siteId);
    return site ? siteLabel(site) : job.address || "—";
  }

  function crewLabelFor(job: Job) {
    if (job.crewId) return crewById.get(job.crewId)?.name || "Crew";
    if (job.assigneeId) {
      return memberById.get(job.assigneeId)?.fullName || "Solo tech";
    }
    return "Unassigned";
  }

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
    <div className={`profile-page settings-page schedule-page${hydrated ? " is-ready" : ""}${selectedJob && (view === "day" || view === "week" || view === "month") ? " has-job-nav" : ""}`}>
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
          <ResourceDayCalendar
            jobs={dayJobs.filter((job) => !isGhostStatus(job.status) || showCancelled)}
            rows={calendarRows}
            soloIds={soloIds}
            crews={team.crews}
            memberIds={memberIds}
            labelFor={labelFor}
            canEdit={canCreateJobs}
            onOpenJob={openJobNav}
            onDropJob={dropJobOnDay}
            onResizeJob={resizeDayJob}
          />
          <JobsBoardList
            jobs={dayJobs}
            selectedId={selectedJobId}
            customerFor={customerNameFor}
            siteFor={siteTextFor}
            crewFor={crewLabelFor}
            canEdit={canCreateJobs}
            onOpenJob={openJobNav}
            onStatusChange={changeJobStatus}
          />
        </>
      ) : null}

      {view === "week" ? (
        <>
          <ResourceWeekCalendar
            week={week}
            jobs={weekJobs}
            rows={calendarRows}
            soloIds={soloIds}
            crews={team.crews}
            memberIds={memberIds}
            canEdit={canCreateJobs}
            onOpenJob={openJobNav}
            onDropJob={dropJobOnWeek}
          />
          <JobsBoardList
            jobs={weekJobs}
            selectedId={selectedJobId}
            customerFor={customerNameFor}
            siteFor={siteTextFor}
            crewFor={crewLabelFor}
            canEdit={canCreateJobs}
            onOpenJob={openJobNav}
            onStatusChange={changeJobStatus}
          />
        </>
      ) : null}

      {view === "month" ? (
        <>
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
            onOpenJob={openJobNav}
          />
          <JobsBoardList
            jobs={monthJobs}
            selectedId={selectedJobId}
            customerFor={customerNameFor}
            siteFor={siteTextFor}
            crewFor={crewLabelFor}
            canEdit={canCreateJobs}
            onOpenJob={openJobNav}
            onStatusChange={changeJobStatus}
          />
        </>
      ) : null}

      {selectedJob && (view === "day" || view === "week" || view === "month") ? (
        <JobRightNav
          job={selectedJob}
          customerName={customerNameFor(selectedJob)}
          siteText={siteTextFor(selectedJob)}
          assignedLabel={crewLabelFor(selectedJob)}
          canEdit={canCreateJobs}
          onClose={closeJobNav}
          onStatusChange={changeJobStatus}
        />
      ) : null}

      {boardToast ? (
        <p className="month-toast" role="status">
          {boardToast}
        </p>
      ) : null}

      <p className="schedule-footnote">
        Status:{" "}
        {(Object.keys(STATUS_LABELS) as (keyof typeof STATUS_LABELS)[])
          .map((key) => STATUS_LABELS[key])
          .join(" · ")}
        . Customers from <Link href="/customers">Customers</Link>; techs from{" "}
        <Link href="/team">Team</Link>.
      </p>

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
