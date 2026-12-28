"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { AppDialog } from "@/components/AppDialog";
import {
  emptyReceiptDraft,
  ReceiptDialog,
  type ReceiptDraft,
} from "@/components/expenses/ReceiptDialog";
import { readExpenseReceipt } from "@/components/expenses/readReceipt";
import { expenseDateLabel, expenseDay } from "@/lib/expense-month";
import { receiptFileAllowed } from "@/lib/expense-receipt";
import {
  createExpenseId,
  ensureExpensesHydrated,
  expensesForJob,
  formatMoney,
  getExpensesLoadState,
  getExpensesSnapshot,
  getServerExpensesLoadState,
  getServerExpensesSnapshot,
  subscribeExpenses,
  type Expense,
} from "@/lib/expenses";
import { isFieldTech } from "@/lib/permissions";
import { getTeamSnapshot, memberDisplayName } from "@/lib/team";
import { linkedTeamMemberId } from "@/lib/timesheets";
import { getWorkspaceState } from "@/lib/workspace/store";

type Props = {
  jobId: string;
  compact?: boolean;
};

export function JobExpensesPanel({ jobId, compact }: Props) {
  const canSee = useCan("nav.expenses");
  const canSeePrices = useCan("nav.priceBook");
  const tech = isFieldTech(getWorkspaceState().membershipRole);
  const state = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const [addOpen, setAddOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [existing, setExisting] = useState<Expense | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [phone, setPhone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const readId = useRef(0);
  const load = useSyncExternalStore(
    subscribeExpenses,
    getExpensesLoadState,
    getServerExpensesLoadState,
  );

  useEffect(() => {
    void ensureExpensesHydrated();
  }, [jobId]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const rows = useMemo(() => {
    void state;
    const onJob = expensesForJob(jobId);
    if (!tech) return onJob;
    const workspace = getWorkspaceState();
    if (workspace.userId) {
      return onJob.filter((expense) => expense.createdByUserId === workspace.userId);
    }
    const memberId = linkedTeamMemberId();
    const member = getTeamSnapshot().members.find((row) => row.id === memberId);
    const name = member ? memberDisplayName(member) : "";
    if (!name) return [];
    return onJob.filter((expense) => expense.createdByName === name);
  }, [jobId, state, tech]);

  const totalCents = rows.reduce((sum, row) => sum + row.totalCents, 0);
  const firstLoad = load.phase === "loading" && !load.hasSavedCopy;
  const loadFailedEmpty = load.phase === "error" && !load.hasSavedCopy;

  if (!canSee) return null;

  function cancelRead() {
    readId.current += 1;
    setReading(false);
  }

  function closeAdd() {
    setAddOpen(false);
    setPageError(null);
  }

  async function startPhoto(file: File) {
    const blocked = receiptFileAllowed(file);
    if (blocked) {
      setPageError(blocked);
      if (!draft) setAddOpen(true);
      return;
    }
    const id = ++readId.current;
    setAddOpen(false);
    setReading(true);
    setPageError(null);
    const previewUrl = URL.createObjectURL(file);
    const read = await readExpenseReceipt(file);
    if (id !== readId.current) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    setExisting(null);
    setDraft({
      ...emptyReceiptDraft(createExpenseId()),
      vendor: read.vendor,
      expenseDate: read.expenseDate,
      totalCents: tech ? read.totalCents : read.totalCents,
      currency: read.currency,
      notes: read.lineHints[0]?.description || "",
      lineHints: read.lineHints,
      rawEntities: read.rawEntities,
      ocrMode: read.ocrMode,
      file,
      previewUrl,
      mimeType: read.mimeType,
      fileName: read.fileName,
      readError: read.error,
      jobId,
    });
    setReading(false);
  }

  function openReceipt(expense: Expense) {
    setExisting(expense);
    setDraft({
      ...emptyReceiptDraft(expense.id),
      vendor: expense.vendor,
      expenseDate: expense.expenseDate || expenseDay(expense),
      totalCents: tech ? 0 : expense.totalCents,
      currency: expense.currency,
      notes: expense.notes,
      jobId: expense.jobId,
      isShopCost: expense.isShopCost,
      lineHints: tech ? [] : expense.lineHints,
      mimeType: expense.receiptMime,
      fileName: expense.receiptName,
    });
  }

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
            onClick={() => setAddOpen(true)}
          >
            Scan receipt
          </button>
          <Link href="/expenses" className="text-link">
            All expenses
          </Link>
        </div>
      </div>

      {load.phase === "error" && load.hasSavedCopy ? (
        <p className="expenses-warn">
          {load.error}. Showing the last copy for this shop.
        </p>
      ) : null}
      {loadFailedEmpty ? (
        <p className="expenses-error" role="alert">
          {load.error}
        </p>
      ) : null}
      {pageError ? (
        <p className="expenses-error" role="alert">
          {pageError}
        </p>
      ) : null}
      {firstLoad ? (
        <p className="job-cost-empty">Loading receipts…</p>
      ) : loadFailedEmpty ? null : rows.length === 0 ? (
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
                <button
                  type="button"
                  className="text-link expenses-store"
                  onClick={() => openReceipt(expense)}
                >
                  {expense.vendor || "No store"}
                </button>
                <span className="field-hint">
                  {expense.expenseDate
                    ? expenseDateLabel(expense.expenseDate)
                    : "No date"}
                </span>
                {canSeePrices ? (
                  <span>{formatMoney(expense.totalCents, expense.currency)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={
          phone
            ? "image/*"
            : "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        }
        capture={phone ? "environment" : undefined}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void startPhoto(file);
          event.target.value = "";
        }}
      />

      {addOpen ? (
        <AppDialog title="Add receipt" onClose={closeAdd}>
          {pageError ? (
            <p className="expenses-error" role="alert">
              {pageError}
            </p>
          ) : null}
          <div className="timesheets-dialog-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileRef.current?.click()}
            >
              {phone ? "Take a photo" : "Choose a photo or PDF"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                closeAdd();
                setExisting(null);
                setDraft({ ...emptyReceiptDraft(createExpenseId()), jobId });
              }}
            >
              Type it in instead
            </button>
            <button type="button" className="btn" onClick={closeAdd}>
              Cancel
            </button>
          </div>
        </AppDialog>
      ) : null}

      {reading ? (
        <AppDialog title="Reading…" onClose={cancelRead}>
          <p>Reading…</p>
        </AppDialog>
      ) : null}

      {draft ? (
        <ReceiptDialog
          draft={draft}
          existing={existing}
          tech={tech}
          lockedJobId={existing ? null : jobId}
          onClose={() => {
            if (draft.previewUrl) URL.revokeObjectURL(draft.previewUrl);
            setDraft(null);
            setExisting(null);
          }}
          onSaved={() => undefined}
        />
      ) : null}
    </section>
  );
}
