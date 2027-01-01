"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  getInventorySnapshot,
  getServerInventorySnapshot,
  qtyAt,
  searchItems,
  stockLocationLabel,
  subscribeInventory,
  truckForMember,
  warehouseLocation,
} from "@/lib/inventory";
import { SkuScanField } from "@/components/inventory/SkuScanField";
import {
  createPartsRequest,
  ensurePartsDemoSeeds,
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  getServerPartsRequestsSnapshot,
  lineDisplayName,
  linesForRequest,
  PARTS_LINE_STATUS_LABELS,
  PARTS_REQUEST_STATUS_LABELS,
  partsCanCoverLine,
  phaseLabel,
  requestForJob,
  returnVisitGate,
  scheduleReturnVisit,
  subscribePartsRequests,
  warehouseCanCoverLine,
  type DraftLineInput,
} from "@/lib/parts-requests";
import {
  addDaysIso,
  closeVisitPartsNeeded,
  linkVisitInvoice,
  todayIsoDate,
  upsertJob,
  WAITING_RETURN_VISIT_REASON,
  type Job,
} from "@/lib/schedule";
import {
  effectiveStatus,
  formatQuoteNumber,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";
import { getCustomersSnapshot } from "@/lib/customers";
import { deliverQuoteSend } from "@/lib/quote-send";
import {
  createOrOpenInvoiceForJob,
  formatInvoiceNumber,
} from "@/lib/invoices";
import {
  DEFAULT_PRICE_BOOK_ITEMS,
  getPriceBookItem,
  getPriceBookSnapshot,
  getServerPriceBookSnapshot,
  partPriceLabel,
  priceBookReady,
  subscribePriceBook,
} from "@/lib/price-book";
import { createEntityId, orgScopedSeedId } from "@/lib/ids";
import { getWorkspaceState } from "@/lib/workspace/store";

type DraftRow = DraftLineInput & { key: string };

type Props = {
  job: Job;
  actorName?: string;
  actorRole?: "tech" | "office";
  onFlash: (message: string) => void;
  onInvoice?: (invoiceId: string) => void;
};

function visitSlotLabel(
  index: number,
  visit: Job["visits"][number] | undefined,
): string {
  if (!visit) return index === 1 ? "Diagnose" : "—";
  if (visit.outcome === "parts_needed") return "Parts needed";
  if (visit.outcome === "repaired") return "Repaired";
  if (visit.kind === "diagnose") return "Diagnose";
  if (visit.kind === "repair") return "Repair";
  return "Follow-up";
}

export function PartsRequestPanel({
  job,
  actorName = "Tech",
  actorRole = "tech",
  onFlash,
  onInvoice,
}: Props) {
  const canSeePrices = useCan("nav.priceBook");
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
  const book = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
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
  const [billDiagnostic, setBillDiagnostic] = useState(true);
  const [selectedVisit, setSelectedVisit] = useState(
    () => job.currentVisitIndex || 1,
  );
  const [notesSyncKey, setNotesSyncKey] = useState(
    `${job.id}:${job.diagnoseNotes || ""}`,
  );
  const [visitSyncKey, setVisitSyncKey] = useState(
    `${job.id}:${job.currentVisitIndex || 1}`,
  );

  useEffect(() => {
    ensurePartsDemoSeeds();
    void ensurePartsRequestsHydrated();
  }, []);

  const nextNotesSyncKey = `${job.id}:${job.diagnoseNotes || ""}`;
  if (nextNotesSyncKey !== notesSyncKey) {
    setNotesSyncKey(nextNotesSyncKey);
    setProblemNotes(job.diagnoseNotes || "");
  }

  const nextVisitSyncKey = `${job.id}:${job.currentVisitIndex || 1}`;
  if (nextVisitSyncKey !== visitSyncKey) {
    setVisitSyncKey(nextVisitSyncKey);
    setSelectedVisit(job.currentVisitIndex || 1);
  }

  const request = requestForJob(parts, job.id);
  const lines = request ? linesForRequest(parts, request.id) : [];
  const quote = request?.quoteId
    ? quotes.quotes.find((q) => q.id === request.quoteId)
    : undefined;
  const gate = returnVisitGate(job.id);
  const wh = warehouseLocation(inv);
  const truck = truckForMember(inv, job.assigneeId);
  const visits = job.visits || [];
  const phase = job.workOrderPhase || "open";
  const visit1Closed = visits.some((v) => v.outcome === "parts_needed");
  const focusedVisit = visits.find((v) => v.index === selectedVisit);
  const quoteStatus = quote ? effectiveStatus(quote) : null;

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

  async function submitRequest() {
    if (!(await priceBookReady())) {
      onFlash("Prices haven't loaded. Check your connection and try again.");
      return;
    }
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
        : canSeePrices
          ? "Parts request submitted"
          : "Parts request submitted · the office drafts the quote",
    );
  }

  function ensureDiagnosticCharge(current: Job): Job {
    // Techs load charges without amounts, so any charge counts.
    if (
      current.charges.some(
        (c) => c.kind === "charge" && (c.amountCents > 0 || !canSeePrices),
      )
    ) {
      return current;
    }
    const { orgId, orgSlug } = getWorkspaceState();
    const book =
      getPriceBookItem(getPriceBookSnapshot(), "pbi-diagnostic") ||
      (canSeePrices
        ? DEFAULT_PRICE_BOOK_ITEMS.find((i) => i.id === "pbi-diagnostic")
        : // Postgres prices a tech's charge, so it needs this shop's own row.
          getPriceBookItem(
            getPriceBookSnapshot(),
            orgScopedSeedId("pbi-diagnostic", orgId ?? "", orgSlug),
          ));
    const label = book?.name || "Diagnostic visit";
    const amountCents = canSeePrices ? (book?.unitCents ?? 9500) : 0;
    const diagnosticIds = [
      "pbi-diagnostic",
      orgScopedSeedId("pbi-diagnostic", orgId ?? "", orgSlug),
    ];
    if (current.priceBookLines.some((l) => diagnosticIds.includes(l.priceBookItemId))) {
      return current;
    }
    const next: Job = {
      ...current,
      charges: [
        ...current.charges,
        {
          id: createEntityId("chg"),
          label,
          amountCents,
          kind: "charge",
          priceBookItemId: canSeePrices ? "pbi-diagnostic" : (book?.id ?? null),
        },
      ],
    };
    upsertJob(next, { skipFlow: true });
    return next;
  }

  async function closePartsNeeded() {
    if (!request) {
      onFlash("Submit a parts request before closing Visit 1 as parts needed.");
      return;
    }

    let working = job;
    if (billDiagnostic) {
      working = ensureDiagnosticCharge(job);
    }

    closeVisitPartsNeeded(working.id, {
      diagnosticOnly:
        billDiagnostic && working.charges.some((c) => c.kind === "charge"),
      visitNotes: problemNotes,
      diagnoseNotes: problemNotes,
      customerReportNotes:
        "Diagnostic complete — parts ordered / running. Return visit to follow after approval.",
    });

    if (!canSeePrices) {
      onFlash(
        billDiagnostic
          ? "Visit 1 closed · WO parts running · the office bills the diagnostic."
          : "Visit 1 closed · diagnostic deferred · WO stays parts running.",
      );
      return;
    }

    if (billDiagnostic && working.customerId) {
      const result = await createOrOpenInvoiceForJob(working.id);
      if (result.ok) {
        linkVisitInvoice(working.id, 1, result.invoice.id);
        onFlash(
          `Visit 1 closed · WO parts running · diagnostic ${formatInvoiceNumber(result.invoice.number)}`,
        );
        onInvoice?.(result.invoice.id);
        return;
      }
      onFlash(
        result.reason ||
          "Visit 1 closed · WO parts running — diagnostic invoice failed",
      );
      return;
    }

    onFlash(
      billDiagnostic
        ? "Visit 1 closed · WO parts running (add customer to invoice diagnostic)."
        : "Visit 1 closed · diagnostic deferred · WO stays parts running.",
    );
  }

  function onSendQuote() {
    if (!quote) {
      onFlash("No parts quote on this WO yet.");
      return;
    }
    if (quote.status === "accepted") {
      onFlash("Quote already approved.");
      return;
    }
    const customer =
      getCustomersSnapshot().customers.find((row) => row.id === job.customerId) ??
      null;
    void deliverQuoteSend({ quote, customer, channel: "email" }).then((result) => {
      onFlash(result.message);
    });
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

  const visitDoneButWoOpen =
    job.status === "done" &&
    (phase === "parts_running" ||
      phase === "parts_ready" ||
      phase === "return_scheduled");

  return (
    <section className="panel settings-panel visit-dense-panel parts-request-panel">
      <header className="panel-head panel-head-spread">
        <div>
          <h2 className="panel-title">
            {phaseLabel(phase)}
            {job.currentVisitIndex
              ? ` · Visit ${job.currentVisitIndex}`
              : ""}
          </h2>
          {visitDoneButWoOpen ? (
            <p className="field-hint parts-wo-vs-visit">
              Visit complete · WO still open ({phaseLabel(phase).toLowerCase()})
            </p>
          ) : null}
        </div>
        <Link href="/inventory?tab=parts" className="text-link">
          Shop queue
        </Link>
      </header>

      <ol className="parts-visit-rail" aria-label="Visit slots">
        {Array.from({ length: 5 }, (_, i) => {
          const index = i + 1;
          const visit = visits.find((v) => v.index === index);
          const active = selectedVisit === index;
          const current = (job.currentVisitIndex || 1) === index;
          return (
            <li key={index}>
              <button
                type="button"
                className={`parts-visit-slot${active ? " is-active" : ""}${
                  visit?.outcome === "parts_needed" ? " is-parts" : ""
                }${visit?.status === "done" ? " is-done" : ""}${
                  current ? " is-current" : ""
                }`}
                onClick={() => setSelectedVisit(index)}
                aria-pressed={active}
              >
                <strong>V{index}</strong>
                <span>{visitSlotLabel(index, visit)}</span>
                {visit?.date ? (
                  <span className="parts-visit-slot-date">{visit.date}</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>

      {focusedVisit ? (
        <div className="parts-visit-history-card">
          <div className="parts-visit-history-top">
            <strong>
              Visit {focusedVisit.index} · {visitSlotLabel(focusedVisit.index, focusedVisit)}
            </strong>
            <span className="field-hint">
              {focusedVisit.date} {focusedVisit.startTime} · {focusedVisit.status}
            </span>
          </div>
          {focusedVisit.notes ? (
            <p className="field-hint pre-wrap">{focusedVisit.notes}</p>
          ) : (
            <p className="field-hint">No visit notes yet.</p>
          )}
          {focusedVisit.customerReportNotes ? (
            <p className="field-hint pre-wrap">
              Customer report: {focusedVisit.customerReportNotes}
            </p>
          ) : null}
          {(focusedVisit.attachedChecklists || []).length ? (
            <ul className="visit-template-list">
              {(focusedVisit.attachedChecklists || []).map((att) => (
                <li key={att.id} className="visit-template-card">
                  <strong>{att.templateName}</strong>
                  <ul className="visit-template-items">
                    {att.items.map((item) => (
                      <li key={item.id} className="field-hint">
                        {item.label}:{" "}
                        {item.type === "checkbox"
                          ? item.checked
                            ? "Yes"
                            : "No"
                          : item.type === "number"
                            ? item.numberValue == null
                              ? "—"
                              : `${item.numberValue}${item.unit ? ` ${item.unit}` : ""}`
                            : item.textValue || "—"}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : null}
          {[...(focusedVisit.beforePhotos || []), ...(focusedVisit.afterPhotos || [])]
            .length ? (
            <ul className="visit-photo-list">
              {[...(focusedVisit.beforePhotos || []), ...(focusedVisit.afterPhotos || [])].map(
                (photo) => (
                  <li key={photo.id}>
                    {photo.url ? (
                      <a href={photo.url} target="_blank" rel="noreferrer">
                        {photo.label}
                      </a>
                    ) : (
                      photo.label
                    )}
                  </li>
                ),
              )}
            </ul>
          ) : null}
          {!canSeePrices ? null : focusedVisit.invoiceId ? (
            <Link
              href={`/invoices/${focusedVisit.invoiceId}`}
              className="text-link"
            >
              Diagnostic / visit invoice
            </Link>
          ) : focusedVisit.index === 1 && focusedVisit.outcome === "parts_needed" ? (
            <p className="field-hint">Diagnostic invoice deferred or not linked.</p>
          ) : null}
        </div>
      ) : (
        <p className="field-hint parts-visit-empty">
          Slot V{selectedVisit} empty — schedule when return unlocks.
        </p>
      )}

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
          <SkuScanField
            label="Catalog search"
            value={query}
            onChange={setQuery}
            state={inv}
            placeholder="Scan barcode or SKU…"
            onResolved={(hit) => addCatalog(hit.id)}
          />
          {(query.trim() || !draftLines.length) && (
            <ul className="job-parts-search-results">
              {searchHits.map((item) => {
                const available = wh ? qtyAt(inv, wh.id, item.id) : 0;
                const truckQty = truck ? qtyAt(inv, truck.id, item.id) : 0;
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
                        WH {available}
                        {truck ? ` · ${stockLocationLabel(truck)} ${truckQty}` : ""} ea
                        {canSeePrices
                          ? ` · ${partPriceLabel(book.items, item.id)}`
                          : ""}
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
                        {canSeePrices ? (
                          <p className="field-hint">
                            Sell{" "}
                            {item
                              ? partPriceLabel(book.items, item.id)
                              : "TBD on quote"}
                          </p>
                        ) : null}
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
              {canSeePrices
                ? "Drafts a quote at price book prices. Tech + office can submit."
                : "The office gets this request and drafts the quote."}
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
            {quote && !canSeePrices ? (
              <span className="field-hint">Quote {quoteStatus}</span>
            ) : quote ? (
              <Link href={`/quotes/${quote.id}`} className="text-link">
                {formatQuoteNumber(quote.number)} · {quoteStatus}
                <span className="parts-quote-badge"> Parts return</span>
              </Link>
            ) : null}
          </div>

          <ul className="parts-request-lines">
            {lines.map((line) => {
              const cover = partsCanCoverLine(inv, line, job.assigneeId);
              const whCover = warehouseCanCoverLine(inv, line);
              return (
                <li key={line.id}>
                  <div>
                    <strong>{lineDisplayName(line, inv.items)}</strong>
                    <p className="field-hint">
                      {line.qty} ea ·{" "}
                      {canSeePrices && line.itemId
                        ? `${partPriceLabel(book.items, line.itemId)} · `
                        : ""}
                      {PARTS_LINE_STATUS_LABELS[line.status]}
                      {!line.itemId
                        ? " · unmatched"
                        : cover
                          ? whCover
                            ? " · WH/stock ok"
                            : ` · ${truck ? stockLocationLabel(truck) : "stock"} ok`
                          : " · short"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          {(job.currentVisitIndex || 1) === 1 &&
          job.status !== "done" &&
          !visit1Closed ? (
            <div className="parts-actions parts-diag-billing">
              <p className="section-kicker">Visit 1 diagnostic billing</p>
              <div className="parts-diag-options" role="radiogroup" aria-label="Diagnostic billing">
                <label className="parts-diag-option">
                  <input
                    type="radio"
                    name={`diag-bill-${job.id}`}
                    checked={billDiagnostic}
                    onChange={() => setBillDiagnostic(true)}
                  />
                  <span>
                    <strong>Bill diagnostic now</strong>
                    <span className="field-hint">
                      {canSeePrices
                        ? "Snaps price-book Diagnostic visit if no charge yet"
                        : "Adds the diagnostic visit for the office to bill"}
                    </span>
                  </span>
                </label>
                <label className="parts-diag-option">
                  <input
                    type="radio"
                    name={`diag-bill-${job.id}`}
                    checked={!billDiagnostic}
                    onChange={() => setBillDiagnostic(false)}
                  />
                  <span>
                    <strong>Defer diagnostic</strong>
                    <span className="field-hint">
                      Parts bill on repair Complete; no Visit 1 invoice yet
                    </span>
                  </span>
                </label>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={closePartsNeeded}
              >
                Close Visit 1 as parts needed
              </button>
              <p className="field-hint">
                Keeps this WO open as parts running. Visit status becomes done.
              </p>
            </div>
          ) : null}

          {visit1Closed ? (
            <div className="parts-return-schedule">
              <p className="section-kicker">Return visit unlock (same WO)</p>
              <ul className="parts-gate-checklist" aria-label="Return visit checklist">
                <li className={gate.checks.visit1PartsNeeded ? "is-done" : ""}>
                  <span aria-hidden>{gate.checks.visit1PartsNeeded ? "✓" : "○"}</span>
                  Visit 1 closed as parts needed
                </li>
                <li className={gate.checks.quoteApproved ? "is-done" : ""}>
                  <span aria-hidden>{gate.checks.quoteApproved ? "✓" : "○"}</span>
                  <div className="parts-gate-check-body">
                    <span>
                      {canSeePrices ? "Quote approved at sell prices" : "Quote approved"}
                    </span>
                    {canSeePrices && quote && !gate.checks.quoteApproved ? (
                      <div className="parts-gate-check-actions">
                        <Link href={`/quotes/${quote.id}`} className="text-link">
                          {formatQuoteNumber(quote.number)} ({quoteStatus})
                        </Link>
                        {quote.status === "draft" || quote.status === "sent" ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-tiny"
                            onClick={onSendQuote}
                          >
                            {quote.status === "draft" ? "Send quote" : "Resend quote"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
                <li className={gate.checks.partsReady ? "is-done" : ""}>
                  <span aria-hidden>{gate.checks.partsReady ? "✓" : "○"}</span>
                  Parts ready (warehouse or tech stock)
                  {!gate.checks.partsReady ? (
                    <>
                      {" · "}
                      <Link href="/inventory?tab=parts" className="text-link">
                        Shop queue
                      </Link>
                    </>
                  ) : null}
                </li>
              </ul>

              {!gate.ok && gate.reason === WAITING_RETURN_VISIT_REASON ? (
                <>
                  <p className="field-hint parts-lock-hint">{gate.reason}</p>
                  <button type="button" className="btn btn-primary" disabled>
                    Schedule Visit {(job.currentVisitIndex || 1) + 1}
                  </button>
                </>
              ) : !gate.ok ? (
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
              {canSeePrices
                ? "consumes parts onto the invoice at sell price."
                : "sends the parts used to the office for billing."}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
