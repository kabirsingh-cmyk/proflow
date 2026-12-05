"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  qtyAt,
  subscribeInventory,
  warehouseLocation,
} from "@/lib/inventory";
import {
  ensurePartsDemoSeeds,
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  getServerPartsRequestsSnapshot,
  lineDisplayName,
  linesForRequest,
  markLineOrderFromPartner,
  markLineReceived,
  openShopQueue,
  PARTS_LINE_STATUS_LABELS,
  PARTS_REQUEST_STATUS_LABELS,
  pullLineFromWarehouse,
  recomputePartsReady,
  subscribePartsRequests,
  warehouseCanCoverLine,
} from "@/lib/parts-requests";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  formatQuoteNumber,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
  effectiveStatus,
} from "@/lib/quotes";

export function PartsShopQueue() {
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
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const quotes = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [partnerDraft, setPartnerDraft] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    ensurePartsDemoSeeds();
    void ensurePartsRequestsHydrated();
  }, []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const queue = useMemo(() => openShopQueue(parts), [parts]);
  const selected =
    queue.find((r) => r.id === selectedId) || queue[0] || null;
  const selectedLines = selected
    ? linesForRequest(parts, selected.id)
    : [];
  const job = selected
    ? schedule.jobs.find((j) => j.id === selected.jobId)
    : undefined;
  const quote = selected?.quoteId
    ? quotes.quotes.find((q) => q.id === selected.quoteId)
    : undefined;
  const wh = warehouseLocation(inv);

  useEffect(() => {
    if (selected && selected.id !== selectedId) {
      setSelectedId(selected.id);
    }
  }, [selected, selectedId]);

  function onPull(lineId: string) {
    if (!selected) return;
    const result = pullLineFromWarehouse({
      requestId: selected.id,
      lineId,
      actorName: "Shop",
    });
    flash(result.ok ? "Pulled from warehouse" : result.reason);
    if (result.ok) recomputePartsReady(selected.id);
  }

  function onOrder(lineId: string) {
    if (!selected) return;
    const partner = (partnerDraft[lineId] || "").trim() || "Ferguson";
    const result = markLineOrderFromPartner({
      requestId: selected.id,
      lineId,
      partnerName: partner,
      note: "Manual order stub — no live supplier API",
    });
    flash(result.ok ? `Marked order from ${partner}` : result.reason);
  }

  function onReceive(lineId: string) {
    if (!selected) return;
    const result = markLineReceived({
      requestId: selected.id,
      lineId,
    });
    flash(result.ok ? "Marked received (stub)" : result.reason);
    if (result.ok) recomputePartsReady(selected.id);
  }

  return (
    <div className="profile-page settings-page inventory-page parts-shop-page">
      <header className="profile-hero inventory-hero">
        <div>
          <p className="eyebrow">Ops · Parts</p>
          <h1 className="profile-title">Shop parts queue</h1>
          <p className="profile-lede">
            Fulfill open requests — pull warehouse stock or mark
            order-from-partner. Parts-ready flags the WO when warehouse can cover
            every line.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/inventory" className="btn btn-ghost">
            Inventory
          </Link>
        </div>
      </header>

      {toast ? <p className="toast-banner">{toast}</p> : null}

      <div className="parts-shop-layout">
        <section className="panel settings-panel">
          <header className="panel-head">
            <div>
              <p className="section-kicker">Open requests</p>
              <h2 className="panel-title">{queue.length} in flight</h2>
            </div>
          </header>
          {!queue.length ? (
            <p className="field-hint">No submitted parts requests.</p>
          ) : (
            <ul className="parts-shop-list">
              {queue.map((req) => {
                const j = schedule.jobs.find((item) => item.id === req.jobId);
                const active = selected?.id === req.id;
                return (
                  <li key={req.id}>
                    <button
                      type="button"
                      className={`parts-shop-card${active ? " is-active" : ""}`}
                      onClick={() => setSelectedId(req.id)}
                    >
                      <div className="parts-shop-card-top">
                        <strong>{j?.title || req.jobId}</strong>
                        <span
                          className={`status-badge status-parts-${req.status}`}
                        >
                          {PARTS_REQUEST_STATUS_LABELS[req.status]}
                        </span>
                      </div>
                      <p className="field-hint">
                        {req.requestedByName} ·{" "}
                        {linesForRequest(parts, req.id).length} lines
                        {j?.workOrderPhase
                          ? ` · WO ${j.workOrderPhase.replace(/_/g, " ")}`
                          : ""}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel settings-panel parts-shop-detail">
          {!selected ? (
            <p className="field-hint">Select a request to fulfill.</p>
          ) : (
            <>
              <header className="panel-head panel-head-spread">
                <div>
                  <p className="section-kicker">Fulfill</p>
                  <h2 className="panel-title">
                    {job?.title || selected.jobId}
                  </h2>
                </div>
                <div className="panel-actions">
                  {job ? (
                    <Link
                      href={`/schedule/${job.id}`}
                      className="btn btn-ghost btn-tiny"
                    >
                      Open WO
                    </Link>
                  ) : null}
                  {quote ? (
                    <Link
                      href={`/quotes/${quote.id}`}
                      className="btn btn-ghost btn-tiny"
                    >
                      {formatQuoteNumber(quote.number)} ·{" "}
                      {effectiveStatus(quote)}
                    </Link>
                  ) : null}
                </div>
              </header>

              <p className="pre-wrap parts-problem-notes">
                {selected.problemNotes || "No diagnose notes."}
              </p>

              <ul className="parts-fulfill-lines">
                {selectedLines.map((line) => {
                  const cover = warehouseCanCoverLine(inv, line);
                  const onHand =
                    line.itemId && wh
                      ? qtyAt(inv, wh.id, line.itemId)
                      : null;
                  return (
                    <li key={line.id} className="parts-fulfill-line">
                      <div className="parts-fulfill-top">
                        <div>
                          <strong>
                            {lineDisplayName(line, inv.items)}
                          </strong>
                          <p className="field-hint">
                            Need {line.qty} ea · sell{" "}
                            {formatMoney(line.unitPriceCents)} ·{" "}
                            {PARTS_LINE_STATUS_LABELS[line.status]}
                            {onHand != null
                              ? ` · WH ${onHand}`
                              : " · unmatched (no WH gate)"}
                            {line.itemId
                              ? cover
                                ? " · WH can cover"
                                : " · WH short / on order"
                              : line.status === "ordered"
                                ? " · waiting receive"
                                : " · partner stub optional"}
                          </p>
                          {line.fulfillMode === "order" ? (
                            <p className="field-hint">
                              Ordered from {line.partnerName || "partner"}
                              {line.partnerOrderNote
                                ? ` — ${line.partnerOrderNote}`
                                : ""}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="parts-fulfill-actions">
                        {line.itemId &&
                        line.status === "needed" ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-tiny"
                            onClick={() => onPull(line.id)}
                          >
                            Pull from warehouse
                          </button>
                        ) : null}
                        {(line.status === "needed" ||
                          line.status === "ordered") && (
                          <>
                            {line.status === "needed" ? (
                              <>
                                <input
                                  className="field-control parts-partner-input"
                                  placeholder="Partner (Ferguson…)"
                                  value={partnerDraft[line.id] || ""}
                                  onChange={(e) =>
                                    setPartnerDraft((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                />
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-tiny"
                                  onClick={() => onOrder(line.id)}
                                >
                                  Order from partner
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-primary btn-tiny"
                                onClick={() => onReceive(line.id)}
                              >
                                Mark received
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p className="field-hint" style={{ marginTop: "0.85rem" }}>
                Staging to a truck is optional via Inventory transfers — the
                parts-ready gate is warehouse availability on this WO.
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
