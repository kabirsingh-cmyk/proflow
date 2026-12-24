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
  const canSeePrices = useCan("nav.priceBook");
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
    if (!hydrated) return [];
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
  }, [state, query, hydrated]);

  const totalCents = rows.reduce((sum, row) => sum + row.totalCents, 0);
  const linked = rows.filter((row) => row.jobId).length;

  return (
    <div
      className={`inventory-page expenses-page${hydrated ? " is-ready" : ""}`}
    >
      <section className="hero-band">
        <div />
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
            <h2 className="panel-title">Saved receipts</h2>
          </div>
        </header>

        {!hydrated ? (
          <p className="field-hint">Loading receipts…</p>
        ) : rows.length === 0 ? (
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
