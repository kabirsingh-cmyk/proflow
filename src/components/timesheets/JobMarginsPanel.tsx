"use client";

import Link from "next/link";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { ClickableRow } from "@/components/ClickableRow";
import { formatInvoiceNumber } from "@/lib/invoices";
import {
  ensureExpensesHydrated,
  getExpensesSnapshot,
  getServerExpensesSnapshot,
  subscribeExpenses,
} from "@/lib/expenses";
import {
  ensureTimesheetsHydrated,
  formatMoney,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  jobLabel,
  listJobCostings,
  memberLabel,
  subscribeTimesheets,
} from "@/lib/timesheets";

export function JobMarginsPanel() {
  const canViewMargins = useCan("action.viewJobMargins");
  const canViewPayRates = useCan("action.editPayRates");
  const state = useSyncExternalStore(
    subscribeTimesheets,
    getTimesheetsSnapshot,
    getServerTimesheetsSnapshot,
  );
  const expenses = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  useEffect(() => {
    void ensureTimesheetsHydrated();
    void ensureExpensesHydrated();
  }, []);

  const jobCostings = useMemo(() => {
    void state;
    void expenses;
    if (!hydrated || !canViewMargins) return [];
    return listJobCostings();
  }, [state, expenses, canViewMargins, hydrated]);

  if (!canViewMargins) return null;

  if (!hydrated) {
    return (
      <div className="timesheets-empty">
        <h2>Loading job margins</h2>
      </div>
    );
  }

  if (jobCostings.length === 0) {
    return (
      <div className="timesheets-empty">
        <h2>No job costs yet</h2>
        <p>
          Margins appear once a visit has on-site time, an invoice, or consumed
          parts.
        </p>
      </div>
    );
  }

  return (
    <ul className="timesheets-job-list">
      {jobCostings.map((row) => {
        const tone =
          row.marginCents > 0
            ? "is-positive"
            : row.marginCents < 0
              ? "is-negative"
              : "is-flat";
        return (
          <ClickableRow
            as="li"
            key={row.jobId}
            href={`/jobs/${row.jobId}`}
            className={`timesheets-job-card ${tone}`}
          >
            <div className="timesheets-job-main">
              <div className="timesheets-job-top">
                <Link
                  href={`/jobs/${row.jobId}`}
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
              <div className="job-cost-bar timesheets-job-bar" aria-hidden>
                <span className="job-cost-bar-billable" />
                <span
                  className="job-cost-bar-cost"
                  style={{
                    width:
                      row.billableCents > 0
                        ? `${Math.min(
                            100,
                            (row.totalCostCents / row.billableCents) * 100,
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
                <strong>
                  {row.laborHeld ? "—" : formatMoney(row.laborCostCents)}
                </strong>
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
          </ClickableRow>
        );
      })}
    </ul>
  );
}
