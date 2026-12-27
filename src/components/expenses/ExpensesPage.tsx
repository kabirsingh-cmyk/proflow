"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { ReceiptScanSheet } from "@/components/expenses/ReceiptScanSheet";
import {
  ensureExpensesHydrated,
  formatMoney,
  getExpensesSnapshot,
  getExpensesSyncError,
  getServerExpensesSnapshot,
  listActiveExpenses,
  markExpenseQboStubbed,
  qboStatusLabel,
  statusLabel,
  subscribeExpenses,
  voidExpense,
  type Expense,
  type ExpenseStatus,
} from "@/lib/expenses";
import { expenseAddedByName } from "@/lib/expense-job-fill";
import { getTeamSnapshot } from "@/lib/team";
import { getJob, getScheduleSnapshot, getServerScheduleSnapshot, subscribeSchedule } from "@/lib/schedule";

export function ExpensesPage() {
  const state = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const canManage = useCan("action.expensesManage");
  const canSeePrices = useCan("nav.priceBook");
  const [scanOpen, setScanOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ExpenseStatus | "all">("all");
  const [jobFilter, setJobFilter] = useState<string>("all");

  useEffect(() => {
    void ensureExpensesHydrated();
  }, []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const syncError = getExpensesSyncError();
  const rows = useMemo(() => {
    void state;
    if (!hydrated) return [];
    const all = listActiveExpenses();
    const q = query.trim().toLowerCase();
    return all.filter((expense) => {
      if (statusFilter !== "all" && expense.status !== statusFilter) return false;
      if (jobFilter !== "all" && expense.jobId !== jobFilter) return false;
      if (!q) return true;
      const job = expense.jobId ? getJob(expense.jobId) : null;
      return (
        expense.vendor.toLowerCase().includes(q) ||
        expense.category.toLowerCase().includes(q) ||
        expense.notes.toLowerCase().includes(q) ||
        (job?.title || "").toLowerCase().includes(q)
      );
    });
  }, [state, query, hydrated, statusFilter, jobFilter]);

  const jobOptions = useMemo(() => {
    void schedule;
    void state;
    const ids = new Set(
      listActiveExpenses()
        .map((expense) => expense.jobId)
        .filter((id): id is string => Boolean(id)),
    );
    return schedule.jobs
      .filter((job) => ids.has(job.id))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [schedule, state]);

  const totalCents = rows.reduce((sum, row) => sum + row.totalCents, 0);
  const linked = rows.filter((row) => row.jobId).length;
  const filtersOn =
    Boolean(query.trim()) || statusFilter !== "all" || jobFilter !== "all";

  return (
    <div
      className={`profile-page settings-page inventory-page expenses-page${hydrated ? " is-ready" : ""}`}
    >
      <header className="page-hero">
        <div>
          <p className="section-kicker">Ops</p>
          <h1 className="page-title">Expenses</h1>
          <p className="page-lede">Receipts live here, separate from Timesheets.</p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setScanOpen(true)}
          >
            Scan receipt
          </button>
        </div>
      </header>

      <div className="summary-grid">
        <div className="summary-tile">
          <p className="field-label">Open expenses</p>
          <p className="summary-value">{hydrated ? rows.length : "—"}</p>
        </div>
        {canSeePrices ? (
          <div className="summary-tile">
            <p className="field-label">Total</p>
            <p className="summary-value">{hydrated ? formatMoney(totalCents) : "—"}</p>
          </div>
        ) : null}
        <div className="summary-tile">
          <p className="field-label">Linked to jobs</p>
          <p className="summary-value">{hydrated ? linked : "—"}</p>
        </div>
      </div>

      {syncError ? (
        <p className="expenses-warn">
          {syncError}. Showing the last copy for this shop.
        </p>
      ) : null}

      <div className="inventory-toolbar expenses-toolbar">
        <label className="field inventory-search">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Vendor, job, notes…"
          />
        </label>
        <label className="field">
          <span className="field-label">Status</span>
          <select
            className="field-control"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as ExpenseStatus | "all")
            }
          >
            <option value="all">All statuses</option>
            <option value="saved">Saved</option>
            <option value="draft">Draft</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">Job</span>
          <select
            className="field-control"
            value={jobFilter}
            onChange={(e) => setJobFilter(e.target.value)}
          >
            <option value="all">All jobs</option>
            {jobOptions.map((job) => (
              <option key={job.id} value={job.id}>
                {job.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className="panel settings-panel">
        <header className="panel-head">
          <div>
            <h2 className="panel-title">Saved receipts</h2>
          </div>
        </header>

        {!hydrated ? (
          <p className="field-hint">Loading receipts…</p>
        ) : rows.length === 0 ? (
          <p className="field-hint">
            {filtersOn
              ? "No receipts match these filters."
              : "No expenses yet. Scan a receipt to add one."}
          </p>
        ) : (
          <div className="expenses-table-wrap">
            <table className="inventory-table expenses-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Vendor</th>
                  {canSeePrices ? <th>Total</th> : null}
                  <th>Job</th>
                  <th>Status</th>
                  <th>QBO</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((expense) => (
                  <ExpenseRow
                    key={expense.id}
                    expense={expense}
                    canManage={canManage}
                    canSeePrices={canSeePrices}
                    onVoid={() => {
                      void (async () => {
                        try {
                          await voidExpense(expense.id);
                          flash(`Voided ${expense.vendor}`);
                        } catch (err) {
                          flash(
                            err instanceof Error
                              ? err.message
                              : "This receipt was not saved.",
                          );
                        }
                      })();
                    }}
                    onStubQbo={() => {
                      void (async () => {
                        try {
                          await markExpenseQboStubbed(expense.id);
                          flash("Marked QBO stub — live push later");
                        } catch (err) {
                          flash(
                            err instanceof Error
                              ? err.message
                              : "This receipt was not saved.",
                          );
                        }
                      })();
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ReceiptScanSheet
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onSaved={(expense) =>
          flash(
            canSeePrices
              ? `Saved ${expense.vendor} · ${formatMoney(expense.totalCents, expense.currency)}`
              : `Saved ${expense.vendor}`,
          )
        }
      />

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

function ExpenseRow({
  expense,
  canManage,
  canSeePrices,
  onVoid,
  onStubQbo,
}: {
  expense: Expense;
  canManage: boolean;
  canSeePrices: boolean;
  onVoid: () => void;
  onStubQbo: () => void;
}) {
  const job = expense.jobId ? getJob(expense.jobId) : null;
  return (
    <tr>
      <td>{expense.expenseDate || "—"}</td>
      <td>
        <div className="expenses-vendor-cell">
          <strong>{expense.vendor || "Unknown vendor"}</strong>
          {expense.category ? (
            <span className="field-hint">{expense.category}</span>
          ) : null}
          <span className="field-hint">
            {expenseAddedByName(expense.createdByUserId, getTeamSnapshot().members)}
          </span>
          {expense.ocrMode === "live" ? (
            <span className="expenses-ocr-chip">OCR</span>
          ) : expense.ocrMode === "demo" ? (
            <span className="expenses-ocr-chip is-demo">Demo OCR</span>
          ) : null}
        </div>
      </td>
      {canSeePrices ? (
        <td>{formatMoney(expense.totalCents, expense.currency)}</td>
      ) : null}
      <td>
        {job ? (
          <Link href={`/jobs/${job.id}`} className="text-link">
            {job.title}
          </Link>
        ) : (
          "—"
        )}
      </td>
      <td>{statusLabel(expense.status)}</td>
      <td>{qboStatusLabel(expense.qboSyncStatus)}</td>
      <td>
        {canManage ? (
          <div className="expenses-row-actions">
            {expense.qboSyncStatus === "unlinked" ? (
              <button type="button" className="btn btn-ghost" onClick={onStubQbo}>
                Stub QBO
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" onClick={onVoid}>
              Void
            </button>
          </div>
        ) : null}
      </td>
    </tr>
  );
}
