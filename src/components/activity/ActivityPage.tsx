"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  clearFlowEventLog,
  ensureFlowEventsHydrated,
  FLOW_ENTITY_LABELS,
  FLOW_EVENT_LABELS,
  getFlowEventLog,
  getServerFlowEventLog,
  subscribeFlowEventLog,
  type FlowEntityType,
  type FlowEvent,
  type FlowEventKind,
} from "@/lib/flow";

function formatWhen(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function entityHref(event: FlowEvent): string | null {
  switch (event.entityType) {
    case "job":
      return `/schedule/${encodeURIComponent(event.entityId)}`;
    case "quote":
      return `/quotes/${encodeURIComponent(event.entityId)}`;
    case "invoice":
      return `/invoices/${encodeURIComponent(event.entityId)}`;
    case "assessment":
      return `/assessments/${encodeURIComponent(event.entityId)}`;
    case "timesheet":
      return "/timesheets";
    case "proposal":
      return "/insights#exception-desk";
    default:
      return null;
  }
}

const KIND_FILTERS: Array<FlowEventKind | "all"> = [
  "all",
  "job.created",
  "job.rescheduled",
  "job.series_generated",
  "job.en_route",
  "job.started",
  "job.paused",
  "job.resumed",
  "job.completed",
  "job.cancelled",
  "quote.created",
  "quote.sent",
  "quote.accepted",
  "quote.declined",
  "quote.voided",
  "invoice.created",
  "invoice.sent",
  "invoice.paid",
  "invoice.voided",
  "assessment.created",
  "assessment.booked",
  "timesheet.created",
  "timesheet.submitted",
  "timesheet.approved",
  "timesheet.locked",
  "backoffice.proposal.created",
  "backoffice.proposal.confirmed",
  "backoffice.proposal.rejected",
  "backoffice.proposal.expired",
];

export function ActivityPage() {
  const events = useSyncExternalStore(
    subscribeFlowEventLog,
    getFlowEventLog,
    getServerFlowEventLog,
  );
  const [kindFilter, setKindFilter] = useState<FlowEventKind | "all">("all");
  const [entityFilter, setEntityFilter] = useState<FlowEntityType | "all">(
    "all",
  );
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    void ensureFlowEventsHydrated();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const kind = params.get("kind");
    if (kind && KIND_FILTERS.includes(kind as FlowEventKind)) {
      setKindFilter(kind as FlowEventKind);
    }
  }, []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2400);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((event) => {
      if (kindFilter !== "all" && event.kind !== kindFilter) return false;
      if (entityFilter !== "all" && event.entityType !== entityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        event.summary.toLowerCase().includes(q) ||
        event.kind.toLowerCase().includes(q) ||
        event.entityId.toLowerCase().includes(q)
      );
    });
  }, [events, kindFilter, entityFilter, query]);

  const verifiedCount = useMemo(
    () => events.filter((event) => event.verified).length,
    [events],
  );

  return (
    <div className="profile-page settings-page activity-page">
      <header className="page-hero activity-hero">
        <div>
          <p className="section-kicker">Flow layer</p>
          <h1 className="page-title">Activity</h1>
          <p className="page-lede">
            Named events when jobs, quotes, invoices, and assessments change —
            durable log for agents, verified-write friendly.
          </p>
        </div>
        <div className="activity-hero-stats" aria-live="polite">
          <div className="activity-stat activity-stat-pulse">
            <span className="activity-stat-value">{events.length}</span>
            <span className="activity-stat-label">Logged</span>
          </div>
          <div className="activity-stat">
            <span className="activity-stat-value">{verifiedCount}</span>
            <span className="activity-stat-label">Verified</span>
          </div>
        </div>
      </header>

      {toast ? <p className="toast activity-toast">{toast}</p> : null}

      <section className="panel activity-summary-panel">
        <p className="section-kicker">Automation bus</p>
        <h2 className="panel-title">ServiceFlow event stream</h2>
        <p className="page-lede">
          Distinct from transactional customer notify. No Resend, Twilio, QBO,
          or Stripe in this path — just the Flow record agents subscribe to.
        </p>
      </section>

      <div className="activity-toolbar">
        <input
          type="search"
          className="activity-search"
          placeholder="Search summary, kind, id…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search Flow events"
        />
        <select
          className="activity-filter"
          value={entityFilter}
          onChange={(event) =>
            setEntityFilter(event.target.value as FlowEntityType | "all")
          }
          aria-label="Filter by entity"
        >
          <option value="all">All entities</option>
          {(Object.keys(FLOW_ENTITY_LABELS) as FlowEntityType[]).map(
            (entity) => (
              <option key={entity} value={entity}>
                {FLOW_ENTITY_LABELS[entity]}
              </option>
            ),
          )}
        </select>
        <select
          className="activity-filter"
          value={kindFilter}
          onChange={(event) =>
            setKindFilter(event.target.value as FlowEventKind | "all")
          }
          aria-label="Filter by event kind"
        >
          {KIND_FILTERS.map((kind) => (
            <option key={kind} value={kind}>
              {kind === "all" ? "All kinds" : FLOW_EVENT_LABELS[kind]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={events.length === 0}
          onClick={() => {
            clearFlowEventLog();
            flash("Flow log cleared (local)");
          }}
        >
          Clear local log
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="activity-empty">
          <h2>No Flow events yet</h2>
          <p className="page-lede">
            Run the job loop — create a job, mark en route, complete a visit,
            send a quote, or draft an invoice — and events land here.
          </p>
          <Link href="/schedule" className="text-link">
            Open Schedule →
          </Link>
        </div>
      ) : (
        <ul className="activity-list">
          {filtered.map((event, index) => {
            const href = entityHref(event);
            return (
              <li
                key={event.id}
                className="activity-item"
                style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
              >
                <div className="activity-item-head">
                  <span className="activity-kind">
                    {FLOW_EVENT_LABELS[event.kind] || event.kind}
                  </span>
                  <span
                    className={`activity-verified${
                      event.verified ? " is-verified" : ""
                    }`}
                  >
                    {event.verified ? "Verified" : "Pending"}
                  </span>
                </div>
                <p className="activity-summary">{event.summary}</p>
                <p className="activity-meta">
                  <span>{formatWhen(event.at)}</span>
                  <span aria-hidden>·</span>
                  <span>{FLOW_ENTITY_LABELS[event.entityType]}</span>
                  <span aria-hidden>·</span>
                  {href ? (
                    <Link href={href} className="text-link">
                      Open
                    </Link>
                  ) : (
                    <span className="activity-entity-id">
                      {event.entityId.slice(0, 14)}
                    </span>
                  )}
                  {event.remotePersisted === true ? (
                    <>
                      <span aria-hidden>·</span>
                      <span>Postgres</span>
                    </>
                  ) : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
