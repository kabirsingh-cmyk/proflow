"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  getInventorySnapshot,
  getServerInventorySnapshot,
  qtyAt,
  stockLocationLabel,
  subscribeInventory,
  truckForMember,
  warehouseLocation,
} from "@/lib/inventory";
import {
  draftQuoteForRequest,
  ensurePartsDemoSeeds,
  ensurePartsRequestsHydrated,
  getPartsRequestsSnapshot,
  getPartsRequestsSyncError,
  getServerPartsRequestsSnapshot,
  lineDisplayName,
  linesForRequest,
  markLineOrderFromPartner,
  markLineReceived,
  openShopQueue,
  PARTS_LINE_STATUS_LABELS,
  PARTS_REQUEST_STATUS_LABELS,
  partsCanCoverLine,
  pullLineFromWarehouse,
  recomputePartsReady,
  returnVisitGate,
  subscribePartsRequests,
  warehouseCanCoverLine,
  type PartsRequestStatus,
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

import {
  getPriceBookSnapshot,
  getServerPriceBookSnapshot,
  partPriceLabel,
  priceBookReady,
  subscribePriceBook,
} from "@/lib/price-book";

type QueueTab = "all" | "submitted" | "in_shop" | "ready";

function agingLabel(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "<1h";
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function PartsShopQueue({ embedded = false }: { embedded?: boolean }) {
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
  const book = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
  );
  const canSeePrices = useCan("nav.priceBook");
  const [toast, setToast] = useState<string | null>(null);
  const [partnerDraft, setPartnerDraft] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<QueueTab>("all");

  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  useEffect(() => {
    ensurePartsDemoSeeds();
    void ensurePartsRequestsHydrated();
  }, []);

  const syncError = hydrated ? getPartsRequestsSyncError() : null;

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const queue = useMemo(() => openShopQueue(parts), [parts]);
  const filtered = useMemo(() => {
    if (tab === "all") return queue;
    return queue.filter((r) => r.status === (tab as PartsRequestStatus));
  }, [queue, tab]);

  const counts = useMemo(() => {
    const base = { all: queue.length, submitted: 0, in_shop: 0, ready: 0 };
    for (const r of queue) {
      if (r.status === "submitted") base.submitted += 1;
      if (r.status === "in_shop") base.in_shop += 1;
      if (r.status === "ready") base.ready += 1;
    }
    return base;
  }, [queue]);

  const selected =
    filtered.find((r) => r.id === selectedId) ||
    queue.find((r) => r.id === selectedId) ||
    filtered[0] ||
    null;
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
  const truck = truckForMember(inv, job?.assigneeId);
  const gate = selected ? returnVisitGate(selected.jobId) : null;

  if (selected && selected.id !== selectedId) {
    setSelectedId(selected.id);
  }

  function onPull(lineId: string) {
    if (!selected) return;
    void pullLineFromWarehouse({
      requestId: selected.id,
      lineId,
      actorName: "Shop",
    }).then((result) => {
      flash(result.ok ? "Pulled from warehouse" : result.reason);
      if (result.ok) recomputePartsReady(selected.id);
    });
  }

  async function onDraftQuote(requestId: string) {
    if (!(await priceBookReady())) {
      flash("Prices haven't loaded. Check your connection and try again.");
      return;
    }
    const result = draftQuoteForRequest(requestId);
    flash(result.ok ? "Quote drafted at price book prices" : result.reason);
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
    void markLineReceived({
      requestId: selected.id,
      lineId,
    }).then((result) => {
      flash(result.ok ? "Marked received (stub)" : result.reason);
      if (result.ok) recomputePartsReady(selected.id);
    });
  }

  const tabs: { id: QueueTab; label: string }[] = [
    { id: "all", label: `All (${counts.all})` },
    { id: "submitted", label: `Submitted (${counts.submitted})` },
    { id: "in_shop", label: `In shop (${counts.in_shop})` },
    { id: "ready", label: `Ready (${counts.ready})` },
  ];

  const queueBody = (
    <>
      {embedded ? (
        <div className="parts-shop-embedded-head">
          <p className="page-summary">
            <strong>{filtered.length}</strong> showing ·{" "}
            <strong>{counts.submitted}</strong> submitted ·{" "}
            <strong>{counts.in_shop}</strong> in shop ·{" "}
            <strong>{counts.ready}</strong> ready
          </p>
          <Link
            href="/jobs/job-parts-demo-capacitor"
            className="btn btn-ghost"
          >
            Demo WO
          </Link>
        </div>
      ) : null}

      {syncError ? (
        <p className="module-sync-error" role="status">
          Sync failed — Postgres is source of truth: {syncError}
        </p>
      ) : null}

      {toast ? <p className="toast-banner">{toast}</p> : null}

      <div className="parts-shop-tabs ledger-filters" role="tablist" aria-label="Queue status">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`parts-shop-tab${tab === item.id ? " is-active" : ""}`}
            onClick={() => {
              setTab(item.id);
              setSelectedId(null);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="parts-shop-layout">
        <section>
          {!filtered.length ? (
            <p className="field-hint">
              No requests in this tab.{" "}
              <Link href="/jobs/job-parts-demo-capacitor" className="text-link">
                Open Edwards capacitor demo WO
              </Link>
            </p>
          ) : (
            <ul className="parts-shop-list">
              {filtered.map((req) => {
                const j = schedule.jobs.find((item) => item.id === req.jobId);
                const active = selected?.id === req.id;
                const reqLines = linesForRequest(parts, req.id);
                const shortCount = reqLines.filter(
                  (line) =>
                    line.itemId &&
                    !partsCanCoverLine(inv, line, j?.assigneeId),
                ).length;
                const age = agingLabel(req.submittedAt || req.createdAt);
                return (
                  <li key={req.id}>
                    <button
                      type="button"
                      className={`parts-shop-card${active ? " is-active" : ""}`}
                      onClick={() => setSelectedId(req.id)}
                    >
                      <strong>{j?.title || req.jobId}</strong>
                      <span
                        className={`status-badge status-parts-${req.status}`}
                      >
                        {PARTS_REQUEST_STATUS_LABELS[req.status]}
                      </span>
                      <span className="field-hint">
                        {req.requestedByName} · {reqLines.length} lines
                        {age ? ` · ${age}` : ""}
                        {shortCount > 0 ? ` · ${shortCount} short` : " · covered"}
                        {j?.workOrderPhase
                          ? ` · WO ${j.workOrderPhase.replace(/_/g, " ")}`
                          : ""}
                      </span>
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
                  <h2 className="panel-title">
                    {job?.title || selected.jobId}
                  </h2>
                </div>
                <div className="panel-actions">
                  {job ? (
                    <Link
                      href={`/jobs/${job.id}`}
                      className="btn btn-ghost btn-tiny"
                    >
                      Open WO
                    </Link>
                  ) : null}
                  {!canSeePrices ? null : quote ? (
                    <Link
                      href={`/quotes/${quote.id}`}
                      className="btn btn-ghost btn-tiny"
                    >
                      {formatQuoteNumber(quote.number)} ·{" "}
                      {effectiveStatus(quote)}
                    </Link>
                  ) : !selected.quoteId ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      onClick={() => void onDraftQuote(selected.id)}
                    >
                      Draft quote
                    </button>
                  ) : null}
                </div>
              </header>

              <p className="pre-wrap parts-problem-notes">
                {selected.problemNotes || "No diagnose notes."}
              </p>

              {selected.status === "ready" && job ? (
                <div className="parts-ready-cta">
                  <p className="section-kicker">Parts ready on WO</p>
                  <p className="field-hint">
                    Warehouse or a tech can cover catalog lines. Schedule the
                    return visit on the same work order
                    {gate && !gate.ok ? ` — still locked: ${gate.reason}` : "."}
                  </p>
                  <Link
                    href={`/jobs/${job.id}`}
                    className="btn btn-primary btn-tiny"
                  >
                    {gate?.ok
                      ? "Schedule return on WO"
                      : "Open WO · finish unlock checklist"}
                  </Link>
                </div>
              ) : null}

              <ul className="parts-fulfill-lines">
                {selectedLines.map((line) => {
                  const cover = partsCanCoverLine(inv, line, job?.assigneeId);
                  const whCover = warehouseCanCoverLine(inv, line);
                  const onHand =
                    line.itemId && wh
                      ? qtyAt(inv, wh.id, line.itemId)
                      : null;
                  const truckOnHand =
                    line.itemId && truck
                      ? qtyAt(inv, truck.id, line.itemId)
                      : null;
                  return (
                    <li key={line.id} className="parts-fulfill-line">
                      <div className="parts-fulfill-top">
                        <div>
                          <strong>
                            {lineDisplayName(line, inv.items)}
                          </strong>
                          <p className="field-hint">
                            Need {line.qty} ea ·{" "}
                            {canSeePrices && line.itemId
                              ? `sell ${partPriceLabel(book.items, line.itemId)} · `
                              : ""}
                            {PARTS_LINE_STATUS_LABELS[line.status]}
                            {onHand != null ? ` · WH ${onHand}` : " · unmatched"}
                            {truckOnHand != null
                              ? ` · ${truck ? stockLocationLabel(truck) : "tech"} ${truckOnHand}`
                              : ""}
                            {line.itemId
                              ? cover
                                ? whCover
                                  ? " · WH can cover"
                                  : ` · ${truck ? stockLocationLabel(truck) : "stock"} can cover`
                                : " · short / on order"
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
                Staging to a tech remains optional via Inventory transfers.
                Parts-ready flips when WH <em>or</em> tech stock covers every
                catalog line.
              </p>
            </>
          )}
        </section>
      </div>
    </>
  );

  if (embedded) {
    return <div className="parts-shop-page parts-shop-embedded">{queueBody}</div>;
  }

  return (
    <div className="profile-page settings-page inventory-page parts-shop-page ledger-list">
      <section className="hero-band">
        <div>
          <h1 className="page-title">Shop parts queue</h1>
          <p className="page-summary">
            <strong>{filtered.length}</strong> showing ·{" "}
            <strong>{counts.submitted}</strong> submitted ·{" "}
            <strong>{counts.in_shop}</strong> in shop ·{" "}
            <strong>{counts.ready}</strong> ready
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/inventory" className="btn btn-ghost">
            Inventory
          </Link>
          <Link
            href="/jobs/job-parts-demo-capacitor"
            className="btn btn-ghost"
          >
            Demo WO
          </Link>
        </div>
      </section>
      {queueBody}
    </div>
  );
}
