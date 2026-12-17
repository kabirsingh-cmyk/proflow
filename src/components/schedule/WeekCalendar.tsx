"use client";

import Link from "next/link";
import { useMemo, useState, type DragEvent } from "react";
import {
  formatDayHeading,
  formatDayShort,
  formatMoney,
  formatTime,
  isGhostStatus,
  minutesFromMidnight,
  rescheduleJobToSlot,
  todayIsoDate,
  weekRevenue,
  type Job,
} from "@/lib/schedule";
import {
  canRescheduleVisit,
  halfHourSlotFromHourAndRatio,
} from "@/lib/week-grid-dnd";
import type { Crew } from "@/lib/team";
import { techColorVar } from "@/lib/tech-color";

const WEEK_HOURS = Array.from({ length: 13 }, (_, i) => i + 7); // 7–19

function statusToneClass(job: Job): string {
  if (isGhostStatus(job.status)) return "is-ghost";
  if (job.status === "done") return "is-done";
  if (
    job.status === "en_route" ||
    job.status === "in_progress" ||
    job.status === "paused"
  ) {
    return "is-live";
  }
  return "is-sched";
}

type DropSlot = { date: string; hour: number; startTime: string };

type MovePending = {
  job: Job;
  date: string;
  startTime: string;
};

type Props = {
  week: string[];
  jobs: Job[];
  crewById: Map<string, Crew>;
  labelFor: (job: Job) => string;
  canEdit: boolean;
  onOpenDay: (date: string) => void;
  onAddJob: (date: string) => void;
};

export function WeekCalendar({
  week,
  jobs,
  crewById,
  labelFor,
  canEdit,
  onOpenDay,
  onAddJob,
}: Props) {
  const revenue = useMemo(() => weekRevenue(jobs), [jobs]);
  const today = todayIsoDate();
  const membershipIds = useMemo(
    () => [...crewById.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    [crewById],
  );

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<DropSlot | null>(null);
  const [pending, setPending] = useState<MovePending | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const jobsByCell = useMemo(() => {
    const map = new Map<string, Job[]>();
    for (const job of jobs) {
      const hour = Math.floor(minutesFromMidnight(job.startTime) / 60);
      const key = `${job.date}|${hour}`;
      const list = map.get(key);
      if (list) list.push(job);
      else map.set(key, [job]);
    }
    return map;
  }, [jobs]);

  function flash(message: string, isError = false) {
    if (isError) {
      setError(message);
      setToast(null);
      window.setTimeout(() => setError(null), 2800);
      return;
    }
    setToast(message);
    setError(null);
    window.setTimeout(() => setToast(null), 2200);
  }

  function slotFromEvent(
    event: DragEvent<HTMLDivElement>,
    date: string,
    hour: number,
  ): DropSlot {
    const rect = event.currentTarget.getBoundingClientRect();
    const yRatio =
      rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0;
    return {
      date,
      hour,
      startTime: halfHourSlotFromHourAndRatio(hour, yRatio),
    };
  }

  function onDragStart(event: DragEvent<HTMLAnchorElement>, job: Job) {
    if (!canEdit || !canRescheduleVisit(job)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("text/proflow-job-id", job.id);
    event.dataTransfer.setData("text/plain", job.id);
    event.dataTransfer.effectAllowed = "move";
    setDraggingId(job.id);
    setDropSlot(null);
    setError(null);
  }

  function onDragEnd() {
    setDraggingId(null);
    setDropSlot(null);
  }

  function onDragOverCell(
    event: DragEvent<HTMLDivElement>,
    date: string,
    hour: number,
  ) {
    if (!draggingId || !canEdit) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const next = slotFromEvent(event, date, hour);
    setDropSlot((current) => {
      if (
        current &&
        current.date === next.date &&
        current.startTime === next.startTime
      ) {
        return current;
      }
      return next;
    });
  }

  function onDropCell(
    event: DragEvent<HTMLDivElement>,
    date: string,
    hour: number,
  ) {
    event.preventDefault();
    if (!canEdit) return;
    const jobId =
      event.dataTransfer.getData("text/proflow-job-id") ||
      event.dataTransfer.getData("text/plain");
    const slot = slotFromEvent(event, date, hour);
    setDraggingId(null);
    setDropSlot(null);
    if (!jobId) return;
    const job = jobs.find((item) => item.id === jobId);
    if (!job || !canRescheduleVisit(job)) return;
    if (job.date === slot.date && job.startTime === slot.startTime) return;
    setPending({ job, date: slot.date, startTime: slot.startTime });
  }

  function confirmMove() {
    if (!pending) return;
    const { job, date, startTime } = pending;
    setPending(null);
    const result = rescheduleJobToSlot(job.id, date, startTime);
    if (!result.ok) {
      flash(result.reason, true);
      return;
    }
    flash(
      `Moved to ${formatDayHeading(date)} · ${formatTime(startTime)}`,
    );
  }

  return (
    <div className={`week-calendar${draggingId ? " is-dnd-active" : ""}`}>
      <div className="week-revenue panel settings-panel">
        <span className="rev-done">
          <strong>
            {revenue.doneCount} done · {formatMoney(revenue.doneCents)}
          </strong>
        </span>
        <span className="rev-sched">
          <strong>
            {revenue.scheduledCount} scheduled ·{" "}
            {formatMoney(revenue.scheduledCents)} projected
          </strong>
        </span>
        {canEdit ? (
          <span className="week-dnd-hint">
            Drag visits to a day · half-hour · confirm move
          </span>
        ) : null}
      </div>

      <div className="week-grid-wrap panel settings-panel">
        <div className="week-grid" role="grid" aria-label="Week schedule">
          <div className="week-grid-corner" />
          {week.map((date) => {
            const count = jobs.filter((j) => j.date === date).length;
            const isToday = date === today;
            return (
              <button
                key={date}
                type="button"
                className={`week-grid-dayhead${isToday ? " is-today" : ""}`}
                onClick={() => onOpenDay(date)}
              >
                <span>{formatDayShort(date)}</span>
                <span className="week-day-count">{count}</span>
              </button>
            );
          })}
          {WEEK_HOURS.map((hour) => (
            <div key={`row-${hour}`} className="week-grid-row">
              <div className="week-grid-time">
                {hour > 12 ? hour - 12 : hour}
                {hour >= 12 ? " PM" : " AM"}
              </div>
              {week.map((date) => {
                const cellJobs = jobsByCell.get(`${date}|${hour}`) || [];
                const isDropTarget =
                  dropSlot?.date === date && dropSlot.hour === hour;
                const dropHalf =
                  dropSlot?.startTime.endsWith(":30") ? "half-30" : "half-00";
                return (
                  <div
                    key={`${date}-${hour}`}
                    className={`week-grid-cell${isDropTarget ? " is-drop-target" : ""}${draggingId ? " is-dnd-active" : ""}`}
                    data-drop-half={isDropTarget ? dropHalf : undefined}
                    onDragOver={(event) => onDragOverCell(event, date, hour)}
                    onDragLeave={() => {
                      if (
                        dropSlot?.date === date &&
                        dropSlot.hour === hour
                      ) {
                        setDropSlot(null);
                      }
                    }}
                    onDrop={(event) => onDropCell(event, date, hour)}
                  >
                    <span className="week-half-rule" aria-hidden />
                    {cellJobs.map((job) => {
                      const crew = job.crewId
                        ? crewById.get(job.crewId)
                        : undefined;
                      const draggable =
                        canEdit && canRescheduleVisit(job);
                      return (
                        <Link
                          key={job.id}
                          href={`/schedule/${job.id}`}
                          draggable={draggable}
                          onDragStart={(event) => onDragStart(event, job)}
                          onDragEnd={onDragEnd}
                          className={`week-block ${statusToneClass(job)}${isGhostStatus(job.status) ? " is-ghost" : ""}${draggingId === job.id ? " is-dragging" : ""}${draggable ? " is-draggable" : ""}`}
                          style={{
                            borderLeftColor: techColorVar(
                              crew?.id,
                              membershipIds,
                            ),
                          }}
                          title={
                            draggable
                              ? `${labelFor(job)} · drag to move`
                              : labelFor(job)
                          }
                          onClick={(event) => {
                            if (draggingId === job.id) {
                              event.preventDefault();
                            }
                          }}
                        >
                          <strong>{formatTime(job.startTime)}</strong>
                          <span>
                            {job.kind === "assessment"
                              ? "Assessment"
                              : job.title}
                          </span>
                          {job.seriesId ? (
                            <span className="week-block-series">Series</span>
                          ) : null}
                        </Link>
                      );
                    })}
                    {!cellJobs.length && canEdit ? (
                      <button
                        type="button"
                        className="week-cell-add"
                        aria-label={`Add job ${date} ${hour}:00`}
                        onClick={() => onAddJob(date)}
                      >
                        +
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {toast ? (
        <div className="week-toast" role="status">
          {toast}
        </div>
      ) : null}
      {error ? (
        <div className="week-toast is-error" role="alert">
          {error}
        </div>
      ) : null}

      {pending ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setPending(null)}
        >
          <div
            className="modal-panel week-move-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="week-move-title"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="section-kicker">Week schedule</p>
            <h2 id="week-move-title" className="page-title">
              Move visit?
            </h2>
            <p className="page-lede">
              <strong>{labelFor(pending.job)}</strong>
              <br />
              {formatDayHeading(pending.job.date)} ·{" "}
              {formatTime(pending.job.startTime)}
              {" → "}
              {formatDayHeading(pending.date)} ·{" "}
              {formatTime(pending.startTime)}
            </p>
            {pending.job.seriesId ? (
              <p className="field-hint">
                Recurring series — this moves only this occurrence, not the
                whole chain.
              </p>
            ) : null}
            <div className="week-move-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPending(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={confirmMove}
              >
                Move visit
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
