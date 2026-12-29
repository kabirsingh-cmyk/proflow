"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { isDialogEscapeKey } from "@/lib/dialog-escape";
import { AddressAutocomplete } from "@/components/places/AddressAutocomplete";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import type { ResolvedAddress } from "@/lib/google/places";
import {
  addJobsToRoute,
  compareJobs,
  createNonServiceStop,
  formatTime,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  isGhostStatus,
  subscribeSchedule,
  type Job,
} from "@/lib/schedule";

type Props = {
  date: string;
  crewId: string | null;
  assigneeId?: string | null;
  /** Shown in the sheet hint — crew or solo tech name. */
  laneLabel?: string | null;
  onClose: () => void;
};

type Mode = "job" | "address";

export function AddStopSheet({
  date,
  crewId,
  assigneeId = null,
  laneLabel = null,
  onClose,
}: Props) {
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const [mode, setMode] = useState<Mode>("job");
  const [selectedJobIds, setSelectedJobIds] = useState<string[]>([]);
  const [title, setTitle] = useState("Lunch Break");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [duration, setDuration] = useState(30);
  const [startTime, setStartTime] = useState("12:00");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isDialogEscapeKey(event) || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );

  const poolJobs = useMemo(
    () =>
      schedule.jobs
        .filter((job) => {
          if (job.date !== date) return false;
          if (isGhostStatus(job.status) || job.status === "done") return false;
          if (job.status === "in_progress" || job.status === "paused") return false;
          if (job.kind === "stop") return false;
          // Already on this lane — skip
          if (crewId && job.crewId === crewId) return false;
          if (!crewId && assigneeId && !job.crewId && job.assigneeId === assigneeId) {
            return false;
          }
          // Prefer unassigned, but allow pulling from other lanes
          return true;
        })
        .sort(compareJobs),
    [schedule.jobs, date, crewId, assigneeId],
  );

  const unassignedFirst = useMemo(() => {
    const unassigned = poolJobs.filter((job) => !job.crewId && !job.assigneeId);
    const assigned = poolJobs.filter((job) => job.crewId || job.assigneeId);
    return [...unassigned, ...assigned];
  }, [poolJobs]);

  function toggleJob(id: string) {
    setSelectedJobIds((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }

  function labelFor(job: Job) {
    const customer = job.customerId
      ? customerById.get(job.customerId)
      : undefined;
    return customer ? `${job.title} · ${displayName(customer)}` : job.title;
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (mode === "job") {
      if (!selectedJobIds.length) {
        setError("Pick at least one job to add to this route.");
        return;
      }
      addJobsToRoute(selectedJobIds, {
        date,
        crewId,
        assigneeId: crewId ? null : assigneeId,
      });
      onClose();
      return;
    }

    if (!title.trim()) {
      setError("Name this stop.");
      return;
    }
    createNonServiceStop({
      title,
      address,
      durationMinutes: duration,
      date,
      startTime,
      crewId,
      assigneeId: crewId ? null : assigneeId,
      lat,
      lng,
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-labelledby="add-stop-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <h2 id="add-stop-title" className="panel-title">
              Add stop
            </h2>
            <p className="field-hint">
              {laneLabel ? `${laneLabel} · ` : ""}
              Pull an existing job onto this day route, or add a non-service
              address stop (lunch, dump, yard).
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="chip-row" style={{ marginBottom: "0.85rem" }}>
          <button
            type="button"
            className={`chip${mode === "job" ? " is-selected" : ""}`}
            onClick={() => setMode("job")}
          >
            Existing job
          </button>
          <button
            type="button"
            className={`chip${mode === "address" ? " is-selected" : ""}`}
            onClick={() => setMode("address")}
          >
            Address stop
          </button>
        </div>

        <form className="modal-form" onSubmit={save}>
          {mode === "job" ? (
            unassignedFirst.length === 0 ? (
              <p className="empty-column">
                No other jobs on {date} to add. Create a job first, or use an
                address stop.
              </p>
            ) : (
              <ul className="dispatch-job-list">
                {unassignedFirst.map((job) => {
                  const checked = selectedJobIds.includes(job.id);
                  const inPool = !job.crewId && !job.assigneeId;
                  return (
                    <li key={job.id}>
                      <label
                        className={`dispatch-job-row${checked ? " is-selected" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleJob(job.id)}
                        />
                        <div>
                          <strong>{labelFor(job)}</strong>
                          <p className="field-hint">
                            {formatTime(job.startTime)}
                            {inPool ? " · Unassigned" : " · On another lane"}
                            {job.lat != null && job.lng != null
                              ? " · Mapped"
                              : " · No pin"}
                          </p>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <>
              <label className="field">
                <span className="field-label">Name</span>
                <input
                  className="field-control"
                  value={title}
                  placeholder="e.g. Lunch Break"
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <AddressAutocomplete
                label="Address"
                value={address}
                placeholder="Optional — search or type"
                onChange={(next) => {
                  setAddress(next);
                  setLat(null);
                  setLng(null);
                }}
                onResolved={(place: ResolvedAddress) => {
                  setAddress(place.formattedAddress || place.line1);
                  setLat(place.lat);
                  setLng(place.lng);
                }}
              />
              <div className="form-grid-2">
                <label className="field">
                  <span className="field-label">Start time</span>
                  <input
                    type="time"
                    className="field-control"
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Duration (minutes)</span>
                  <input
                    type="number"
                    min={5}
                    className="field-control"
                    value={duration}
                    onChange={(event) =>
                      setDuration(Number(event.target.value) || 30)
                    }
                  />
                </label>
              </div>
            </>
          )}

          {error ? <p className="form-error">{error}</p> : null}
          <div className="panel-actions form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mode === "job" && !selectedJobIds.length}
            >
              {mode === "job"
                ? `Add to route${selectedJobIds.length ? ` (${selectedJobIds.length})` : ""}`
                : "Save stop"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
