"use client";

import { useEffect, useRef, useState } from "react";
import {
  createExpense,
  suggestJobIdForExpense,
  type Expense,
  type ExpenseLineHint,
} from "@/lib/expenses";
import { getScheduleSnapshot } from "@/lib/schedule";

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
  warning?: string;
  configured?: boolean;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (expense: Expense) => void;
  /** Prefill job when opened from job detail. */
  lockedJobId?: string | null;
};

function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      const base64 = comma >= 0 ? result.slice(comma + 1) : result;
      resolve({ base64, mimeType: file.type || "image/jpeg" });
    };
    reader.readAsDataURL(file);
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [ocrMode, setOcrMode] = useState<"live" | "demo" | "manual" | null>(
    null,
  );
  const [fileName, setFileName] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string | null>(null);
  const [rawEntities, setRawEntities] =
    useState<Expense["rawEntities"]>(null);

  const [vendor, setVendor] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [total, setTotal] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [category, setCategory] = useState("Parts");
  const [notes, setNotes] = useState("");
  const [jobId, setJobId] = useState(lockedJobId || "");
  const [lineHints, setLineHints] = useState<ExpenseLineHint[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const jobs = getScheduleSnapshot().jobs.filter(
    (job) => job.kind === "job" && job.status !== "cancelled",
  );

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setError(null);
    setWarning(null);
    setOcrMode(null);
    setFileName(null);
    setMimeType(null);
    setRawEntities(null);
    setVendor("");
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setTotal("");
    setCurrency("USD");
    setCategory("Parts");
    setNotes("");
    setJobId(lockedJobId || "");
    setLineHints([]);
    setPreviewUrl(null);
  }, [open, lockedJobId]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!open) return null;

  async function runOcr(file: File) {
    setBusy(true);
    setError(null);
    setWarning(null);
    setFileName(file.name);
    setMimeType(file.type || "image/jpeg");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));

    try {
      const { base64, mimeType: mime } = await fileToBase64(file);
      const res = await fetch("/api/google/document-ai/expense", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentBase64: base64,
          mimeType: mime,
          fileName: file.name,
        }),
      });
      const data = (await res.json()) as ParsedPayload;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `OCR failed (${res.status})`);
      }

      setVendor(data.vendor || "");
      setExpenseDate(data.expenseDate || new Date().toISOString().slice(0, 10));
      setTotal(
        data.totalCents != null ? centsInput(data.totalCents) : "",
      );
      setCurrency(data.currency || "USD");
      setLineHints(data.lineHints || []);
      setRawEntities(data.rawEntities || null);
      setOcrMode(data.mode || "live");
      if (data.warning) setWarning(data.warning);

      if (!lockedJobId) {
        const suggested = suggestJobIdForExpense({
          vendor: data.vendor || "",
          lineHints: data.lineHints || [],
        });
        if (suggested) setJobId(suggested);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "OCR failed");
      setOcrMode("manual");
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const totalCents = parseCents(total);
    if (!vendor.trim()) {
      setError("Vendor is required");
      return;
    }
    if (totalCents <= 0) {
      setError("Enter a total greater than zero");
      return;
    }

    const expense = createExpense({
      vendor,
      expenseDate: expenseDate || null,
      totalCents,
      currency,
      category,
      lineHints,
      receiptMime: mimeType,
      receiptName: fileName,
      rawEntities,
      jobId: jobId || null,
      notes,
      status: "saved",
      ocrMode: ocrMode || "manual",
      qboSyncStatus: "unlinked",
      createdByName: "Greg Edwards",
    });
    onSaved(expense);
    onClose();
  }

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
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
            <p className="section-kicker">Receipt OCR</p>
            <h2 id="expenses-scan-title" className="panel-title">
              Scan receipt
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            disabled={busy}
          >
            Close
          </button>
        </header>

        <p className="page-lede expenses-sheet-lede">
          Upload a parts-house photo. Document AI fills vendor, date, total, and
          line hints — edit before saving.
        </p>

        <div className="expenses-upload-row">
          <input
            ref={inputRef}
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void runOcr(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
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

        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Receipt preview"
            className="expenses-receipt-preview"
          />
        ) : null}

        {warning ? <p className="expenses-warn">{warning}</p> : null}
        {error ? <p className="expenses-error">{error}</p> : null}
        {ocrMode ? (
          <p className="field-hint">
            Parse mode:{" "}
            {ocrMode === "live"
              ? "Document AI (live)"
              : ocrMode === "demo"
                ? "Demo fallback"
                : "Manual"}
          </p>
        ) : null}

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
              onChange={(e) => setExpenseDate(e.target.value)}
            />
          </label>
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
          <label className="field">
            <span className="field-label">Currency</span>
            <input
              className="field-control"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </label>
          <label className="field">
            <span className="field-label">Category</span>
            <input
              className="field-control"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Parts"
            />
          </label>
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

        {lineHints.length > 0 ? (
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
            disabled={busy}
            onClick={save}
          >
            Save expense
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
