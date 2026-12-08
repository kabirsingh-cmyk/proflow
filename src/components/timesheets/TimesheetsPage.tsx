"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { useCan, useMembershipRole } from "@/components/auth/RoleGate";
import {
  approveAllSubmitted,
  approveTimesheet,
  downloadPayPeriodCsv,
  ensureTimesheetsHydrated,
  entriesInPayPeriod,
  filterEntries,
  formatDurationClock,
  formatHours,
  formatMoney,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  getTimesheetsSyncError,
  jobLabel,
  linkedTeamMemberId,
  listJobCostings,
  lockApprovedInPeriod,
  lockTimesheet,
  memberLabel,
  payPeriodContaining,
  reopenTimesheet,
  rollupEntries,
  rollupPayPeriodByMember,
  shiftPayPeriod,
  statusLabel,
  submitTimesheet,
  subscribeTimesheets,
  todayIsoDate,
  upsertManualEntry,
  visibleEntriesForRole,
  WEEKLY_OT_THRESHOLD_HOURS,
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
import { formatInvoiceNumber } from "@/lib/invoices";
import { isFieldTech } from "@/lib/permissions";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type TabId = "entries" | "period" | "jobs";

export function TimesheetsPage() {
  const searchParams = useSearchParams();
  const role = useMembershipRole();
  const canApprove = useCan("action.approveTimesheets");
  const canViewMargins = useCan("action.viewJobMargins");
  const canViewPayRates = useCan("action.editPayRates");
  const fieldTech = isFieldTech(role);

  const urlTab = searchParams.get("tab");
  const urlDerivedTab: TabId =
    urlTab === "jobs" && canViewMargins
      ? "jobs"
      : urlTab === "period"
        ? "period"
        : "entries";

  const state = useSyncExternalStore(
    subscribeTimesheets,
    getTimesheetsSnapshot,
    getServerTimesheetsSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  /** Local override after chip click; null = follow URL. */
  const [tabOverride, setTabOverride] = useState<TabId | null>(null);
  const [query, setQuery] = useState("");
  const [memberFilter, setMemberFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TimesheetStatus | "all">(
    "all",
  );
  const [period, setPeriod] = useState<PayPeriod>(() =>
    payPeriodContaining(todayIsoDate()),
  );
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

  const tab: TabId =
    tabOverride === "jobs" && !canViewMargins
      ? "entries"
      : (tabOverride ?? urlDerivedTab);

  const effectiveManualMemberId =
    fieldTech && linkedMemberId ? linkedMemberId : manualMemberId;

  useEffect(() => {
    void ensureTimesheetsHydrated();
  }, []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const roleScoped = useMemo(
    () =>
      visibleEntriesForRole(state.entries, {
        role,
        memberId: linkedMemberId,
      }),
    [state.entries, role, linkedMemberId],
  );

  const entries = useMemo(
    () =>
      filterEntries(roleScoped, {
        query,
        memberId: fieldTech ? "all" : memberFilter,
        status: statusFilter,
      }),
    [roleScoped, query, memberFilter, statusFilter, fieldTech],
  );

  const rollup = useMemo(() => rollupEntries(roleScoped), [roleScoped]);
  const periodEntries = useMemo(
    () => entriesInPayPeriod(roleScoped, period),
    [roleScoped, period],
  );
  const periodRollups = useMemo(
    () => rollupPayPeriodByMember(roleScoped, period),
    [roleScoped, period],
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

  const jobCostings = useMemo(() => {
    void state;
    if (!canViewMargins) return [];
    return listJobCostings();
  }, [state, canViewMargins]);

  const jobRollup = useMemo(() => {
    const billable = jobCostings.reduce((s, row) => s + row.billableCents, 0);
    const cost = jobCostings.reduce((s, row) => s + row.totalCostCents, 0);
    return {
      billable,
      cost,
      margin: billable - cost,
      jobs: jobCostings.length,
    };
  }, [jobCostings]);

  const activeMembers = useMemo(
    () =>
      team.members
        .filter((m) => m.status === "active" || m.status === "pending")
        .sort((a, b) =>
          memberDisplayName(a).localeCompare(memberDisplayName(b)),
        ),
    [team.members],
  );

  const syncError = hydrated ? getTimesheetsSyncError() : null;

  function onSubmit(entry: TimesheetEntry) {
    if (!submitTimesheet(entry.id)) {
      flash("Could not submit — drafts only, and only your own time.");
      return;
    }
    flash(`Submitted ${formatHours(entry.hours)} for review.`);
  }

  function onApprove(entry: TimesheetEntry) {
    if (!approveTimesheet(entry.id)) {
      flash("Could not approve.");
      return;
    }
    flash(
      `Approved ${formatHours(entry.hours)} for ${memberLabel(entry.memberId)}.`,
    );
  }

  function onLock(entry: TimesheetEntry) {
    if (!lockTimesheet(entry.id)) {
      flash("Could not lock.");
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

  function onApproveAllSubmitted() {
    const ids = periodEntries
      .filter((entry) => entry.status === "submitted")
      .map((entry) => entry.id);
    const result = approveAllSubmitted(ids);
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    flash(`Approved ${result.count} submitted ${result.count === 1 ? "entry" : "entries"}.`);
  }

  function onLockPeriod() {
    const result = lockApprovedInPeriod(period);
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    flash(`Locked ${result.count} approved ${result.count === 1 ? "entry" : "entries"} in period.`);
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
    flash(`Added ${formatHours(result.entry.hours)} manual time.`);
  }

  function selectTab(next: TabId) {
    setTabOverride(next);
  }

  return (
    <div className="profile-page settings-page timesheets-page">
      <header className="page-hero timesheets-hero">
        <div>
          <p className="section-kicker">Ops</p>
          <h1 className="page-title">Timesheets</h1>
          <p className="page-lede">
            {fieldTech
              ? "Log and submit your visit and shop time. Office reviews for the pay period."
              : "Approve and lock time by pay period. Labor cost vs invoice shows job margin."}
          </p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setManualOpen((v) => !v)}
          >
            {manualOpen ? "Close" : "Add time"}
          </button>
          <Link href="/schedule" className="btn btn-primary">
            Open schedule
          </Link>
        </div>
      </header>

      {syncError ? (
        <p className="timesheets-sync-error" role="status">
          Sync: {syncError}
        </p>
      ) : null}

      <section className="panel timesheets-summary-panel">
        <div className="summary-grid timesheets-summary-grid">
          <div>
            <p className="field-label">Hours logged</p>
            <p className="summary-value timesheets-stat-pulse">
              {hydrated ? formatHours(rollup.hours) : "—"}
            </p>
            <p className="job-cost-sub">
              {rollup.entryCount === 1
                ? "1 entry"
                : `${rollup.entryCount} entries`}
              {rollup.submittedCount > 0
                ? ` · ${rollup.submittedCount} submitted`
                : ""}
            </p>
          </div>
          {canViewPayRates ? (
            <div>
              <p className="field-label">Labor cost</p>
              <p className="summary-value">
                {hydrated ? formatMoney(rollup.laborCostCents) : "—"}
              </p>
              <p className="job-cost-sub">At team pay rates</p>
            </div>
          ) : (
            <div>
              <p className="field-label">Awaiting review</p>
              <p className="summary-value">
                {hydrated
                  ? rollup.draftCount + rollup.submittedCount
                  : "—"}
              </p>
              <p className="job-cost-sub">
                {rollup.draftCount} draft · {rollup.submittedCount} submitted
              </p>
            </div>
          )}
          <div>
            <p className="field-label">
              {canViewMargins ? "Billable labor" : "Approved"}
            </p>
            <p className="summary-value">
              {hydrated
                ? canViewMargins
                  ? formatMoney(rollup.billableLaborCents)
                  : String(rollup.approvedCount)
                : "—"}
            </p>
            <p className="job-cost-sub">
              {canViewMargins
                ? "At invoice labor rate"
                : "Approved or locked entries"}
            </p>
          </div>
          {canViewMargins ? (
            <div>
              <p className="field-label">Job margin</p>
              <p
                className={`summary-value${
                  jobRollup.margin < 0 ? " is-warn" : ""
                }`}
              >
                {hydrated ? formatMoney(jobRollup.margin) : "—"}
              </p>
              <p className="job-cost-sub">
                {jobRollup.jobs} jobs · {formatMoney(jobRollup.billable)} billed
              </p>
            </div>
          ) : (
            <div>
              <p className="field-label">This period OT</p>
              <p className="summary-value">
                {hydrated ? formatHours(periodTotals.ot) : "—"}
              </p>
              <p className="job-cost-sub">
                Past {WEEKLY_OT_THRESHOLD_HOURS}h / week · {period.label}
              </p>
            </div>
          )}
        </div>
      </section>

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
                placeholder="Shop time, travel, etc."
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
        <div className="timesheets-toolbar">
          <div className="checklists-tabs timesheets-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "entries"}
              className={`chip${tab === "entries" ? " is-active" : ""}`}
              onClick={() => selectTab("entries")}
            >
              Entries
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "period"}
              className={`chip${tab === "period" ? " is-active" : ""}`}
              onClick={() => selectTab("period")}
            >
              Pay period
            </button>
            {canViewMargins ? (
              <button
                type="button"
                role="tab"
                aria-selected={tab === "jobs"}
                className={`chip${tab === "jobs" ? " is-active" : ""}`}
                onClick={() => selectTab("jobs")}
              >
                Job margins
              </button>
            ) : null}
          </div>

          {tab === "entries" ? (
            <>
              <input
                className="field-control checklists-search"
                type="search"
                placeholder="Search tech, job, notes…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {!fieldTech ? (
                <select
                  className="field-control timesheets-filter"
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  aria-label="Filter by tech"
                >
                  <option value="all">All techs</option>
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
            </>
          ) : null}
        </div>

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
                  {formatHours(periodTotals.hours)}
                </p>
                <p className="job-cost-sub">
                  {formatHours(periodTotals.regular)} regular ·{" "}
                  {formatHours(periodTotals.ot)} OT
                </p>
              </div>
              {canViewPayRates ? (
                <div>
                  <p className="field-label">Period labor cost</p>
                  <p className="summary-value">
                    {formatMoney(periodTotals.cost)}
                  </p>
                  <p className="job-cost-sub">OT at 1.5× pay rate</p>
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
                  {periodEntries.length}{" "}
                  {periodEntries.length === 1 ? "entry" : "entries"}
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
                  Complete visits or add manual time dated inside {period.label}
                  .
                </p>
              </div>
            ) : (
              <div className="timesheets-table-wrap">
                <table className="timesheets-table timesheets-period-table">
                  <thead>
                    <tr>
                      <th>Tech</th>
                      <th>Total</th>
                      <th>Regular</th>
                      <th>OT</th>
                      {canViewPayRates ? <th>Cost</th> : null}
                      <th>Status mix</th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodRollups.map((row) => (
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
                        <td>{formatHours(row.totalHours)}</td>
                        <td>{formatHours(row.regularHours)}</td>
                        <td>
                          <span
                            className={
                              row.otHours > 0
                                ? "timesheets-ot-chip"
                                : undefined
                            }
                          >
                            {formatHours(row.otHours)}
                          </span>
                        </td>
                        {canViewPayRates ? (
                          <td>{formatMoney(row.totalCostCents)}</td>
                        ) : null}
                        <td className="timesheets-muted">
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
                          {!row.draftCount &&
                          !row.submittedCount &&
                          !row.approvedCount &&
                          !row.lockedCount
                            ? "—"
                            : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {tab === "entries" ? (
          entries.length === 0 ? (
            <div className="timesheets-empty">
              <h2>
                {fieldTech && !linkedMemberId
                  ? "Roster link needed"
                  : "No time entries yet"}
              </h2>
              <p>
                {fieldTech && !linkedMemberId
                  ? "Accept a team invite so your Auth user links to a roster row — then your drafts appear here."
                  : "Complete a visit with the on-site timer, or add manual time above. Done jobs with clocked time backfill automatically."}
              </p>
            </div>
          ) : (
            <div className="timesheets-table-wrap">
              <table className="timesheets-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    {!fieldTech ? <th>Tech</th> : null}
                    <th>Job</th>
                    <th>Hours</th>
                    {canViewPayRates ? <th>Cost</th> : null}
                    {canViewMargins ? <th>Bill</th> : null}
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => {
                    const cost = Math.round(
                      entry.hours * (entry.costRateCents ?? 0),
                    );
                    const bill = Math.round(
                      entry.hours * (entry.billRateCents ?? 0),
                    );
                    return (
                      <tr key={entry.id}>
                        <td>
                          <div className="timesheets-date">
                            <strong>{entry.workDate}</strong>
                            <span>
                              {entry.source === "visit" ? "Visit" : "Manual"}
                              {entry.durationMs > 0
                                ? ` · ${formatDurationClock(entry.durationMs)}`
                                : ""}
                            </span>
                          </div>
                        </td>
                        {!fieldTech ? (
                          <td>{memberLabel(entry.memberId)}</td>
                        ) : null}
                        <td>
                          {entry.jobId ? (
                            <Link
                              href={`/schedule/${entry.jobId}`}
                              className="text-link"
                            >
                              {jobLabel(entry.jobId)}
                            </Link>
                          ) : (
                            <span className="timesheets-muted">
                              {entry.notes || "—"}
                            </span>
                          )}
                        </td>
                        <td>{formatHours(entry.hours)}</td>
                        {canViewPayRates ? (
                          <td>
                            {entry.costRateCents ? formatMoney(cost) : "—"}
                          </td>
                        ) : null}
                        {canViewMargins ? (
                          <td>{formatMoney(bill)}</td>
                        ) : null}
                        <td>
                          <span
                            className={`chip timesheets-status is-${entry.status}`}
                          >
                            {statusLabel(entry.status)}
                          </span>
                        </td>
                        <td className="timesheets-row-actions">
                          {entry.status === "draft" &&
                          (fieldTech || canApprove) ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-tiny"
                              onClick={() => onSubmit(entry)}
                            >
                              Submit
                            </button>
                          ) : null}
                          {canApprove &&
                          (entry.status === "draft" ||
                            entry.status === "submitted") ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-tiny"
                              onClick={() => onApprove(entry)}
                            >
                              Approve
                            </button>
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
                            <button
                              type="button"
                              className="btn btn-ghost btn-tiny"
                              onClick={() => onLock(entry)}
                            >
                              Lock
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {tab === "jobs" && canViewMargins ? (
          jobCostings.length === 0 ? (
            <div className="timesheets-empty">
              <h2>No job costs yet</h2>
              <p>
                Margins appear once a visit has on-site time, an invoice, or
                consumed parts.
              </p>
            </div>
          ) : (
            <ul className="timesheets-job-list">
              {jobCostings.map((row) => {
                const tone =
                  row.marginCents > 0
                    ? "is-positive"
                    : row.marginCents < 0
                      ? "is-negative"
                      : "is-flat";
                return (
                  <li
                    key={row.jobId}
                    className={`timesheets-job-card ${tone}`}
                  >
                    <div className="timesheets-job-main">
                      <div className="timesheets-job-top">
                        <Link
                          href={`/schedule/${row.jobId}`}
                          className="timesheets-job-title"
                        >
                          {row.job?.title || jobLabel(row.jobId)}
                        </Link>
                        <span className="timesheets-job-date">
                          {row.job?.date || row.entries[0]?.workDate || "—"}
                        </span>
                      </div>
                      <p className="timesheets-job-meta">
                        {row.job?.service || "Service"}
                        {row.job?.assigneeId
                          ? ` · ${memberLabel(row.job.assigneeId)}`
                          : ""}
                        {row.invoice
                          ? ` · ${formatInvoiceNumber(row.invoice.number)}`
                          : ""}
                        {row.missingCostRate && canViewPayRates
                          ? " · missing pay rate"
                          : ""}
                      </p>
                      <div
                        className="job-cost-bar timesheets-job-bar"
                        aria-hidden
                      >
                        <span className="job-cost-bar-billable" />
                        <span
                          className="job-cost-bar-cost"
                          style={{
                            width:
                              row.billableCents > 0
                                ? `${Math.min(
                                    100,
                                    (row.totalCostCents / row.billableCents) *
                                      100,
                                  )}%`
                                : row.totalCostCents > 0
                                  ? "100%"
                                  : "0%",
                          }}
                        />
                      </div>
                    </div>
                    <div className="timesheets-job-figures">
                      <div>
                        <span className="field-label">Billable</span>
                        <strong>{formatMoney(row.billableCents)}</strong>
                      </div>
                      <div>
                        <span className="field-label">Labor</span>
                        <strong>{formatMoney(row.laborCostCents)}</strong>
                      </div>
                      <div>
                        <span className="field-label">Parts</span>
                        <strong>{formatMoney(row.partsCostCents)}</strong>
                      </div>
                      <div>
                        <span className="field-label">Receipts</span>
                        <strong>{formatMoney(row.expensesCostCents)}</strong>
                      </div>
                      <div>
                        <span className="field-label">Margin</span>
                        <strong className="timesheets-job-margin">
                          {formatMoney(row.marginCents)}
                          {row.marginPct != null ? (
                            <span> · {row.marginPct}%</span>
                          ) : null}
                        </strong>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : null}
      </section>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
