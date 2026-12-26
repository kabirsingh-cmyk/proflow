"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan, useMembershipRole } from "@/components/auth/RoleGate";
import { ClickableRow } from "@/components/ClickableRow";
import {
  approveAllSubmitted,
  approveTimesheet,
  downloadPayPeriodCsv,
  ensureTimesheetsHydrated,
  refreshTimesheetsFromRemote,
  entriesInPayPeriod,
  filterEntries,
  formatHoursMinutes,
  formatMoney,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  getTimesheetsSyncError,
  jobLabel,
  laborCostHeldForEntry,
  linkedTeamMemberId,
  lockApprovedInPeriod,
  lockTimesheet,
  memberLabel,
  overlayLiveDuration,
  payPeriodContaining,
  reopenTimesheet,
  rollupPayPeriodByMember,
  shiftPayPeriod,
  statusLabel,
  submitTimesheet,
  subscribeTimesheets,
  todayIsoDate,
  upsertManualEntry,
  visibleEntriesForRole,
  openVisitClocksWithoutTimesheet,
  visitTimesheetReviewReady,
  visitTimerIsRunning,
  WEEKLY_OT_THRESHOLD_HOURS,
  withLiveDurations,
  type PayPeriod,
  type TimesheetEntry,
  type TimesheetStatus,
} from "@/lib/timesheets";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
} from "@/lib/team";
import { isFieldTech } from "@/lib/permissions";
import {
  formatDayHeading,
  formatWallTimeIso,
  getJob,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
  weekDates,
} from "@/lib/schedule";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { parseTimesheetTab, timesheetTabsForRole } from "@/lib/time-page";

type ViewId = "week" | "day";

function shiftIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

function shortWeekday(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

function roundedHoursMs(entries: TimesheetEntry[]): number {
  const hours = entries.reduce((sum, entry) => sum + (entry.hours || 0), 0);
  return Math.round(hours * 3_600_000);
}

function roundedEntryMs(entry: TimesheetEntry): number {
  return Math.round((entry.hours || 0) * 3_600_000);
}

function entryDescription(entry: TimesheetEntry): { title: string; meta: string } {
  if (entry.jobId) {
    const job = getJob(entry.jobId);
    const running = visitTimerIsRunning(entry);
    const paused = job?.status === "paused";
    const title = job?.title || jobLabel(entry.jobId);
    const place = job?.service || "Visit";
    const state = running ? "Running" : paused ? "Paused" : "Visit";
    return {
      title: running
        ? `Working · ${title}`
        : paused
          ? `Paused · ${title}`
          : title,
      meta: `${place} · ${state}`,
    };
  }
  return { title: entry.notes || "Manual time", meta: "Manual" };
}

function displayStatus(entry: TimesheetEntry): string {
  const base = statusLabel(entry.status);
  if (visitTimerIsRunning(entry)) return `${base} · Running`;
  const job = entry.jobId ? getJob(entry.jobId) : null;
  if (job?.status === "paused" && entry.status === "draft") return "Draft · Paused";
  return base;
}

export function TimesheetsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const role = useMembershipRole();
  const canApprove = useCan("action.approveTimesheets");
  const canViewMargins = useCan("action.viewJobMargins");
  const canViewPayRates = useCan("action.editPayRates");
  const fieldTech = isFieldTech(role);
  const allowedTabs = timesheetTabsForRole(role);
  const tab = parseTimesheetTab(searchParams.get("tab"), allowedTabs);

  const state = useSyncExternalStore(
    subscribeTimesheets,
    getTimesheetsSnapshot,
    getServerTimesheetsSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const [query, setQuery] = useState("");
  const [memberFilter, setMemberFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TimesheetStatus | "all">(
    "all",
  );
  const [view, setView] = useState<ViewId>(fieldTech ? "day" : "week");
  const [selectedDate, setSelectedDate] = useState(() => todayIsoDate());
  const [period, setPeriod] = useState<PayPeriod>(() =>
    payPeriodContaining(todayIsoDate()),
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualHours, setManualHours] = useState("1");
  const [manualDate, setManualDate] = useState(() => todayIsoDate());
  const [manualMemberId, setManualMemberId] = useState("");
  const [manualNotes, setManualNotes] = useState("");

  const linkedMemberId = useMemo(() => {
    void workspace.userId;
    void team.members;
    return linkedTeamMemberId();
  }, [workspace.userId, team.members]);

  const effectiveManualMemberId =
    fieldTech && linkedMemberId ? linkedMemberId : manualMemberId;

  useEffect(() => {
    void ensureTimesheetsHydrated();
    const refresh = () => {
      void refreshTimesheetsFromRemote();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const current = searchParams.get("tab");
    if (current === "jobs") {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      params.set("tab", "margins");
      router.replace(`/?${params.toString()}`, { scroll: false });
      return;
    }
    if (tab === "period") return;
    if (current == null || current === "timesheets" || current === "period") {
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tab");
    const queryString = params.toString();
    router.replace(queryString ? `/timesheets?${queryString}` : "/timesheets", {
      scroll: false,
    });
  }, [router, searchParams, tab]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  function selectTab(next: "timesheets" | "period") {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "timesheets") params.delete("tab");
    else params.set("tab", "period");
    const queryString = params.toString();
    router.replace(queryString ? `/timesheets?${queryString}` : "/timesheets", {
      scroll: false,
    });
  }

  const roleScoped = useMemo(
    () =>
      visibleEntriesForRole(state.entries, {
        role,
        memberId: linkedMemberId,
      }),
    [state.entries, role, linkedMemberId],
  );

  const liveScoped = useMemo(() => {
    void schedule;
    void nowMs;
    return withLiveDurations(roleScoped, nowMs);
  }, [roleScoped, schedule, nowMs]);

  const runningEntries = useMemo(
    () => liveScoped.filter((entry) => visitTimerIsRunning(entry)),
    [liveScoped],
  );

  useEffect(() => {
    if (runningEntries.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningEntries.length]);

  const week = useMemo(
    () => payPeriodContaining(selectedDate),
    [selectedDate],
  );
  const weekDays = useMemo(() => weekDates(selectedDate), [selectedDate]);

  const filtered = useMemo(
    () =>
      filterEntries(liveScoped, {
        query,
        memberId: fieldTech ? "all" : memberFilter,
        status: statusFilter,
      }),
    [liveScoped, query, memberFilter, statusFilter, fieldTech],
  );

  const dayEntries = useMemo(
    () => filtered.filter((entry) => entry.workDate === selectedDate),
    [filtered, selectedDate],
  );
  const weekEntries = useMemo(
    () =>
      filtered.filter(
        (entry) => entry.workDate >= week.start && entry.workDate <= week.end,
      ),
    [filtered, week.start, week.end],
  );

  const visibleEntries = view === "day" ? dayEntries : weekEntries;
  const runningVisible = visibleEntries.filter((entry) =>
    visitTimerIsRunning(entry),
  );
  const draftCount = visibleEntries.filter((entry) => entry.status === "draft")
    .length;
  const readyCount = visibleEntries.filter(
    (entry) => entry.status === "draft" && visitTimesheetReviewReady(entry),
  ).length;

  const periodEntries = useMemo(
    () => entriesInPayPeriod(liveScoped, period),
    [liveScoped, period],
  );
  const periodRollups = useMemo(
    () => rollupPayPeriodByMember(liveScoped, period),
    [liveScoped, period],
  );
  const periodTotals = useMemo(() => {
    return periodRollups.reduce(
      (acc, row) => ({
        hours: acc.hours + row.totalHours,
        regular: acc.regular + row.regularHours,
        ot: acc.ot + row.otHours,
        cost: acc.cost + row.totalCostCents,
        billable: acc.billable + row.billableLaborCents,
      }),
      { hours: 0, regular: 0, ot: 0, cost: 0, billable: 0 },
    );
  }, [periodRollups]);
  const periodRunning = periodEntries.filter((entry) =>
    visitTimerIsRunning(entry),
  ).length;

  const activeMembers = useMemo(
    () =>
      team.members
        .filter((m) => m.status === "active" || m.status === "pending")
        .sort((a, b) =>
          memberDisplayName(a).localeCompare(memberDisplayName(b)),
        ),
    [team.members],
  );

  const weekGroups = useMemo(() => {
    const byMember = new Map<string, TimesheetEntry[]>();
    for (const entry of weekEntries) {
      const key = entry.memberId || "__unassigned__";
      const list = byMember.get(key) ?? [];
      list.push(entry);
      byMember.set(key, list);
    }
    return Array.from(byMember.entries())
      .map(([key, entries]) => ({
        memberId: key === "__unassigned__" ? null : key,
        memberName: memberLabel(key === "__unassigned__" ? null : key),
        entries: entries.sort(
          (a, b) =>
            a.workDate.localeCompare(b.workDate) ||
            (a.startedAt || "").localeCompare(b.startedAt || ""),
        ),
      }))
      .sort((a, b) => a.memberName.localeCompare(b.memberName));
  }, [weekEntries]);

  const syncError = hydrated ? getTimesheetsSyncError() : null;

  function blockedUntilComplete(entry: TimesheetEntry): boolean {
    return !visitTimesheetReviewReady(entry);
  }

  async function onSubmit(entry: TimesheetEntry) {
    if (blockedUntilComplete(entry)) {
      flash("Complete the visit before submitting.");
      return;
    }
    if (!(await submitTimesheet(entry.id))) {
      flash(getTimesheetsSyncError() || "Could not submit — drafts only, and only your own time.");
      return;
    }
    flash(`Submitted ${formatHoursMinutes(entry.durationMs)} for review.`);
  }

  async function onApprove(entry: TimesheetEntry) {
    if (blockedUntilComplete(entry)) {
      flash("Complete the visit before approving.");
      return;
    }
    if (!(await approveTimesheet(entry.id))) {
      flash(getTimesheetsSyncError() || "Could not approve.");
      return;
    }
    flash(
      `Approved ${formatHoursMinutes(entry.durationMs)} for ${memberLabel(entry.memberId)}.`,
    );
  }

  async function onLock(entry: TimesheetEntry) {
    if (blockedUntilComplete(entry)) {
      flash("Complete the visit before locking.");
      return;
    }
    if (!(await lockTimesheet(entry.id))) {
      flash(getTimesheetsSyncError() || "Could not lock.");
      return;
    }
    flash("Entry locked for payroll prep.");
  }

  function onReopen(entry: TimesheetEntry) {
    if (!reopenTimesheet(entry.id)) {
      flash("Could not reopen.");
      return;
    }
    flash("Sent back to draft.");
  }

  async function onApproveAllSubmitted() {
    const ids = periodEntries
      .filter((entry) => entry.status === "submitted")
      .map((entry) => entry.id);
    let result: Awaited<ReturnType<typeof approveAllSubmitted>>;
    try {
      result = await approveAllSubmitted(ids);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not approve.");
      return;
    }
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    flash(
      `Approved ${result.count} submitted ${result.count === 1 ? "entry" : "entries"}.`,
    );
  }

  async function onLockPeriod() {
    let result: Awaited<ReturnType<typeof lockApprovedInPeriod>>;
    try {
      result = await lockApprovedInPeriod(period);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not lock.");
      return;
    }
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    flash(
      `Locked ${result.count} approved ${result.count === 1 ? "entry" : "entries"} in period.`,
    );
  }

  function onExportCsv() {
    downloadPayPeriodCsv(roleScoped, period, {
      includeCostRates: canViewPayRates,
    });
    flash("Downloaded pay-period CSV.");
  }

  function onAddManual(e: React.FormEvent) {
    e.preventDefault();
    const hours = Number(manualHours);
    const memberId = fieldTech
      ? linkedMemberId
      : effectiveManualMemberId || null;
    if (fieldTech && !memberId) {
      flash("Link your roster row (accept invite) before adding time.");
      return;
    }
    const result = upsertManualEntry({
      workDate: manualDate,
      hours,
      memberId,
      notes: manualNotes,
    });
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    setManualOpen(false);
    setManualHours("1");
    setManualNotes("");
    flash(`Added ${formatHoursMinutes(result.entry.durationMs)} manual time.`);
  }

  function rowActions(entry: TimesheetEntry) {
    const waiting = !visitTimesheetReviewReady(entry);
    return (
      <td className="timesheets-row-actions">
        {entry.status === "draft" && (fieldTech || canApprove) ? (
          waiting ? (
            <span className="timesheets-muted">Submit after complete</span>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => onSubmit(entry)}
            >
              Submit
            </button>
          )
        ) : null}
        {canApprove &&
        (entry.status === "draft" || entry.status === "submitted") ? (
          waiting ? (
            <span className="timesheets-muted">Approve after complete</span>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => onApprove(entry)}
            >
              Approve
            </button>
          )
        ) : null}
        {canApprove && entry.status === "submitted" ? (
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={() => onReopen(entry)}
          >
            Reopen
          </button>
        ) : null}
        {canApprove && entry.status === "approved" ? (
          waiting ? (
            <span className="timesheets-muted">Lock after complete</span>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => onLock(entry)}
            >
              Lock
            </button>
          )
        ) : null}
      </td>
    );
  }

  if (allowedTabs.length === 0) return null;

  return (
    <div className="profile-page settings-page timesheets-page">
      <header className="page-hero timesheets-hero">
        <div>
          <p className="section-kicker">{fieldTech ? "Workspace" : "Ops"}</p>
          <h1 className="page-title">
            {tab === "period" ? "Pay period" : "Timesheets"}
          </h1>
          <p className="page-lede">
            {tab === "period"
              ? "Monday–Sunday review, regular and overtime, then lock and CSV."
              : view === "week"
                ? "This week's visit hours, including clocks that are still running."
                : `${formatDayHeading(selectedDate)} visit rows, with start, end, and duration.`}
          </p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setManualOpen((v) => !v)}
          >
            {manualOpen ? "Close" : "Add entry"}
          </button>
          <Link href="/jobs?view=day" className="btn btn-primary">
            Open schedule
          </Link>
        </div>
      </header>

      <div className="checklists-tabs timesheets-tabs" role="tablist" aria-label="Timesheets">
        {allowedTabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`chip${tab === value ? " is-active" : ""}`}
            onClick={() => selectTab(value)}
          >
            {value === "period" ? "Pay period" : "Timesheets"}
          </button>
        ))}
      </div>

      {syncError ? (
        <p className="timesheets-sync-error" role="status">
          Sync: {syncError}
        </p>
      ) : null}

      {tab === "timesheets" && runningVisible.length > 0 ? (
        <p className="timesheets-running-banner" role="status">
          {runningVisible.length === 1
            ? `${memberLabel(runningVisible[0].memberId)}'s visit timer is still running. ${canApprove ? "Submit and approve wait" : "Submit waits"} until the visit is completed.`
            : `${runningVisible.length} visit timers are still running. ${canApprove ? "Submit and approve wait" : "Submit waits"} until the visit is completed.`}
        </p>
      ) : null}

      {tab === "timesheets" && canApprove && openVisitClocksWithoutTimesheet().length > 0 ? (
        <p className="timesheets-running-banner" role="status">
          {openVisitClocksWithoutTimesheet().length === 1
            ? "1 visit clock was already open and has no timesheet row yet. Review it on the job. It is not saved until the visit is paused, completed, or cancelled."
            : `${openVisitClocksWithoutTimesheet().length} visit clocks were already open and have no timesheet rows yet. Review them on the jobs. They are not saved until each visit is paused, completed, or cancelled.`}
        </p>
      ) : null}

      {tab === "timesheets" ? (
        <section className="panel timesheets-summary-panel">
          <div className="summary-grid timesheets-summary-grid">
            <div>
              <p className="field-label">
                {view === "day" ? "This day" : "This week"}
              </p>
              <p className="summary-value timesheets-stat-pulse">
                {hydrated
                  ? formatHoursMinutes(roundedHoursMs(visibleEntries))
                  : "—"}
              </p>
              <p className="job-cost-sub">Includes live clock</p>
            </div>
            <div>
              <p className="field-label">Running</p>
              <p className="summary-value">
                {hydrated
                  ? formatHoursMinutes(roundedHoursMs(runningVisible))
                  : "—"}
              </p>
              <p className="job-cost-sub">
                {runningVisible.length === 1
                  ? entryDescription(runningVisible[0]).title
                  : `${runningVisible.length} clocks`}
              </p>
            </div>
            <div>
              <p className="field-label">Draft</p>
              <p className="summary-value">{hydrated ? draftCount : "—"}</p>
              <p className="job-cost-sub">
                {runningVisible.length
                  ? `${runningVisible.length} blocked on timer`
                  : "Ready when the visit is completed"}
              </p>
            </div>
            <div>
              <p className="field-label">Ready</p>
              <p className="summary-value">{hydrated ? readyCount : "—"}</p>
              <p className="job-cost-sub">Completed visit</p>
            </div>
          </div>
        </section>
      ) : null}

      {manualOpen ? (
        <section className="panel timesheets-manual-panel">
          <div className="panel-head">
            <h2 className="panel-title">Manual time</h2>
          </div>
          <form className="timesheets-manual-form" onSubmit={onAddManual}>
            <label className="field">
              <span className="field-label">Date</span>
              <input
                className="field-control"
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Hours</span>
              <input
                className="field-control"
                type="number"
                min="0.25"
                step="0.25"
                value={manualHours}
                onChange={(e) => setManualHours(e.target.value)}
                required
              />
            </label>
            {!fieldTech ? (
              <label className="field">
                <span className="field-label">Tech</span>
                <select
                  className="field-control"
                  value={effectiveManualMemberId}
                  onChange={(e) => setManualMemberId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {memberDisplayName(member)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="field">
                <span className="field-label">Tech</span>
                <input
                  className="field-control"
                  value={
                    linkedMemberId
                      ? memberLabel(linkedMemberId)
                      : "Not linked to roster"
                  }
                  disabled
                />
              </label>
            )}
            <label className="field timesheets-manual-notes">
              <span className="field-label">Notes</span>
              <input
                className="field-control"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder="Shop time, notes…"
              />
            </label>
            <div className="timesheets-manual-actions">
              <button type="submit" className="btn btn-primary">
                Save draft
              </button>
            </div>
          </form>
          <p className="timesheets-footnote">
            In-app OT uses {WEEKLY_OT_THRESHOLD_HOURS}h/week at 1.5× cost for
            payroll prep — no live payroll export provider.
          </p>
        </section>
      ) : null}

      <section className="panel settings-panel">
        {tab === "timesheets" ? (
          <div className="timesheets-toolbar">
            <div className="timesheets-period-nav timesheets-date-nav">
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() =>
                  setSelectedDate((date) =>
                    shiftIsoDate(date, view === "week" ? -7 : -1),
                  )
                }
              >
                ‹
              </button>
              <strong>
                {view === "week"
                  ? week.label
                  : formatDayHeading(selectedDate)}
              </strong>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() =>
                  setSelectedDate((date) =>
                    shiftIsoDate(date, view === "week" ? 7 : 1),
                  )
                }
              >
                ›
              </button>
            </div>
            <div className="timesheets-view-toggle" role="group" aria-label="Week or day">
              <button
                type="button"
                className={`chip${view === "week" ? " is-active" : ""}`}
                onClick={() => setView("week")}
              >
                Week
              </button>
              <button
                type="button"
                className={`chip${view === "day" ? " is-active" : ""}`}
                onClick={() => setView("day")}
              >
                Day
              </button>
            </div>
            {!fieldTech ? (
              <select
                className="field-control timesheets-filter"
                value={memberFilter}
                onChange={(e) => setMemberFilter(e.target.value)}
                aria-label="Filter by team"
              >
                <option value="all">Team · All</option>
                {activeMembers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {memberDisplayName(member)}
                  </option>
                ))}
              </select>
            ) : null}
            <select
              className="field-control timesheets-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as TimesheetStatus | "all")
              }
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="draft">Draft</option>
              <option value="submitted">Submitted</option>
              <option value="approved">Approved</option>
              <option value="locked">Locked</option>
            </select>
            <input
              className="field-control checklists-search"
              type="search"
              placeholder="Search tech, job, notes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => setSelectedDate(todayIsoDate())}
            >
              Today
            </button>
          </div>
        ) : null}

        {tab === "period" ? (
          <div className="timesheets-period">
            <div className="timesheets-period-nav">
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setPeriod((p) => shiftPayPeriod(p, -1))}
              >
                ← Prev
              </button>
              <div className="timesheets-period-label">
                <p className="field-label">Week (Mon–Sun)</p>
                <strong>{period.label}</strong>
                <span className="timesheets-muted">
                  {period.start} → {period.end} · OT after{" "}
                  {WEEKLY_OT_THRESHOLD_HOURS}h
                </span>
              </div>
              <div className="timesheets-period-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  onClick={() =>
                    setPeriod(payPeriodContaining(todayIsoDate()))
                  }
                >
                  This week
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  onClick={() => setPeriod((p) => shiftPayPeriod(p, 1))}
                >
                  Next →
                </button>
              </div>
            </div>

            <div className="summary-grid timesheets-period-summary">
              <div>
                <p className="field-label">Period hours</p>
                <p className="summary-value">
                  {formatHoursMinutes(Math.round(periodTotals.hours * 3_600_000))}
                </p>
                <p className="job-cost-sub">Includes running clocks</p>
              </div>
              <div>
                <p className="field-label">Regular</p>
                <p className="summary-value">
                  {formatHoursMinutes(Math.round(periodTotals.regular * 3_600_000))}
                </p>
                <p className="job-cost-sub">
                  Under {WEEKLY_OT_THRESHOLD_HOURS}h
                </p>
              </div>
              <div>
                <p className="field-label">OT</p>
                <p className="summary-value">
                  {formatHoursMinutes(Math.round(periodTotals.ot * 3_600_000))}
                </p>
                <p className="job-cost-sub">After {WEEKLY_OT_THRESHOLD_HOURS}h</p>
              </div>
              {canViewPayRates ? (
                <div>
                  <p className="field-label">Period labor cost</p>
                  <p className="summary-value">
                    {formatMoney(periodTotals.cost)}
                  </p>
                  <p className="job-cost-sub">Held while a timer runs</p>
                </div>
              ) : null}
              {canViewMargins ? (
                <div>
                  <p className="field-label">Billable labor</p>
                  <p className="summary-value">
                    {formatMoney(periodTotals.billable)}
                  </p>
                  <p className="job-cost-sub">Invoice labor rate</p>
                </div>
              ) : null}
              <div>
                <p className="field-label">Techs</p>
                <p className="summary-value">{periodRollups.length}</p>
                <p className="job-cost-sub">
                  {periodRunning
                    ? `${periodRunning} timer still open`
                    : `${periodEntries.length} ${periodEntries.length === 1 ? "entry" : "entries"}`}
                </p>
              </div>
            </div>

            {canApprove ? (
              <div className="timesheets-period-office-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onApproveAllSubmitted}
                >
                  Approve submitted
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={onLockPeriod}
                >
                  Lock approved
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={onExportCsv}
                >
                  Download CSV
                </button>
              </div>
            ) : (
              <p className="timesheets-footnote">
                Submit drafts below once your week looks right. Office approves
                and locks the period.
              </p>
            )}

            {periodRollups.length === 0 ? (
              <div className="timesheets-empty">
                <h2>No time in this period</h2>
                <p>
                  Start a visit or add manual time dated inside {period.label}.
                </p>
              </div>
            ) : (
              <div className="timesheets-table-wrap">
                <table className="timesheets-table timesheets-period-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Week of</th>
                      <th>Hours</th>
                      <th>Regular</th>
                      <th>OT</th>
                      {canViewPayRates ? <th>Cost</th> : null}
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodRollups.map((row) => {
                      const running = row.entries.some((entry) =>
                        visitTimerIsRunning(entry),
                      );
                      return (
                        <tr key={row.memberId || "unassigned"}>
                          <td>
                            <strong>{row.memberName}</strong>
                            {row.missingCostRate && canViewPayRates ? (
                              <span className="timesheets-muted">
                                {" "}
                                · missing pay rate
                              </span>
                            ) : null}
                          </td>
                          <td>{period.start}</td>
                          <td>
                            {formatHoursMinutes(
                              Math.round(row.totalHours * 3_600_000),
                            )}
                          </td>
                          <td>
                            {formatHoursMinutes(
                              Math.round(row.regularHours * 3_600_000),
                            )}
                          </td>
                          <td>
                            <span
                              className={
                                row.otHours > 0
                                  ? "timesheets-ot-chip"
                                  : undefined
                              }
                            >
                              {formatHoursMinutes(
                                Math.round(row.otHours * 3_600_000),
                              )}
                            </span>
                          </td>
                          {canViewPayRates ? (
                            <td>{formatMoney(row.totalCostCents)}</td>
                          ) : null}
                          <td className="timesheets-muted">
                            {running ? "1 running · " : ""}
                            {row.draftCount ? `${row.draftCount} draft` : ""}
                            {row.submittedCount
                              ? `${row.draftCount ? " · " : ""}${row.submittedCount} submitted`
                              : ""}
                            {row.approvedCount
                              ? `${row.draftCount || row.submittedCount ? " · " : ""}${row.approvedCount} approved`
                              : ""}
                            {row.lockedCount
                              ? `${row.draftCount || row.submittedCount || row.approvedCount ? " · " : ""}${row.lockedCount} locked`
                              : ""}
                            {!running &&
                            !row.draftCount &&
                            !row.submittedCount &&
                            !row.approvedCount &&
                            !row.lockedCount
                              ? "—"
                              : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {tab === "timesheets" && view === "week" ? (
          weekGroups.length === 0 ? (
            <div className="timesheets-empty">
              <h2>
                {fieldTech && !linkedMemberId
                  ? "Roster link needed"
                  : "No time this week"}
              </h2>
              <p>
                {fieldTech && !linkedMemberId
                  ? "Accept a team invite so your Auth user links to a roster row — then your drafts appear here."
                  : "Start a visit with the on-site timer, or add a manual entry. Running clocks show here."}
              </p>
            </div>
          ) : (
            <div className="timesheets-table-wrap">
              <table className="timesheets-table timesheets-week-table">
                <thead>
                  <tr>
                    <th>Team</th>
                    {weekDays.map((date) => (
                      <th key={date}>{shortWeekday(date)}</th>
                    ))}
                    <th>Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {weekGroups.map((group) => (
                    <WeekGroupRows
                      key={group.memberId || "unassigned"}
                      group={group}
                      weekDays={weekDays}
                      renderActions={rowActions}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {tab === "timesheets" && view === "day" ? (
          dayEntries.length === 0 ? (
            <div className="timesheets-empty">
              <h2>
                {fieldTech && !linkedMemberId
                  ? "Roster link needed"
                  : "No time entries yet"}
              </h2>
              <p>
                {fieldTech && !linkedMemberId
                  ? "Accept a team invite so your Auth user links to a roster row — then your drafts appear here."
                  : "Start a visit with the on-site timer, or add a manual entry. A running clock stays on this page."}
              </p>
            </div>
          ) : (
            <div className="timesheets-table-wrap">
              <table className="timesheets-table">
                <thead>
                  <tr>
                    {!fieldTech ? <th>Team</th> : <th>Date</th>}
                    <th>Description</th>
                    <th>Start</th>
                    <th>End</th>
                    <th>Duration</th>
                    {canViewPayRates ? <th>Cost</th> : null}
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {dayEntries.map((entry) => {
                    const live = overlayLiveDuration(entry, nowMs);
                    const description = entryDescription(live);
                    const held = laborCostHeldForEntry(live);
                    const cost = Math.round(
                      live.hours * (live.costRateCents ?? 0),
                    );
                    return (
                      <ClickableRow
                        as="tr"
                        key={live.id}
                        href={live.jobId ? `/jobs/${live.jobId}` : null}
                      >
                        {!fieldTech ? (
                          <td>{memberLabel(live.memberId)}</td>
                        ) : (
                          <td>{live.workDate}</td>
                        )}
                        <td>
                          <div className="timesheets-date">
                            <strong>{description.title}</strong>
                            <span>{description.meta}</span>
                          </div>
                        </td>
                        <td>{formatWallTimeIso(live.startedAt)}</td>
                        <td>
                          {visitTimerIsRunning(live)
                            ? "—"
                            : formatWallTimeIso(live.endedAt)}
                        </td>
                        <td
                          className={
                            visitTimerIsRunning(live)
                              ? "timesheets-running-hours"
                              : undefined
                          }
                        >
                          {formatHoursMinutes(roundedEntryMs(live))}
                        </td>
                        {canViewPayRates ? (
                          <td>
                            {held
                              ? "—"
                              : live.costRateCents
                                ? formatMoney(cost)
                                : "—"}
                          </td>
                        ) : null}
                        <td>
                          <span
                            className={`chip timesheets-status is-${live.status}${
                              visitTimerIsRunning(live) ? " is-running" : ""
                            }`}
                          >
                            {displayStatus(live)}
                          </span>
                        </td>
                        {rowActions(live)}
                      </ClickableRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </section>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

function WeekGroupRows({
  group,
  weekDays,
  renderActions,
}: {
  group: {
    memberId: string | null;
    memberName: string;
    entries: TimesheetEntry[];
  };
  weekDays: string[];
  renderActions: (entry: TimesheetEntry) => React.ReactNode;
}) {
  return (
    <>
      <tr className="timesheets-week-person">
        <td>
          <strong>{group.memberName}</strong>
        </td>
        {weekDays.map((date) => {
          const dayEntries = group.entries.filter(
            (entry) => entry.workDate === date,
          );
          const running = dayEntries.some((entry) => visitTimerIsRunning(entry));
          return (
            <td
              key={date}
              className={running ? "timesheets-running-hours" : undefined}
            >
              {dayEntries.length
                ? formatHoursMinutes(roundedHoursMs(dayEntries))
                : "—"}
            </td>
          );
        })}
        <td>
          <strong>{formatHoursMinutes(roundedHoursMs(group.entries))}</strong>
        </td>
        <td />
      </tr>
      {group.entries.map((entry) => {
        const description = entryDescription(entry);
        const running = visitTimerIsRunning(entry);
        return (
          <ClickableRow
            as="tr"
            key={entry.id}
            href={entry.jobId ? `/jobs/${entry.jobId}` : null}
            className="timesheets-week-entry"
          >
            <td>
              <div className="timesheets-date">
                <strong>{description.title}</strong>
                <span>
                  {description.meta}
                  {entry.status !== "draft"
                    ? ` · ${statusLabel(entry.status)}`
                    : ""}
                </span>
              </div>
            </td>
            {weekDays.map((date) => (
              <td
                key={date}
                className={
                  entry.workDate === date && running
                    ? "timesheets-running-hours"
                    : undefined
                }
              >
                {entry.workDate === date
                  ? formatHoursMinutes(roundedEntryMs(entry))
                  : ""}
              </td>
            ))}
            <td>{formatHoursMinutes(roundedEntryMs(entry))}</td>
            {renderActions(entry)}
          </ClickableRow>
        );
      })}
    </>
  );
}
