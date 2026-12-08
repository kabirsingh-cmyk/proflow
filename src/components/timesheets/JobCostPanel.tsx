"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  computeJobCosting,
  formatDurationClock,
  formatHours,
  formatMoney,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  memberLabel,
  statusLabel,
  subscribeTimesheets,
} from "@/lib/timesheets";
import { formatInvoiceNumber } from "@/lib/invoices";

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

  const costing = useMemo(() => {
    void state;
    return computeJobCosting(jobId);
  }, [jobId, state]);

  const marginTone =
    costing.marginCents > 0
      ? "is-positive"
      : costing.marginCents < 0
        ? "is-negative"
        : "is-flat";

  if (!canViewMargins) {
    return null;
  }

  if (
    costing.hours <= 0 &&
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
          Run the on-site timer and complete the visit to build labor cost and
          margin against the invoice.
        </p>
      </section>
    );
  }

  return (
    <section className={`panel job-cost-panel${compact ? " is-compact" : ""}`}>
      <div className="panel-head job-cost-head">
        <div>
          <p className="section-kicker">Costing</p>
          <h2 className="panel-title">Job margin</h2>
        </div>
        <Link href="/timesheets?tab=jobs" className="text-link">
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
          <p className="summary-value">{formatMoney(costing.laborCostCents)}</p>
          <p className="job-cost-sub">
            {formatHours(costing.hours)}
            {costing.durationMs > 0
              ? ` · ${formatDurationClock(costing.durationMs)} on site`
              : ""}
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
        <ul className="job-cost-entries">
          {costing.entries.map((entry) => (
            <li key={entry.id}>
              <div>
                <strong>{memberLabel(entry.memberId)}</strong>
                <span className="job-cost-entry-meta">
                  {entry.workDate} · {formatHours(entry.hours)} ·{" "}
                  {statusLabel(entry.status)}
                </span>
              </div>
              <span className="job-cost-entry-cost">
                {formatMoney(
                  Math.round(
                    entry.hours * (entry.costRateCents ?? 0),
                  ),
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
