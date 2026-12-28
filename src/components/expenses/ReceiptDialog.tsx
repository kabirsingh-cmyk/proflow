"use client";

import { useEffect, useRef, useState } from "react";
import { AppDialog } from "@/components/AppDialog";
import { suggestExpenseCategory } from "@/lib/backoffice/expense-build";
import { displayName, getCustomersSnapshot } from "@/lib/customers";
import {
  expenseJobFill,
  expenseAddedByName,
} from "@/lib/expense-job-fill";
import {
  expenseJobOptions,
  jobChoice,
  jobChoiceValue,
} from "@/lib/expense-month";
import {
  browserCanShowReceipt,
} from "@/lib/expense-receipt";
import {
  createExpense,
  signedExpenseReceiptUrl,
  updateExpense,
  uploadExpenseReceipt,
  voidExpense,
  type Expense,
  type ExpenseLineHint,
  type ExpensePatch,
} from "@/lib/expenses";
import { getScheduleSnapshot, todayIsoDate } from "@/lib/schedule";
import { getTeamSnapshot } from "@/lib/team";
import { linkedTeamMemberId } from "@/lib/timesheets";
import { getWorkspaceState } from "@/lib/workspace/store";

export type ReceiptDraft = {
  expenseId: string;
  vendor: string;
  expenseDate: string;
  totalCents: number;
  currency: string;
  notes: string;
  jobId: string | null;
  isShopCost: boolean;
  lineHints: ExpenseLineHint[];
  rawEntities: Expense["rawEntities"];
  ocrMode: Expense["ocrMode"];
  file: File | null;
  previewUrl: string | null;
  mimeType: string | null;
  fileName: string | null;
  readError: string | null;
  runningVisit: boolean;
};

type Props = {
  draft: ReceiptDraft;
  existing: Expense | null;
  tech: boolean;
  lockedJobId?: string | null;
  onClose: () => void;
  onSaved: (expense: Expense) => void;
  onRemoved?: () => void;
};

function centsInput(cents: number): string {
  if (!cents) return "";
  return (cents / 100).toFixed(2);
}

function parseCents(raw: string): number {
  const value = Number.parseFloat(raw.replace(/[^0-9.\-]/g, ""));
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

function customerLabel(customerId: string | null): string {
  if (!customerId) return "";
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === customerId,
  );
  return customer ? displayName(customer) : "";
}

function jobLabel(job: { title: string; customerId: string | null }): string {
  const customer = customerLabel(job.customerId);
  return customer ? `${job.title} · ${customer}` : job.title;
}

export function ReceiptDialog({
  draft,
  existing,
  tech,
  lockedJobId = null,
  onClose,
  onSaved,
  onRemoved,
}: Props) {
  const savingRef = useRef(false);
  const personChoseJob = useRef(
    Boolean(lockedJobId || existing?.jobId || existing?.isShopCost),
  );
  const removeArmedAt = useRef(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(draft.readError);
  const [vendor, setVendor] = useState(draft.vendor);
  const [expenseDate, setExpenseDate] = useState(draft.expenseDate);
  const [total, setTotal] = useState(centsInput(draft.totalCents));
  const [notes, setNotes] = useState(draft.notes);
  const [jobValue, setJobValue] = useState(
    jobChoiceValue(lockedJobId || draft.jobId, draft.isShopCost),
  );
  const [removeAsk, setRemoveAsk] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(
    existing?.receiptPath ?? null,
  );
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [photoLoad, setPhotoLoad] = useState<{
    path: string;
    attempt: number;
    status: "ready" | "failed";
  } | null>(null);
  const [photoAttempt, setPhotoAttempt] = useState(0);
  const [runningVisit, setRunningVisit] = useState(draft.runningVisit);

  const today = todayIsoDate();
  const jobs = expenseJobOptions(
    getScheduleSnapshot().jobs,
    today,
    existing?.jobId || lockedJobId || draft.jobId,
  );

  useEffect(() => {
    const path = existing?.receiptPath;
    if (!path || draft.previewUrl) return;
    let cancelled = false;
    void signedExpenseReceiptUrl(path)
      .then((url) => {
        if (cancelled) return;
        setSignedUrl(url);
        setPhotoLoad({ path, attempt: photoAttempt, status: "ready" });
      })
      .catch(() => {
        if (cancelled) return;
        setSignedUrl(null);
        setPhotoLoad({ path, attempt: photoAttempt, status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [existing?.receiptPath, draft.previewUrl, photoAttempt]);

  function closeIfIdle() {
    if (savingRef.current) return;
    onClose();
  }

  function chooseJob(value: string) {
    personChoseJob.current = true;
    setRunningVisit(false);
    setJobValue(value);
  }

  function onDateChange(next: string) {
    setExpenseDate(next);
    if (lockedJobId || personChoseJob.current) return;
    if (!tech) return;
    const fill = expenseJobFill({
      memberId: linkedTeamMemberId(),
      expenseDate: next,
      today,
      jobs: getScheduleSnapshot().jobs,
    });
    setJobValue(fill.jobId || "");
    setRunningVisit(fill.running);
  }

  const suggestion =
    !tech && !lockedJobId
      ? expenseJobFill({
          memberId: existing
            ? getTeamSnapshot().members.find(
                (member) => member.authUserId === existing.createdByUserId,
              )?.id ?? null
            : linkedTeamMemberId(),
          expenseDate: expenseDate || today,
          today,
          jobs: getScheduleSnapshot().jobs,
        })
      : { jobId: null, running: false };
  const suggestedJob = suggestion.jobId
    ? getScheduleSnapshot().jobs.find((job) => job.id === suggestion.jobId)
    : null;

  const savedPhotoPath =
    existing?.receiptPath && !draft.previewUrl ? existing.receiptPath : null;
  const photoReady =
    Boolean(savedPhotoPath) &&
    photoLoad?.path === savedPhotoPath &&
    photoLoad.attempt === photoAttempt &&
    photoLoad.status === "ready";
  const photoStatus = !savedPhotoPath
    ? "none"
    : photoReady
      ? "ready"
      : photoLoad?.path === savedPhotoPath &&
          photoLoad.attempt === photoAttempt &&
          photoLoad.status === "failed"
        ? "failed"
        : "loading";
  const preview = draft.previewUrl || (photoReady ? signedUrl : null);
  const mime = draft.mimeType || existing?.receiptMime || null;
  const canShow = Boolean(preview && browserCanShowReceipt(mime));

  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (!vendor.trim()) {
        setError("Store is required.");
        return;
      }
      if (!tech) {
        if (!expenseDate) {
          setError("Date is required.");
          return;
        }
        if (expenseDate > today) {
          setError("The date cannot be in the future.");
          return;
        }
      }
      const choice = jobChoice(lockedJobId || jobValue);
      const totalCents = tech
        ? existing
          ? existing.totalCents
          : draft.totalCents
        : parseCents(total);
      if (!tech && !existing && totalCents <= 0) {
        setError("Enter a total greater than zero.");
        return;
      }

      let receiptPath = savedPath;
      const workspace = getWorkspaceState();
      if (draft.file && !receiptPath && workspace.orgId) {
        receiptPath = await uploadExpenseReceipt({
          expenseId: draft.expenseId,
          file: draft.file,
        });
        setSavedPath(receiptPath);
      }

      if (!existing) {
        const category =
          suggestExpenseCategory({
            vendor,
            notes,
            lineHints: draft.lineHints,
            currentCategory: "",
          }) || "Other";
        const expense = await createExpense({
          id: draft.expenseId,
          vendor,
          expenseDate:
            !expenseDate || expenseDate > today ? today : expenseDate,
          totalCents: tech ? draft.totalCents : totalCents,
          currency: draft.currency || "USD",
          category,
          lineHints: draft.lineHints,
          receiptMime: draft.mimeType,
          receiptName: draft.fileName,
          receiptPath,
          rawEntities: draft.rawEntities,
          jobId: choice.jobId,
          isShopCost: choice.isShopCost,
          notes,
          status: "saved",
          ocrMode: draft.ocrMode || "manual",
        });
        onSaved(expense);
        onClose();
        return;
      }

      const patch: ExpensePatch = {};
      if (vendor.trim() !== existing.vendor) patch.vendor = vendor.trim();
      if (!tech && expenseDate !== (existing.expenseDate || "")) {
        patch.expenseDate = expenseDate;
      }
      if (!tech && totalCents !== existing.totalCents) {
        patch.totalCents = totalCents;
      }
      if (notes !== existing.notes) patch.notes = notes;
      if (
        choice.jobId !== existing.jobId ||
        choice.isShopCost !== existing.isShopCost
      ) {
        patch.jobId = choice.jobId;
        patch.isShopCost = choice.isShopCost;
      }
      if (Object.keys(patch).length === 0) {
        onClose();
        return;
      }
      const saved = await updateExpense(existing.id, patch);
      if (!saved) throw new Error("This receipt was not saved.");
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "This receipt was not saved.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function remove() {
    if (!existing || savingRef.current) return;
    if (!removeAsk) {
      setRemoveAsk(true);
      removeArmedAt.current = Date.now();
      return;
    }
    if (Date.now() - removeArmedAt.current < 500) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const removed = await voidExpense(existing.id);
      if (!removed) throw new Error("This receipt was not saved.");
      onRemoved?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "This receipt was not saved.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const addedBy = existing
    ? expenseAddedByName(existing.createdByUserId, getTeamSnapshot().members)
    : null;
  const title = existing ? "Receipt" : "Check the receipt";
  const jobField = (
    <>
      <label className="field">
        <span className="field-label">Job</span>
        <select
          className="field-control"
          value={lockedJobId || jobValue}
          disabled={Boolean(lockedJobId) || saving}
          onChange={(event) => chooseJob(event.target.value)}
        >
          <option value="">Choose a job</option>
          {tech ? null : <option value="shop">Shop cost, no job</option>}
          {jobs.map((job) => (
            <option key={job.id} value={job.id}>
              {jobLabel(job)}
            </option>
          ))}
          {tech ? <option value="shop">Not for a job</option> : null}
        </select>
      </label>
      {tech && runningVisit ? (
        <p className="field-hint">You are on this visit now</p>
      ) : null}
      {!tech && suggestedJob && !jobValue ? (
        <button
          type="button"
          className="btn btn-ghost expenses-suggestion"
          disabled={saving}
          onClick={() => chooseJob(suggestedJob.id)}
        >
          Suggested: {jobLabel(suggestedJob)}
        </button>
      ) : null}
    </>
  );

  return (
    <AppDialog title={title} onClose={closeIfIdle}>
      {addedBy ? (
        <p className="field-hint expenses-added-by">Added by {addedBy}</p>
      ) : null}
      <div className="expenses-receipt-layout">
        <div className="expenses-receipt-photo">
          {canShow ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview || ""}
              alt="Receipt"
              className="expenses-receipt-preview"
            />
          ) : preview ? (
            <a className="text-link" href={preview} target="_blank" rel="noreferrer">
              Open file
            </a>
          ) : photoStatus === "loading" ? (
            <p className="field-hint">Loading photo…</p>
          ) : photoStatus === "failed" ? (
            <div>
              <p className="field-hint">Couldn&apos;t load the photo</p>
              <button
                type="button"
                className="btn"
                onClick={() => setPhotoAttempt((count) => count + 1)}
              >
                Try again
              </button>
            </div>
          ) : (
            <p className="field-hint">No photo saved</p>
          )}
        </div>
        <div className="expenses-receipt-form">
          {error ? (
            <p className="expenses-error" role="alert">
              {error}
            </p>
          ) : null}
          {tech ? jobField : null}
          <label className="field">
            <span className="field-label">Store</span>
            <input
              className="field-control"
              value={vendor}
              onChange={(event) => setVendor(event.target.value)}
            />
          </label>
          {tech ? null : (
            <label className="field">
              <span className="field-label">Date</span>
              <input
                type="date"
                className="field-control"
                value={expenseDate}
                max={expenseDate > today ? undefined : today}
                onChange={(event) => onDateChange(event.target.value)}
              />
            </label>
          )}
          {tech ? null : (
            <label className="field">
              <span className="field-label">Total</span>
              <input
                className="field-control"
                inputMode="decimal"
                value={total}
                onChange={(event) => setTotal(event.target.value)}
                placeholder="0.00"
              />
            </label>
          )}
          {tech ? null : jobField}
          <label className="field">
            <span className="field-label">What was it for?</span>
            <textarea
              className="field-control"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <div className="timesheets-dialog-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void save()}
            >
              Save
            </button>
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={closeIfIdle}
            >
              Cancel
            </button>
            {existing && !tech ? (
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => void remove()}
              >
                {removeAsk ? "Yes, remove it" : "Remove"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </AppDialog>
  );
}

export function emptyReceiptDraft(expenseId: string): ReceiptDraft {
  return {
    expenseId,
    vendor: "",
    expenseDate: todayIsoDate(),
    totalCents: 0,
    currency: "USD",
    notes: "",
    jobId: null,
    isShopCost: false,
    lineHints: [],
    rawEntities: null,
    ocrMode: "manual",
    file: null,
    previewUrl: null,
    mimeType: null,
    fileName: null,
    readError: null,
    runningVisit: false,
  };
}
