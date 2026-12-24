"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  addPartLinesToDraft,
  canAddPartLines,
  type Invoice,
  type InvoiceLineItem,
} from "@/lib/invoices";
import {
  createPartsInvoice,
  loadUnbilledPartLines,
  partsJobId,
} from "@/lib/job-parts-billing";

/** Tells the office when parts used on the job are not billed. */
export function UnbilledPartsNotice({
  invoice,
  onFlash,
}: {
  invoice: Invoice;
  onFlash: (message: string) => void;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<InvoiceLineItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const jobId = partsJobId(invoice);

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
      const updated = addPartLinesToDraft(invoice, fresh);
      onFlash(
        !fresh.length
          ? "Already billed"
          : canAddPartLines(updated)
            ? "Parts added to the invoice"
            : "The invoice was just sent or paid, so the parts weren't added",
      );
    } catch {
      onFlash("Couldn't load the parts. Try again.");
    } finally {
      setAdding(false);
    }
  }

  async function billSeparately() {
    setAdding(true);
    const result = await createPartsInvoice(invoice);
    setAdding(false);
    if (result.ok) router.push(`/invoices/${result.invoice.id}`);
    else onFlash(result.reason ?? "Invoice didn't save.");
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
      {one ? "isn't" : "aren't"} billed yet.{" "}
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
        <>
          The job&apos;s invoice is already{" "}
          {invoice.status === "draft" ? "partly paid" : invoice.status}.{" "}
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            disabled={adding}
            onClick={() => void billSeparately()}
          >
            New invoice for {one ? "part" : "parts"}
          </button>
        </>
      )}
    </p>
  );
}
