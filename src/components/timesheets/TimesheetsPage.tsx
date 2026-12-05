"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import {
  approveTimesheet,
  ensureTimesheetsHydrated,
  filterEntries,
  formatDurationClock,
  formatHours,
  formatMoney,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  jobLabel,
  listJobCostings,
  lockTimesheet,
  memberLabel,
  rollupEntries,
  statusLabel,
  subscribeTimesheets,
  upsertManualEntry,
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

type TabId = "entries" | "jobs";

export function TimesheetsPage() {
  const searchParams = useSearchParams();
  const initialTab =
    searchParams.get("tab") === "jobs" ? "jobs" : ("entries" as TabId);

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
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const [tab, setTab] = useState<TabId>(initialTab);
  const [query, setQuery] = useState("");
  const [memberFilter, setMemberFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TimesheetStatus | "all">(
    "all",
  );
  const [toast, setToast] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualHours, setManualHours] = useState("1");
  const [manualDate, setManualDate] = useState(() =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
    }).format(new Date()),
  );
  const [manualMemberId, setManualMemberId] = useState("");
  const [manualNotes, setManualNotes] = useState("");

  useEffect(() => {
    void ensureTimesheetsHydrated();
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const entries = useMemo(
    () =>
      filterEntries(state.entries, {
        query,
        memberId: memberFilter,
        status: statusFilter,
      }),
    [state.entries, query, memberFilter, statusFilter],
  );

  const rollup = useMemo(() => rollupEntries(state.entries), [state.entries]);
  const jobCostings = useMemo(() => {
    void state;
    return listJobCostings();
  }, [state]);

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

  function onApprove(entry: TimesheetEntry) {
    if (!approveTimesheet(entry.id)) {
      flash("Could not approve.");
      return;
    }
    flash(`Approved ${formatHours(entry.hours)} for ${memberLabel(entry.memberId)}.`);
  }

  function onLock(entry: TimesheetEntry) {
    if (!lockTimesheet(entry.id)) {
      flash("Could not lock.");
      return;
    }
    flash("Entry locked.");
  }

  function onAddManual(e: React.FormEvent) {
    e.preventDefault();
    const hours = Number(manualHours);
    const result = upsertManualEntry({
      workDate: manualDate,
      hours,
      memberId: manualMemberId || null,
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

  return (
    <div className="profile-page settings-page timesheets-page">
      <header className="page-hero timesheets-hero">
        <div>
          <p className="section-kicker">Ops</p>
          <h1 className="page-title">Timesheets</h1>
          <p className="page-lede">
            Visit clocks become labor entries. Cost from team rates; margin is
            billable minus labor and parts.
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
            </p>
          </div>
          <div>
            <p className="field-label">Labor cost</p>
            <p className="summary-value">
              {hydrated ? formatMoney(rollup.laborCostCents) : "—"}
            </p>
            <p className="job-cost-sub">At team pay rates</p>
          </div>
          <div>
            <p className="field-label">Billable labor</p>
            <p className="summary-value">
              {hydrated ? formatMoney(rollup.billableLaborCents) : "—"}
            </p>
            <p className="job-cost-sub">At invoice labor rate</p>
          </div>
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
            <label className="field">
              <span className="field-label">Tech</span>
              <select
                className="field-control"
                value={manualMemberId}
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
                Save entry
              </button>
            </div>
          </form>
          <p className="timesheets-footnote">
            Overtime rules and payroll export are a follow-up — this ledger is
            for job costing first.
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
              onClick={() => setTab("entries")}
            >
              Entries
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "jobs"}
              className={`chip${tab === "jobs" ? " is-active" : ""}`}
              onClick={() => setTab("jobs")}
            >
              Job margins
            </button>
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
                <option value="approved">Approved</option>
                <option value="locked">Locked</option>
              </select>
            </>
          ) : null}
        </div>

        {tab === "entries" ? (
          entries.length === 0 ? (
            <div className="timesheets-empty">
              <h2>No time entries yet</h2>
              <p>
                Complete a visit with the on-site timer, or add manual time
                above. Done jobs with clocked time backfill automatically.
              </p>
            </div>
          ) : (
            <div className="timesheets-table-wrap">
              <table className="timesheets-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Tech</th>
                    <th>Job</th>
                    <th>Hours</th>
                    <th>Cost</th>
                    <th>Bill</th>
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
                        <td>{memberLabel(entry.memberId)}</td>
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
                        <td>
                          {entry.costRateCents
                            ? formatMoney(cost)
                            : "—"}
                        </td>
                        <td>{formatMoney(bill)}</td>
                        <td>
                          <span
                            className={`chip timesheets-status is-${entry.status}`}
                          >
                            {statusLabel(entry.status)}
                          </span>
                        </td>
                        <td className="timesheets-row-actions">
                          {entry.status === "draft" ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-tiny"
                              onClick={() => onApprove(entry)}
                            >
                              Approve
                            </button>
                          ) : null}
                          {entry.status === "approved" ? (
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
        ) : jobCostings.length === 0 ? (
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
                <li key={row.jobId} className={`timesheets-job-card ${tone}`}>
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
                      {row.missingCostRate ? " · missing pay rate" : ""}
                    </p>
                    <div className="job-cost-bar timesheets-job-bar" aria-hidden>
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
        )}
      </section>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
