"use client";

import { useEffect, useState } from "react";
import {
  addPartLinesToDraft,
  canAddPartLines,
  type Invoice,
  type InvoiceLineItem,
} from "@/lib/invoices";
import { loadUnbilledPartLines } from "@/lib/job-parts-billing";

/** Tells the office when parts used on the job are not on its invoice. */
export function UnbilledPartsNotice({
  invoice,
  onFlash,
}: {
  invoice: Invoice;
  onFlash: (message: string) => void;
}) {
  const [lines, setLines] = useState<InvoiceLineItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const jobId =
    invoice.status === "void" ||
    invoice.changeOrderId ||
    invoice.isRetentionRelease
      ? null
      : invoice.jobId;

  useEffect(() => {
    let cancelled = false;
    void (jobId ? loadUnbilledPartLines(jobId) : Promise.resolve([])).then(
      (next) => {
        if (cancelled) return;
        setLines(next);
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [jobId, invoice.lineItems]);

  async function add() {
    if (!jobId) return;
    setAdding(true);
    try {
      // Check again: someone may have billed them since this page loaded.
      const fresh = await loadUnbilledPartLines(jobId);
      addPartLinesToDraft(invoice, fresh);
      onFlash(fresh.length ? "Parts added to the invoice" : "Already billed");
    } catch {
      onFlash("Couldn't load the parts. Try again.");
    } finally {
      setAdding(false);
    }
  }

  if (failed) {
    return (
      <p className="module-sync-error no-print" role="status">
        Couldn&apos;t check for parts used on this job. Reload before sending.
      </p>
    );
  }
  if (!lines.length) return null;
  const one = lines.length === 1;
  return (
    <p className="module-sync-error no-print" role="status">
      {lines.length} {one ? "part" : "parts"} used on this job{" "}
      {one ? "isn't" : "aren't"} on this invoice.{" "}
      {canAddPartLines(invoice) ? (
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          disabled={adding}
          onClick={() => void add()}
        >
          {one ? "Add part" : "Add parts"}
        </button>
      ) : (
        `This invoice is already ${invoice.status === "draft" ? "partly paid" : invoice.status}, so ${one ? "it wasn't" : "they weren't"} added.`
      )}
    </p>
  );
}
