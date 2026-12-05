"use client";

import { useMemo, useState } from "react";
import {
  compareJobs,
  formatDayHeading,
  formatTime,
  isGhostStatus,
  removeJobFromRoute,
  reorderJobsOnDay,
  type Job,
} from "@/lib/schedule";
import type { Crew } from "@/lib/team";

type Props = {
  date: string;
  jobs: Job[];
  labelFor: (job: Job) => string;
  /** Optional depot for Routes optimize (crew start / warehouse). */
  crew?: Crew | null;
  onClose: () => void;
};

type OptimizeResponse = {
  ok?: boolean;
  orderedIds?: string[];
  mode?: "routes" | "demo";
  distanceMeters?: number | null;
  duration?: string | null;
  warning?: string;
  error?: string;
};

function formatMeters(meters: number | null | undefined): string | null {
  if (meters == null || !Number.isFinite(meters)) return null;
  if (meters < 1609) return `${Math.round(meters)} m`;
  return `${(meters / 1609).toFixed(1)} mi`;
}

function formatDurationIso(duration: string | null | undefined): string | null {
  if (!duration) return null;
  const match = /^(\d+)s$/.exec(duration);
  if (!match) return duration;
  const total = Number(match[1]);
  const h = Math.floor(total / 3600);
  const m = Math.round((total % 3600) / 60);
  if (h > 0) return `${h}h ${m}m drive`;
  return `${m}m drive`;
}

export function ReorderSheet({ date, jobs, labelFor, crew, onClose }: Props) {
  const initial = useMemo(
    () =>
      jobs
        .filter((job) => !isGhostStatus(job.status))
        .sort(compareJobs)
        .map((job) => job.id),
    [jobs],
  );
  const [order, setOrder] = useState<string[]>(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeNote, setOptimizeNote] = useState<string | null>(null);
  const byId = useMemo(() => new Map(jobs.map((job) => [job.id, job])), [jobs]);

  function move(id: string, direction: -1 | 1) {
    setOrder((current) => {
      const index = current.indexOf(id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= current.length) return current;
      const copy = current.slice();
      const tmp = copy[index]!;
      copy[index] = copy[next]!;
      copy[next] = tmp;
      return copy;
    });
  }

  function onDragStart(id: string) {
    setDragId(id);
  }

  function onDragOver(event: React.DragEvent, overId: string) {
    event.preventDefault();
    if (!dragId || dragId === overId) return;
    setOrder((current) => {
      const from = current.indexOf(dragId);
      const to = current.indexOf(overId);
      if (from < 0 || to < 0 || from === to) return current;
      const copy = current.slice();
      copy.splice(from, 1);
      copy.splice(to, 0, dragId);
      return copy;
    });
  }

  function onDragEnd() {
    setDragId(null);
  }

  function removeStop(id: string) {
    removeJobFromRoute(id);
    setOrder((current) => current.filter((item) => item !== id));
  }

  async function optimize() {
    const stops = order
      .map((id) => byId.get(id))
      .filter((job): job is Job => Boolean(job));
    if (stops.length < 2) {
      setOptimizeNote("Need at least two stops to optimize.");
      return;
    }

    setOptimizing(true);
    setOptimizeNote(null);
    try {
      const res = await fetch("/api/google/routes/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: crew?.startLocation
            ? { address: crew.startLocation }
            : undefined,
          destination: crew?.endLocation
            ? { address: crew.endLocation }
            : crew?.startLocation
              ? { address: crew.startLocation }
              : undefined,
          stops: stops.map((job) => ({
            id: job.id,
            lat: job.lat,
            lng: job.lng,
            address: job.address || undefined,
          })),
        }),
      });
      const data = (await res.json()) as OptimizeResponse;
      if (!res.ok || !data.orderedIds?.length) {
        setOptimizeNote(data.error || data.warning || "Optimize failed.");
        return;
      }
      // Keep any ids the API omitted at the end.
      const seen = new Set(data.orderedIds);
      const next = [
        ...data.orderedIds.filter((id) => order.includes(id)),
        ...order.filter((id) => !seen.has(id)),
      ];
      setOrder(next);
      const bits = [
        data.mode === "routes" ? "Routes API" : "Demo optimize",
        formatMeters(data.distanceMeters),
        formatDurationIso(data.duration),
        data.warning,
      ].filter(Boolean);
      setOptimizeNote(bits.join(" · "));
    } catch {
      setOptimizeNote("Optimize request failed — try manual reorder.");
    } finally {
      setOptimizing(false);
    }
  }

  function save() {
    reorderJobsOnDay(date, order);
    onClose();
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet modal-sheet-wide"
        role="dialog"
        aria-labelledby="reorder-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="section-kicker">Day itinerary</p>
            <h2 id="reorder-title" className="panel-title">
              Reorder stops
            </h2>
            <p className="field-hint">
              {formatDayHeading(date)}
              {crew ? ` · ${crew.name}` : ""} — drag or use arrows. Optimize
              uses Routes when a key is set; otherwise straight-line demo order.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="day-ops-actions" style={{ marginBottom: "0.85rem" }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void optimize()}
            disabled={optimizing || order.length < 2}
          >
            {optimizing ? "Optimizing…" : "Optimize"}
          </button>
        </div>
        {optimizeNote ? <p className="field-hint">{optimizeNote}</p> : null}

        {order.length === 0 ? (
          <p className="empty-column">
            No scheduled stops for this route on this date.
          </p>
        ) : (
          <ol className="reorder-list">
            {order.map((id, index) => {
              const job = byId.get(id);
              if (!job) return null;
              return (
                <li
                  key={id}
                  className={`reorder-row${dragId === id ? " is-dragging" : ""}`}
                  draggable
                  onDragStart={() => onDragStart(id)}
                  onDragOver={(event) => onDragOver(event, id)}
                  onDragEnd={onDragEnd}
                >
                  <span className="reorder-index" aria-hidden>
                    {index + 1}
                  </span>
                  <div>
                    <strong>{labelFor(job)}</strong>
                    <p className="field-hint">
                      {formatTime(job.startTime)}
                      {job.kind === "stop"
                        ? " · Non-service stop"
                        : job.kind === "assessment"
                          ? " · Assessment"
                          : ""}
                      {job.lat != null && job.lng != null
                        ? " · Mapped"
                        : " · No pin"}
                      {" · Drag to reorder"}
                    </p>
                  </div>
                  <div className="reorder-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={index === 0}
                      onClick={() => move(id, -1)}
                      aria-label="Move earlier"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={index === order.length - 1}
                      onClick={() => move(id, 1)}
                      aria-label="Move later"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      onClick={() => removeStop(id)}
                      aria-label="Remove from route"
                      title={
                        job.kind === "stop"
                          ? "Delete stop"
                          : "Remove from route (keeps job)"
                      }
                    >
                      ✕
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="panel-actions form-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={save}
            disabled={!order.length}
          >
            Save order
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
