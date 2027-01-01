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
import { putBackJobPart, subscribeInventory } from "@/lib/inventory";

/** Tells the office when parts used on the job are not billed. */
export function UnbilledPartsNotice({
  invoice,
  jobId: jobIdProp,
  onFlash,
}: {
  invoice?: Invoice | null;
  jobId?: string;
  onFlash: (message: string) => void;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<InvoiceLineItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [stockTick, setStockTick] = useState(0);
  const jobId = invoice ? partsJobId(invoice) : (jobIdProp ?? null);

  useEffect(() => subscribeInventory(() => setStockTick((tick) => tick + 1)), []);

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
  }, [jobId, invoice?.lineItems, stockTick]);

  async function add() {
    if (!jobId || !invoice) return;
    setAdding(true);
    try {
      // Check again: someone may have billed them since this page loaded.
      const fresh = await loadUnbilledPartLines(jobId);
      const updated = await addPartLinesToDraft(invoice, fresh);
      const added = fresh.some((line) =>
        updated.lineItems.some(
          (row) => row.inventoryMovementId === line.inventoryMovementId,
        ),
      );
      onFlash(
        !fresh.length
          ? "Already billed"
          : added
            ? "Parts added to the invoice"
            : canAddPartLines(updated)
              ? "Parts didn't save. Try again."
              : "The invoice was just sent or paid, so the parts weren't added",
      );
      setStockTick((tick) => tick + 1);
    } catch {
      onFlash("Couldn't load the parts. Try again.");
    } finally {
      setAdding(false);
    }
  }

  async function billSeparately() {
    if (!invoice) return;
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
  if (!invoice) {
    return (
      <p className="module-sync-error no-print" role="status">
        {lines.length} {one ? "part" : "parts"} used on this job{" "}
        {one ? "isn't" : "aren't"} billed yet. Create the invoice to add{" "}
        {one ? "it" : "them"}.
        {lines.map((line) =>
          line.inventoryMovementId ? (
            <button
              key={line.inventoryMovementId}
              type="button"
              className="btn btn-ghost btn-tiny"
              disabled={adding}
              onClick={() => {
                if (!jobId || !line.inventoryMovementId) return;
                setAdding(true);
                void putBackJobPart({
                  jobId,
                  movementId: line.inventoryMovementId,
                }).then((result) => {
                  setAdding(false);
                  onFlash(result.ok ? "Part put back" : result.reason);
                  if (result.ok) setStockTick((tick) => tick + 1);
                });
              }}
            >
              {line.description.replace(/^Parts — /, "").replace(/ \([^)]*\)$/, "")} × {line.quantity}{" "}
              Not used, put back
            </button>
          ) : null,
        )}
      </p>
    );
  }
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
      {lines.map((line) =>
        line.inventoryMovementId ? (
          <button
            key={line.inventoryMovementId}
            type="button"
            className="btn btn-ghost btn-tiny"
            disabled={adding}
            onClick={() => {
              if (!jobId || !line.inventoryMovementId) return;
              setAdding(true);
              void putBackJobPart({
                jobId,
                movementId: line.inventoryMovementId,
              }).then((result) => {
                setAdding(false);
                onFlash(result.ok ? "Part put back" : result.reason);
                if (result.ok) setStockTick((tick) => tick + 1);
              });
            }}
          >
            {line.description.replace(/^Parts — /, "").replace(/ \([^)]*\)$/, "")} × {line.quantity}{" "}
            Not used, put back
          </button>
        ) : null,
      )}
    </p>
  );
}
