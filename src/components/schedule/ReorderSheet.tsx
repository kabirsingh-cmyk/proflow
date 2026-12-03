"use client";

import { useMemo, useState } from "react";
import {
  compareJobs,
  formatDayHeading,
  formatTime,
  isGhostStatus,
  reorderJobsOnDay,
  type Job,
} from "@/lib/schedule";

type Props = {
  date: string;
  jobs: Job[];
  labelFor: (job: Job) => string;
  onClose: () => void;
};

export function ReorderSheet({ date, jobs, labelFor, onClose }: Props) {
  const initial = useMemo(
    () =>
      jobs
        .filter((job) => !isGhostStatus(job.status))
        .sort(compareJobs)
        .map((job) => job.id),
    [jobs],
  );
  const [order, setOrder] = useState<string[]>(initial);
  const byId = useMemo(() => new Map(jobs.map((job) => [job.id, job])), [jobs]);

  function move(id: string, direction: -1 | 1) {
    setOrder((current) => {
      const index = current.indexOf(id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= current.length) return current;
      const copy = current.slice();
      const tmp = copy[index];
      copy[index] = copy[next];
      copy[next] = tmp;
      return copy;
    });
  }

  function save() {
    reorderJobsOnDay(date, order);
    onClose();
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-labelledby="reorder-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="section-kicker">Route</p>
            <h2 id="reorder-title" className="panel-title">
              Reorder stops
            </h2>
            <p className="field-hint">{formatDayHeading(date)}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        {order.length === 0 ? (
          <p className="empty-column">
            No scheduled stops for this crew on this date.
          </p>
        ) : (
          <ol className="reorder-list">
            {order.map((id, index) => {
              const job = byId.get(id);
              if (!job) return null;
              return (
                <li key={id} className="reorder-row">
                  <span className="reorder-index">{index + 1}</span>
                  <div>
                    <strong>{labelFor(job)}</strong>
                    <p className="field-hint">
                      {formatTime(job.startTime)}
                      {job.kind === "stop"
                        ? " · Non-service stop"
                        : job.kind === "assessment"
                          ? " · Assessment"
                          : ""}
                    </p>
                  </div>
                  <div className="reorder-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={index === 0}
                      onClick={() => move(id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={index === order.length - 1}
                      onClick={() => move(id, 1)}
                    >
                      ↓
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="panel-actions form-actions">
          <button type="button" className="btn btn-primary" onClick={save} disabled={!order.length}>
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
