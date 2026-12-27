"use client";

import { useEffect, useRef, useState } from "react";
import {
  createExpense,
  createExpenseId,
  expenseSamplesAllowed,
  uploadExpenseReceipt,
  type Expense,
  type ExpenseLineHint,
} from "@/lib/expenses";
import { suggestExpenseCategory } from "@/lib/backoffice/expense-build";
import { fillJobForExpense } from "@/lib/expense-job-fill";
import {
  RECEIPT_READ_FAILED,
  browserCanShowReceipt,
  receiptFileAllowed,
  receiptMimeType,
  shouldSkipReceiptRead,
  shrinkReceiptForRead,
} from "@/lib/expense-receipt";
import { getScheduleSnapshot, todayIsoDate } from "@/lib/schedule";
import { isFieldTech } from "@/lib/permissions";
import { linkedTeamMemberId } from "@/lib/timesheets";
import { getWorkspaceState } from "@/lib/workspace/store";

type ParsedPayload = {
  ok: boolean;
  error?: string;
  vendor?: string;
  expenseDate?: string | null;
  totalCents?: number | null;
  currency?: string;
  lineHints?: ExpenseLineHint[];
  rawEntities?: Expense["rawEntities"];
  mode?: "live" | "demo";
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (expense: Expense) => void;
  /** Prefill job when opened from job detail. */
  lockedJobId?: string | null;
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function centsInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

function parseCents(raw: string): number {
  const value = Number.parseFloat(raw.replace(/[^0-9.\-]/g, ""));
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function ReceiptScanSheet({
  open,
  onClose,
  onSaved,
  lockedJobId = null,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);
  const tech = isFieldTech(getWorkspaceState().membershipRole);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expenseId, setExpenseId] = useState("");
  const [ocrMode, setOcrMode] = useState<"live" | "demo" | "manual" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string | null>(null);
  const [rawEntities, setRawEntities] = useState<Expense["rawEntities"]>(null);
  const [readTotalCents, setReadTotalCents] = useState(0);
  const [savedPath, setSavedPath] = useState<string | null>(null);

  const [vendor, setVendor] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [total, setTotal] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [notes, setNotes] = useState("");
  const [jobId, setJobId] = useState(lockedJobId || "");
  const [lineHints, setLineHints] = useState<ExpenseLineHint[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const jobs = getScheduleSnapshot().jobs.filter(
    (job) => job.kind === "job" && job.status !== "cancelled",
  );

  const [sheetResetKey, setSheetResetKey] = useState<string | null>(null);
  const nextSheetResetKey = open ? `open:${lockedJobId ?? ""}` : "closed";
  if (nextSheetResetKey !== sheetResetKey) {
    setSheetResetKey(nextSheetResetKey);
    if (open) {
      setBusy(false);
      setSaving(false);
      setError(null);
      setExpenseId(createExpenseId());
      setOcrMode(null);
      setFile(null);
      setFileName(null);
      setMimeType(null);
      setRawEntities(null);
      setReadTotalCents(0);
      setSavedPath(null);
      setVendor("");
      setExpenseDate(todayIsoDate());
      setTotal("");
      setCurrency("USD");
      setNotes("");
      setJobId(lockedJobId || "");
      setLineHints([]);
      setPreviewUrl(null);
    }
  }

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  if (!open) return null;

  function applyJobFill(date: string) {
    if (lockedJobId) {
      setJobId(lockedJobId);
      return;
    }
    if (!tech) {
      setJobId("");
      return;
    }
    const filled = fillJobForExpense({
      memberId: linkedTeamMemberId(),
      expenseDate: date,
      today: todayIsoDate(),
      jobs: getScheduleSnapshot().jobs,
    });
    setJobId(filled || "");
  }

  async function runOcr(next: File) {
    const blocked = receiptFileAllowed(next);
    if (blocked) {
      setError(blocked);
      return;
    }
    setBusy(true);
    setError(null);
    setFile(next);
    setFileName(next.name);
    setMimeType(receiptMimeType(next.name, next.type));
    setSavedPath(null);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const preview = URL.createObjectURL(next);
    previewRef.current = preview;
    setPreviewUrl(preview);
    setVendor("");
    setTotal("");
    setReadTotalCents(0);
    setLineHints([]);
    setRawEntities(null);
    setCurrency("USD");

    try {
      const copy = await shrinkReceiptForRead(next);
      if (shouldSkipReceiptRead({ shrunk: copy.shrunk, byteLength: copy.blob.size })) {
        setOcrMode("manual");
        setError(RECEIPT_READ_FAILED);
        applyJobFill(expenseDate || todayIsoDate());
        return;
      }
      const base64 = await blobToBase64(copy.blob);
      const res = await fetch("/api/google/document-ai/expense", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentBase64: base64,
          mimeType: copy.mimeType,
          fileName: next.name,
          allowDemo: expenseSamplesAllowed(),
        }),
      });
      const data = (await res.json()) as ParsedPayload;
      if (!res.ok || !data.ok) {
        throw new Error(RECEIPT_READ_FAILED);
      }
      if (data.mode === "demo" && !expenseSamplesAllowed()) {
        setVendor("");
        setTotal("");
        setReadTotalCents(0);
        setLineHints([]);
        setRawEntities(null);
        throw new Error(RECEIPT_READ_FAILED);
      }

      const date = data.expenseDate || todayIsoDate();
      setVendor(data.vendor || "");
      setExpenseDate(date);
      setReadTotalCents(data.totalCents ?? 0);
      setTotal(data.totalCents != null ? centsInput(data.totalCents) : "");
      setCurrency(data.currency || "USD");
      setLineHints(data.lineHints || []);
      setRawEntities(data.rawEntities || null);
      const foundNothing =
        !data.vendor && data.totalCents == null && !(data.lineHints || []).length;
      setOcrMode(foundNothing ? "manual" : data.mode || "live");
      if (foundNothing) {
        setError(RECEIPT_READ_FAILED);
      }
      applyJobFill(date);
    } catch {
      setVendor("");
      setTotal("");
      setReadTotalCents(0);
      setLineHints([]);
      setRawEntities(null);
      setError(RECEIPT_READ_FAILED);
      setOcrMode("manual");
      applyJobFill(expenseDate || todayIsoDate());
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const totalCents = tech ? readTotalCents : parseCents(total);
    if (!vendor.trim()) {
      setError("Vendor is required");
      return;
    }
    if (!tech && totalCents <= 0) {
      setError("Enter a total greater than zero");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let receiptPath = savedPath;
      const workspace = getWorkspaceState();
      if (file && !receiptPath && workspace.orgId) {
        receiptPath = await uploadExpenseReceipt({ expenseId, file });
        setSavedPath(receiptPath);
      }
      const category =
        suggestExpenseCategory({
          vendor,
          notes,
          lineHints,
          currentCategory: "",
        }) || "Other";
      const expense = await createExpense({
        id: expenseId,
        vendor,
        expenseDate: expenseDate || null,
        totalCents,
        currency,
        category,
        lineHints,
        receiptMime: mimeType,
        receiptName: fileName,
        receiptPath,
        rawEntities,
        jobId: jobId || null,
        notes,
        status: "saved",
        ocrMode: ocrMode || "manual",
        qboSyncStatus: "unlinked",
      });
      onSaved(expense);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "This receipt was not saved.");
    } finally {
      setSaving(false);
    }
  }

  const showPreview = Boolean(previewUrl && browserCanShowReceipt(mimeType));

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy && !saving) onClose();
      }}
    >
      <div
        className="visit-complete-modal panel inventory-sheet expenses-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="expenses-scan-title"
      >
        <header className="panel-head">
          <div>
            <h2 id="expenses-scan-title" className="panel-title">
              Scan receipt
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            disabled={busy || saving}
          >
            Close
          </button>
        </header>

        <div className="expenses-upload-row">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const next = event.target.files?.[0];
              if (next) void runOcr(next);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || saving}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? "Reading…" : "Choose receipt"}
          </button>
          {fileName ? (
            <span className="field-hint">{fileName}</span>
          ) : (
            <span className="field-hint">JPG, PNG, or PDF</span>
          )}
        </div>

        {showPreview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl || ""}
            alt="Receipt preview"
            className="expenses-receipt-preview"
          />
        ) : previewUrl ? (
          <a className="text-link" href={previewUrl} target="_blank" rel="noreferrer">
            Open file
          </a>
        ) : (
          <p className="field-hint">No photo saved</p>
        )}

        {error ? <p className="expenses-error">{error}</p> : null}

        <div className="expenses-form-grid">
          <label className="field">
            <span className="field-label">Vendor</span>
            <input
              className="field-control"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="Johnstone Supply"
            />
          </label>
          <label className="field">
            <span className="field-label">Date</span>
            <input
              type="date"
              className="field-control"
              value={expenseDate}
              onChange={(e) => {
                setExpenseDate(e.target.value);
                applyJobFill(e.target.value);
              }}
            />
          </label>
          {tech ? null : (
            <label className="field">
              <span className="field-label">Total</span>
              <input
                className="field-control"
                inputMode="decimal"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                placeholder="186.45"
              />
            </label>
          )}
          {tech ? null : (
            <label className="field">
              <span className="field-label">Currency</span>
              <input
                className="field-control"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
              />
            </label>
          )}
          <label className="field">
            <span className="field-label">Job</span>
            <select
              className="field-control"
              value={jobId}
              disabled={Boolean(lockedJobId)}
              onChange={(e) => setJobId(e.target.value)}
            >
              <option value="">No job</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title} · {job.date}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!tech && lineHints.length > 0 ? (
          <div className="expenses-lines">
            <p className="section-kicker">Line hints</p>
            <ul>
              {lineHints.map((line, index) => (
                <li key={`${line.description}-${index}`}>
                  <span>{line.description || "Line"}</span>
                  <span>
                    {line.quantity != null ? `${line.quantity} × ` : ""}
                    {line.amountCents != null
                      ? `$${(line.amountCents / 100).toFixed(2)}`
                      : "—"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <label className="field">
          <span className="field-label">Notes</span>
          <textarea
            className="field-control"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional context for office"
          />
        </label>

        <div className="hero-actions expenses-sheet-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || saving}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save expense"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy || saving}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
