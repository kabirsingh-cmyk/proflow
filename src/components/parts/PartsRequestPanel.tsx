"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  qtyAt,
  searchItems,
  subscribeInventory,
  warehouseLocation,
} from "@/lib/inventory";
import {
  canScheduleReturnVisit,
  createPartsRequest,
  ensurePartsDemoSeeds,
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  getServerPartsRequestsSnapshot,
  lineDisplayName,
  linesForRequest,
  PARTS_LINE_STATUS_LABELS,
  PARTS_REQUEST_STATUS_LABELS,
  phaseLabel,
  requestForJob,
  scheduleReturnVisit,
  subscribePartsRequests,
  warehouseCanCoverLine,
  type DraftLineInput,
} from "@/lib/parts-requests";
import {
  addDaysIso,
  closeVisitPartsNeeded,
  todayIsoDate,
  type Job,
} from "@/lib/schedule";
import {
  effectiveStatus,
  formatQuoteNumber,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";
import {
  createOrOpenInvoiceForJob,
  formatInvoiceNumber,
} from "@/lib/invoices";

type DraftRow = DraftLineInput & { key: string };

type Props = {
  job: Job;
  actorName?: string;
  actorRole?: "tech" | "office";
  onFlash: (message: string) => void;
  onInvoice?: (invoiceId: string) => void;
};

export function PartsRequestPanel({
  job,
  actorName = "Tech",
  actorRole = "tech",
  onFlash,
  onInvoice,
}: Props) {
  const parts = useSyncExternalStore(
    subscribePartsRequests,
    getPartsRequestsSnapshot,
    getServerPartsRequestsSnapshot,
  );
  const inv = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const quotes = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );

  const [problemNotes, setProblemNotes] = useState(job.diagnoseNotes || "");
  const [query, setQuery] = useState("");
  const [freeText, setFreeText] = useState("");
  const [draftLines, setDraftLines] = useState<DraftRow[]>([]);
  const [returnDate, setReturnDate] = useState(() => addDaysIso(todayIsoDate(), 1));
  const [returnTime, setReturnTime] = useState("09:30");

  useEffect(() => {
    ensurePartsDemoSeeds();
    void ensurePartsRequestsHydrated();
  }, []);

  useEffect(() => {
    setProblemNotes(job.diagnoseNotes || "");
  }, [job.id, job.diagnoseNotes]);

  const request = requestForJob(parts, job.id);
  const lines = request ? linesForRequest(parts, request.id) : [];
  const quote = request?.quoteId
    ? quotes.quotes.find((q) => q.id === request.quoteId)
    : undefined;
  const gate = canScheduleReturnVisit(job.id);
  const wh = warehouseLocation(inv);

  const searchHits = useMemo(() => {
    const q = query.trim();
    if (!q) return inv.items.filter((i) => i.active).slice(0, 6);
    return searchItems(inv, q).slice(0, 10);
  }, [inv, query]);

  function addCatalog(itemId: string) {
    if (draftLines.some((l) => l.itemId === itemId)) return;
    setDraftLines((prev) => [
      ...prev,
      { key: `${itemId}-${Date.now()}`, itemId, qty: 1 },
    ]);
    setQuery("");
  }

  function addFreeText() {
    const name = freeText.trim();
    if (!name) return;
    setDraftLines((prev) => [
      ...prev,
      {
        key: `free-${Date.now()}`,
        itemId: null,
        freeTextName: name,
        qty: 1,
      },
    ]);
    setFreeText("");
  }

  function submitRequest() {
    const result = createPartsRequest({
      jobId: job.id,
      problemNotes,
      lines: draftLines.map((l) => ({
        itemId: l.itemId,
        freeTextName: l.freeTextName,
        qty: l.qty,
      })),
      requestedByName: actorName,
      requestedByRole: actorRole,
      submit: true,
    });
    if (!result.ok) {
      onFlash(result.reason);
      return;
    }
    setDraftLines([]);
    onFlash(
      result.request.quoteId
        ? "Parts request submitted · quote drafted at sell prices"
        : "Parts request submitted",
    );
  }

  function closePartsNeeded() {
    if (!request) {
      onFlash("Submit a parts request before closing Visit 1 as parts needed.");
      return;
    }
    closeVisitPartsNeeded(job.id, {
      visitNotes: problemNotes,
      diagnoseNotes: problemNotes,
      customerReportNotes:
        "Diagnostic complete — parts ordered / running. Return visit to follow after approval.",
    });

    // Visit 1 may invoice diagnostic fee (existing charges).
    if (job.customerId && job.charges.length) {
      const result = createOrOpenInvoiceForJob(job.id);
      if (result.ok) {
        onFlash(
          `Visit 1 closed · parts running · ${formatInvoiceNumber(result.invoice.number)}`,
        );
        onInvoice?.(result.invoice.id);
        return;
      }
    }
    onFlash("Visit 1 closed as parts needed — WO stays open.");
  }

  function onScheduleReturn() {
    const result = scheduleReturnVisit({
      jobId: job.id,
      date: returnDate,
      startTime: returnTime,
      durationMinutes: 90,
      assigneeId: job.assigneeId,
    });
    if (!result.ok) {
      onFlash(result.reason);
      return;
    }
    onFlash(
      `Visit ${result.job.currentVisitIndex} scheduled ${returnDate} ${returnTime} — same WO`,
    );
  }

  const visits = job.visits || [];
  const phase = job.workOrderPhase || "open";

  return (
    <section className="panel settings-panel visit-dense-panel parts-request-panel">
      <header className="panel-head panel-head-spread">
        <div>
          <p className="section-kicker">Parts loop</p>
          <h2 className="panel-title">
            {phaseLabel(phase)}
            {job.currentVisitIndex
              ? ` · Visit ${job.currentVisitIndex}`
              : ""}
          </h2>
        </div>
        <Link href="/parts-requests" className="text-link">
          Shop queue
        </Link>
      </header>

      <ol className="parts-visit-rail" aria-label="Visit slots">
        {Array.from({ length: 5 }, (_, i) => {
          const index = i + 1;
          const visit = visits.find((v) => v.index === index);
          const active = (job.currentVisitIndex || 1) === index;
          return (
            <li
              key={index}
              className={`parts-visit-slot${active ? " is-active" : ""}${
                visit?.outcome === "parts_needed" ? " is-parts" : ""
              }${visit?.status === "done" ? " is-done" : ""}`}
            >
              <strong>V{index}</strong>
              <span>
                {visit
                  ? visit.outcome === "parts_needed"
                    ? "Parts needed"
                    : visit.kind === "diagnose"
                      ? "Diagnose"
                      : visit.kind === "repair"
                        ? "Repair"
                        : "Follow-up"
                  : index === 1
                    ? "Diagnose"
                    : "—"}
              </span>
            </li>
          );
        })}
      </ol>

      <label className="field">
        <span className="field-label">Diagnose / problem notes</span>
        <textarea
          className="field-control"
          rows={3}
          value={problemNotes}
          onChange={(e) => setProblemNotes(e.target.value)}
          placeholder="What failed on site — notes for shop + quote…"
          disabled={Boolean(request && request.status !== "draft")}
        />
      </label>

      {!request || request.status === "draft" ? (
        <>
          <label className="field">
            <span className="field-label">Catalog search</span>
            <input
              className="field-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="SKU or name…"
              autoComplete="off"
            />
          </label>
          {(query.trim() || !draftLines.length) && (
            <ul className="job-parts-search-results">
              {searchHits.map((item) => {
                const available = wh ? qtyAt(inv, wh.id, item.id) : 0;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="job-parts-search-hit"
                      onClick={() => addCatalog(item.id)}
                    >
                      <span>
                        <strong>{item.sku}</strong> {item.name}
                      </span>
                      <span className="field-hint">
                        WH {available} ea · {formatMoney(item.priceCents)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="parts-freetext-row">
            <label className="field" style={{ flex: 1 }}>
              <span className="field-label">Unmatched free text</span>
              <input
                className="field-control"
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                placeholder="OEM harness / special order…"
              />
            </label>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={addFreeText}
              disabled={!freeText.trim()}
            >
              Add line
            </button>
          </div>

          {draftLines.length ? (
            <ul className="job-parts-lines">
              {draftLines.map((line) => {
                const item = line.itemId
                  ? inv.items.find((i) => i.id === line.itemId)
                  : undefined;
                return (
                  <li key={line.key} className="job-parts-line">
                    <div className="job-parts-line-top">
                      <div>
                        <strong>
                          {item?.sku || "Free text"}
                        </strong>{" "}
                        {item?.name || line.freeTextName}
                        <p className="field-hint">
                          Sell{" "}
                          {item
                            ? formatMoney(item.priceCents)
                            : "TBD on quote"}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        onClick={() =>
                          setDraftLines((prev) =>
                            prev.filter((l) => l.key !== line.key),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <label className="field">
                      <span className="field-label">Qty</span>
                      <input
                        className="field-control"
                        type="number"
                        min={1}
                        value={line.qty}
                        onChange={(e) =>
                          setDraftLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? {
                                    ...l,
                                    qty: Math.max(1, Number(e.target.value) || 1),
                                  }
                                : l,
                            ),
                          )
                        }
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="field-hint">
              Add catalog parts and/or free-text unmatched lines.
            </p>
          )}

          <div className="parts-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!draftLines.length || !problemNotes.trim()}
              onClick={submitRequest}
            >
              Submit parts request
            </button>
            <p className="field-hint">
              Always drafts a quote at inventory sell prices. Tech + office can
              submit.
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="parts-request-status-band">
            <span
              className={`status-badge status-parts-${request.status}`}
            >
              {PARTS_REQUEST_STATUS_LABELS[request.status]}
            </span>
            <span className="field-hint">
              by {request.requestedByName} ({request.requestedByRole})
            </span>
            {quote ? (
              <Link href={`/quotes/${quote.id}`} className="text-link">
                {formatQuoteNumber(quote.number)} · {effectiveStatus(quote)}
              </Link>
            ) : null}
          </div>

          <ul className="parts-request-lines">
            {lines.map((line) => {
              const cover = warehouseCanCoverLine(inv, line);
              return (
                <li key={line.id}>
                  <div>
                    <strong>{lineDisplayName(line, inv.items)}</strong>
                    <p className="field-hint">
                      {line.qty} ea · {formatMoney(line.unitPriceCents)} ·{" "}
                      {PARTS_LINE_STATUS_LABELS[line.status]}
                      {!line.itemId ? " · unmatched" : cover ? " · WH ok" : " · WH short"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          {(job.currentVisitIndex || 1) === 1 &&
          job.status !== "done" &&
          !visits.some((v) => v.outcome === "parts_needed") ? (
            <div className="parts-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={closePartsNeeded}
              >
                Close Visit 1 as parts needed
              </button>
              <p className="field-hint">
                Keeps this WO open. Diagnostic charges invoice now; parts bill on
                repair Complete.
              </p>
            </div>
          ) : null}

          {visits.some((v) => v.outcome === "parts_needed") &&
          (job.currentVisitIndex || 1) === 1 ? (
            <div className="parts-return-schedule">
              <p className="section-kicker">Return visit (same WO)</p>
              {!gate.ok ? (
                <p className="field-hint parts-lock-hint">{gate.reason}</p>
              ) : (
                <>
                  <div className="parts-return-fields">
                    <label className="field">
                      <span className="field-label">Date</span>
                      <input
                        className="field-control"
                        type="date"
                        value={returnDate}
                        onChange={(e) => setReturnDate(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Start</span>
                      <input
                        className="field-control"
                        type="time"
                        value={returnTime}
                        onChange={(e) => setReturnTime(e.target.value)}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={onScheduleReturn}
                  >
                    Schedule Visit {(job.currentVisitIndex || 1) + 1}
                  </button>
                </>
              )}
            </div>
          ) : null}

          {job.workOrderPhase === "return_scheduled" ||
          (job.currentVisitIndex || 1) > 1 ? (
            <p className="field-hint">
              Return Visit {job.currentVisitIndex} is on the board — Complete
              consumes parts onto the invoice at sell price.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
