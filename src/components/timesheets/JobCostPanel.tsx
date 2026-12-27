"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  computeJobCosting,
  formatHoursMinutes,
  formatMoney,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  laborCostHeldForEntry,
  memberLabel,
  subscribeTimesheets,
  visitTimerIsRunning,
} from "@/lib/timesheets";
import { formatInvoiceNumber } from "@/lib/invoices";
import {
  formatWallTimeIso,
  getJob,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";

type Props = {
  jobId: string;
  /** Compact embed on job detail. */
  compact?: boolean;
};

export function JobCostPanel({ jobId, compact }: Props) {
  const canViewMargins = useCan("action.viewJobMargins");
  const canViewPayRates = useCan("action.editPayRates");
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  const costing = useMemo(() => {
    void state;
    void schedule;
    void nowMs;
    return computeJobCosting(jobId);
  }, [jobId, state, schedule, nowMs]);

  useEffect(() => {
    if (!costing.laborHeld) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [costing.laborHeld]);

  const marginTone =
    costing.marginCents > 0
      ? "is-positive"
      : costing.marginCents < 0
        ? "is-negative"
        : "is-flat";
  const job = costing.job ?? getJob(jobId);

  if (!canViewMargins) {
    return null;
  }

  if (
    costing.hours <= 0 &&
    !costing.laborHeld &&
    costing.billableCents <= 0 &&
    costing.partsCostCents <= 0 &&
    costing.expensesCostCents <= 0 &&
    costing.entries.length === 0
  ) {
    return (
      <section className={`panel job-cost-panel${compact ? " is-compact" : ""}`}>
        <div className="panel-head">
          <h2 className="panel-title">Job margin</h2>
        </div>
        <p className="job-cost-empty">
          Start the on-site timer to write a timesheet row. Labor cost waits
          until Pause or Complete.
        </p>
      </section>
    );
  }

  return (
    <section className={`panel job-cost-panel${compact ? " is-compact" : ""}`}>
      <div className="panel-head job-cost-head">
        <div>
          <h2 className="panel-title">Labor</h2>
          <p className="job-cost-sub">
            {costing.laborHeld
              ? "Hours can show while the clock runs. Labor cost stays blank until Pause or Complete."
              : "Labor cost posts from the stopped visit row."}
          </p>
        </div>
        <Link href="/?tab=margins" className="text-link">
          All job costs
        </Link>
      </div>

      <div className="job-cost-hero">
        <div className={`job-cost-margin ${marginTone}`}>
          <p className="job-cost-margin-label">Margin</p>
          <p className="job-cost-margin-value">
            {formatMoney(costing.marginCents)}
          </p>
          <p className="job-cost-margin-meta">
            {costing.marginPct == null
              ? "No billable yet"
              : `${costing.marginPct}% of billable`}
          </p>
        </div>
        <div className="job-cost-bar" aria-hidden="true">
          <span
            className="job-cost-bar-billable"
            style={{
              width: costing.billableCents > 0 ? "100%" : "0%",
            }}
          />
          <span
            className="job-cost-bar-cost"
            style={{
              width:
                costing.billableCents > 0
                  ? `${Math.min(
                      100,
                      (costing.totalCostCents / costing.billableCents) * 100,
                    )}%`
                  : costing.totalCostCents > 0
                    ? "100%"
                    : "0%",
            }}
          />
        </div>
      </div>

      <div className="summary-grid job-cost-grid">
        <div>
          <p className="field-label">Billable</p>
          <p className="summary-value">{formatMoney(costing.billableCents)}</p>
          <p className="job-cost-sub">
            {costing.invoice
              ? `Invoice ${formatInvoiceNumber(costing.invoice.number)}`
              : "Quoted / estimated"}
          </p>
        </div>
        <div>
          <p className="field-label">Labor cost</p>
          <p className="summary-value">
            {costing.laborHeld ? "—" : formatMoney(costing.laborCostCents)}
          </p>
          <p className="job-cost-sub">
            {formatHoursMinutes(costing.durationMs)}
            {costing.durationMs > 0 ? " on site" : ""}
            {costing.laborHeld ? " · held while running" : ""}
            {costing.missingCostRate && canViewPayRates
              ? " · missing pay rate"
              : ""}
          </p>
        </div>
        <div>
          <p className="field-label">Parts cost</p>
          <p className="summary-value">{formatMoney(costing.partsCostCents)}</p>
          <p className="job-cost-sub">Inventory COGS</p>
        </div>
        <div>
          <p className="field-label">Receipts</p>
          <p className="summary-value">
            {formatMoney(costing.expensesCostCents)}
          </p>
          <p className="job-cost-sub">Linked expenses</p>
        </div>
        <div>
          <p className="field-label">Total cost</p>
          <p className="summary-value">{formatMoney(costing.totalCostCents)}</p>
          <p className="job-cost-sub">Labor + parts + receipts</p>
        </div>
      </div>

      {costing.entries.length > 0 ? (
        <div className="timesheets-table-wrap">
          <table className="timesheets-table job-labor-table">
            <thead>
              <tr>
                <th>Team</th>
                <th>Date</th>
                <th>Start</th>
                <th>End</th>
                <th>Duration</th>
                <th>Labor cost</th>
              </tr>
            </thead>
            <tbody>
              {costing.entries.map((entry) => {
                const held = laborCostHeldForEntry(entry);
                return (
                  <tr key={entry.id}>
                    <td>{memberLabel(entry.memberId)}</td>
                    <td>{entry.workDate}</td>
                    <td>{formatWallTimeIso(entry.startedAt)}</td>
                    <td>
                      {visitTimerIsRunning(entry)
                        ? "Running"
                        : formatWallTimeIso(entry.endedAt)}
                    </td>
                    <td
                      className={
                        visitTimerIsRunning(entry)
                          ? "timesheets-running-hours"
                          : undefined
                      }
                    >
                      {formatHoursMinutes(entry.durationMs)}
                    </td>
                    <td>
                      {held
                        ? "—"
                        : formatMoney(
                            Math.round(
                              entry.hours * (entry.costRateCents ?? 0),
                            ),
                          )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : job && costing.laborHeld ? (
        <p className="job-cost-empty">
          Same visit row is on Timesheets as Draft · Running.
        </p>
      ) : null}
    </section>
  );
}
