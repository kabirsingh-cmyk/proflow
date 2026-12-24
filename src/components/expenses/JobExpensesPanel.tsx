"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { ReceiptScanSheet } from "@/components/expenses/ReceiptScanSheet";
import {
  ensureExpensesHydrated,
  expensesForJob,
  formatMoney,
  getExpensesSnapshot,
  getServerExpensesSnapshot,
  subscribeExpenses,
} from "@/lib/expenses";

type Props = {
  jobId: string;
  compact?: boolean;
};

export function JobExpensesPanel({ jobId, compact }: Props) {
  const canSee = useCan("nav.expenses");
  const canSeePrices = useCan("nav.priceBook");
  const state = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const [scanOpen, setScanOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    void ensureExpensesHydrated();
  }, []);

  const rows = useMemo(() => {
    void state;
    return expensesForJob(jobId);
  }, [jobId, state]);

  const totalCents = rows.reduce((sum, row) => sum + row.totalCents, 0);

  if (!canSee) return null;

  return (
    <section className={`panel job-expenses-panel${compact ? " is-compact" : ""}`}>
      <div className="panel-head job-cost-head">
        <div>
          <h2 className="panel-title">Job expenses</h2>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setScanOpen(true)}
          >
            Scan receipt
          </button>
          <Link href="/time?tab=receipts" className="text-link">
            All expenses
          </Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="job-cost-empty">
          No receipts on this job yet. Scan a parts-house ticket to attach cost.
        </p>
      ) : (
        <>
          <p className="job-cost-sub expenses-job-total">
            {rows.length} receipt{rows.length === 1 ? "" : "s"}
            {canSeePrices ? ` · ${formatMoney(totalCents)}` : ""}
          </p>
          <ul className="expenses-job-list">
            {rows.map((expense) => (
              <li key={expense.id}>
                <div>
                  <strong>{expense.vendor || "Vendor"}</strong>
                  <span className="field-hint">
                    {expense.expenseDate || "No date"}
                    {expense.category ? ` · ${expense.category}` : ""}
                  </span>
                </div>
                {canSeePrices ? (
                  <span>{formatMoney(expense.totalCents, expense.currency)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      <ReceiptScanSheet
        open={scanOpen}
        lockedJobId={jobId}
        onClose={() => setScanOpen(false)}
        onSaved={(expense) => {
          setToast(`Saved ${expense.vendor}`);
          window.setTimeout(() => setToast(null), 2400);
        }}
      />
      {toast ? <div className="toast">{toast}</div> : null}
    </section>
  );
}
