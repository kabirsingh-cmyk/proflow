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
} from "@/lib/expenses";
import { getJob } from "@/lib/schedule";

export function ExpensesPage() {
  const state = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const canManage = useCan("action.expensesManage");
  const [scanOpen, setScanOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [query, setQuery] = useState("");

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
    const all = listActiveExpenses();
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((expense) => {
      const job = expense.jobId ? getJob(expense.jobId) : null;
      return (
        expense.vendor.toLowerCase().includes(q) ||
        expense.category.toLowerCase().includes(q) ||
        expense.notes.toLowerCase().includes(q) ||
        (job?.title || "").toLowerCase().includes(q)
      );
    });
  }, [state, query]);

  const totalCents = rows.reduce((sum, row) => sum + row.totalCents, 0);
  const linked = rows.filter((row) => row.jobId).length;

  return (
    <div
      className={`profile-page settings-page inventory-page expenses-page${hydrated ? " is-ready" : ""}`}
    >
      <section className="hero-band">
        <div>
          <p className="section-kicker">Ops · Costs</p>
          <h1 className="page-title">Expenses</h1>
          <p className="page-lede">
            Snap a supplier receipt — Document AI pulls vendor, date, and total.
            Attach to a job when it fits; QuickBooks push stays stubbed for now.
          </p>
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
      </section>

      <div className="summary-grid">
        <div className="summary-tile">
          <p className="field-label">Open expenses</p>
          <p className="summary-value">{rows.length}</p>
        </div>
        <div className="summary-tile">
          <p className="field-label">Total</p>
          <p className="summary-value">{formatMoney(totalCents)}</p>
        </div>
        <div className="summary-tile">
          <p className="field-label">Linked to jobs</p>
          <p className="summary-value">{linked}</p>
        </div>
      </div>

      {syncError ? (
        <p className="expenses-warn">
          Postgres sync: {syncError}. Local ledger still works.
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
      </div>

      <section className="panel settings-panel">
        <header className="panel-head">
          <div>
            <p className="section-kicker">Ledger</p>
            <h2 className="panel-title">Saved receipts</h2>
          </div>
        </header>

        {rows.length === 0 ? (
          <p className="field-hint">
            No expenses yet. Scan a receipt or use the Edwards HVAC demo seed
            after reload.
          </p>
        ) : (
          <div className="expenses-table-wrap">
            <table className="inventory-table expenses-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Vendor</th>
                  <th>Total</th>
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
                    onVoid={() => {
                      voidExpense(expense.id);
                      flash(`Voided ${expense.vendor}`);
                    }}
                    onStubQbo={() => {
                      markExpenseQboStubbed(expense.id);
                      flash("Marked QBO stub — live push later");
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
            `Saved ${expense.vendor} · ${formatMoney(expense.totalCents, expense.currency)}`,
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
  onVoid,
  onStubQbo,
}: {
  expense: Expense;
  canManage: boolean;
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
          {expense.ocrMode === "live" ? (
            <span className="expenses-ocr-chip">OCR</span>
          ) : expense.ocrMode === "demo" ? (
            <span className="expenses-ocr-chip is-demo">Demo OCR</span>
          ) : null}
        </div>
      </td>
      <td>{formatMoney(expense.totalCents, expense.currency)}</td>
      <td>
        {job ? (
          <Link href={`/schedule/${job.id}`} className="text-link">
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
