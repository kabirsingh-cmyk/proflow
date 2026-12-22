"use client";

import Link from "next/link";
import { useMemo, useState, type DragEvent } from "react";
import {
  STATUS_LABELS,
  compareMonthJobs,
  formatDayHeading,
  formatTime,
  isAnytimeJob,
  isGhostStatus,
  isOverdue,
  monthChipLabel,
  monthMatrix,
  monthSummary,
  rescheduleJobToDate,
  todayIsoDate,
  type Job,
} from "@/lib/schedule";
import { canRescheduleVisit } from "@/lib/week-grid-dnd";
import {
  doubleBookedIds,
  isUnassignedVisit,
  scheduleStatusLabel,
  techColorValue,
} from "@/lib/schedule-blocks";

const VISIBLE_CHIPS = 4;
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

type Props = {
  focusDate: string;
  jobs: Job[];
  memberIds: readonly string[];
  labelFor: (job: Job) => string;
  canEdit: boolean;
  onOpenDay: (date: string) => void;
  onAddJob: (date: string) => void;
  onOpenJob?: (jobId: string) => void;
};

export function MonthCalendar({
  focusDate,
  jobs,
  memberIds,
  labelFor,
  canEdit,
  onOpenDay,
  onAddJob,
  onOpenJob,
}: Props) {
  const month = useMemo(() => monthMatrix(focusDate), [focusDate]);
  const monthPrefix = focusDate.slice(0, 7);
  const today = todayIsoDate();
  const inMonthJobs = useMemo(
    () => jobs.filter((job) => job.date.startsWith(monthPrefix)),
    [jobs, monthPrefix],
  );
  const summary = useMemo(() => monthSummary(inMonthJobs), [inMonthJobs]);

  const booked = useMemo(() => doubleBookedIds(jobs), [jobs]);

  const jobsByDate = useMemo(() => {
    const map = new Map<string, Job[]>();
    for (const job of jobs) {
      const list = map.get(job.date);
      if (list) list.push(job);
      else map.set(job.date, [job]);
    }
    for (const list of map.values()) list.sort(compareMonthJobs);
    return map;
  }, [jobs]);

  const [daySheetDate, setDaySheetDate] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropDate, setDropDate] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const sheetJobs = daySheetDate
    ? (jobsByDate.get(daySheetDate) || []).slice()
    : [];

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function openDaySheet(date: string) {
    setDaySheetDate(date);
  }

  function onDragStart(
    event: DragEvent<HTMLAnchorElement | HTMLButtonElement>,
    job: Job,
  ) {
    if (!canEdit || !canRescheduleVisit(job)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("text/proflow-job-id", job.id);
    event.dataTransfer.setData("text/plain", job.id);
    event.dataTransfer.effectAllowed = "move";
    setDraggingId(job.id);
  }

  function onDragEnd() {
    setDraggingId(null);
    setDropDate(null);
  }

  function onDragOverCell(event: DragEvent<HTMLDivElement>, date: string) {
    if (!draggingId || !canEdit) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropDate !== date) setDropDate(date);
  }

  function onDropCell(event: DragEvent<HTMLDivElement>, date: string) {
    event.preventDefault();
    const jobId =
      event.dataTransfer.getData("text/proflow-job-id") ||
      event.dataTransfer.getData("text/plain");
    setDraggingId(null);
    setDropDate(null);
    if (!canEdit || !jobId) return;
    const job = jobs.find((item) => item.id === jobId);
    if (!job || job.date === date) return;
    if (!canRescheduleVisit(job)) {
      flash("Live, finished, or cancelled visits stay put.");
      return;
    }
    const result = rescheduleJobToDate(jobId, date);
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    flash(`Moved to ${formatDayHeading(date)}`);
  }

  return (
    <div className="month-calendar">
      <div className="month-summary-strip" aria-live="polite">
        <span>
          <strong>{summary.total}</strong> visits this month
        </span>
        <span className="saved-pill">{summary.daysWithWork} days booked</span>
        {summary.done > 0 ? (
          <span className="saved-pill">{summary.done} done</span>
        ) : null}
        {summary.unassigned > 0 ? (
          <span className="edit-pill">{summary.unassigned} unassigned</span>
        ) : null}
        {summary.overdue > 0 ? (
          <span className="edit-pill">{summary.overdue} overdue</span>
        ) : null}
        {summary.onDemand > 0 ? (
          <span className="saved-pill">{summary.onDemand} anytime</span>
        ) : null}
        <span className="month-summary-hint">
          {canEdit
            ? "Drag visits between days · click a chip for the job · day header opens overview"
            : "Click a chip for the job · day header opens overview"}
        </span>
      </div>

      <div className="month-grid panel settings-panel" role="grid" aria-label="Month calendar">
        {DOW.map((d) => (
          <div key={d} className="month-dow" role="columnheader">
            {d}
          </div>
        ))}
        {month.flat().map((date, index) => {
          if (!date) {
            return <div key={`empty-${index}`} className="month-cell is-pad" />;
          }
          const inMonth = date.startsWith(monthPrefix);
          const dayJobs = jobsByDate.get(date) || [];
          const isToday = date === today;
          const visible = dayJobs.slice(0, VISIBLE_CHIPS);
          const overflow = dayJobs.length - visible.length;
          const isDropTarget = dropDate === date && draggingId != null;

          return (
            <div
              key={date}
              role="gridcell"
              className={`month-cell${inMonth ? "" : " is-outside"}${isToday ? " is-today" : ""}${dayJobs.length ? " has-jobs" : " is-empty"}${isDropTarget ? " is-drop-target" : ""}${draggingId ? " is-dnd-active" : ""}`}
              onDragOver={(event) => onDragOverCell(event, date)}
              onDragLeave={() => {
                if (dropDate === date) setDropDate(null);
              }}
              onDrop={(event) => onDropCell(event, date)}
            >
              <div className="month-cell-head">
                <button
                  type="button"
                  className="month-cell-num"
                  onClick={() => openDaySheet(date)}
                  aria-label={`${formatDayHeading(date)}, ${dayJobs.length} visits`}
                >
                  {Number(date.slice(8))}
                </button>
                {dayJobs.length > 0 ? (
                  <span className="month-cell-count" aria-hidden>
                    {dayJobs.length}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="month-cell-add"
                  aria-label={`Add job on ${date}`}
                  onClick={() => onAddJob(date)}
                >
                  +
                </button>
              </div>

              <div className="month-bars">
                {visible.map((job) => {
                  const overdue = isOverdue(job, today);
                  const draggable =
                    canEdit && canRescheduleVisit(job);
                  const doubleBooked = booked.has(job.id);
                  const unassigned = isUnassignedVisit(job);
                  const status = scheduleStatusLabel(job, doubleBooked);
                  const chipClass = `month-bar${isGhostStatus(job.status) ? " is-ghost" : ""}${job.status === "done" ? " is-done" : ""}${unassigned ? " is-unassigned" : ""}${doubleBooked ? " is-double" : ""}${overdue ? " is-overdue" : ""}${isAnytimeJob(job) ? " is-anytime" : ""}${draggingId === job.id ? " is-dragging" : ""}${draggable ? " is-draggable" : ""}`;
                  const chipStyle = {
                    ["--tech" as string]: techColorValue(job.assigneeId, memberIds),
                  };
                  const chipBody = (
                    <>
                      {job.status === "done" ? (
                        <span className="month-bar-check" aria-hidden>
                          ✓
                        </span>
                      ) : null}
                      <span className="week-tech-dot" aria-hidden />
                      <span className="month-bar-text">{monthChipLabel(job)}</span>
                      {status ? <span className="month-bar-status">{status}</span> : null}
                    </>
                  );
                  if (onOpenJob) {
                    return (
                      <button
                        key={job.id}
                        type="button"
                        draggable={draggable}
                        onDragStart={(event) => onDragStart(event, job)}
                        onDragEnd={onDragEnd}
                        className={chipClass}
                        style={chipStyle}
                        title={`${labelFor(job)} · ${STATUS_LABELS[job.status]}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenJob(job.id);
                        }}
                      >
                        {chipBody}
                      </button>
                    );
                  }
                  return (
                    <Link
                      key={job.id}
                      href={`/schedule/${job.id}`}
                      draggable={draggable}
                      onDragStart={(event) => onDragStart(event, job)}
                      onDragEnd={onDragEnd}
                      className={chipClass}
                      style={chipStyle}
                      title={`${labelFor(job)} · ${STATUS_LABELS[job.status]}`}
                      onClick={(event) => {
                        // Keep navigation; stop cell sheet from stealing intent.
                        event.stopPropagation();
                      }}
                    >
                      {chipBody}
                    </Link>
                  );
                })}
                {overflow > 0 ? (
                  <button
                    type="button"
                    className="month-more"
                    onClick={() => openDaySheet(date)}
                  >
                    +{overflow} more
                  </button>
                ) : null}
                {!dayJobs.length ? (
                  <button
                    type="button"
                    className="month-cell-empty-add"
                    onClick={() => onAddJob(date)}
                  >
                    Add job
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {toast ? (
        <div className="month-toast" role="status">
          {toast}
        </div>
      ) : null}

      {daySheetDate ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setDaySheetDate(null)}
        >
          <div
            className="modal-panel month-day-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="month-day-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="month-day-sheet-head">
              <div>
                <h2 id="month-day-sheet-title" className="page-title">
                  {formatDayHeading(daySheetDate)}
                </h2>
                {sheetJobs.length ? (
                  <p className="page-summary">
                    {sheetJobs.length} visit{sheetJobs.length === 1 ? "" : "s"} on the calendar
                  </p>
                ) : (
                  <p className="page-lede">
                    No visits yet — schedule one or open the day board.
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDaySheetDate(null)}
              >
                Close
              </button>
            </div>

            <ul className="month-day-sheet-list">
              {sheetJobs.map((job) => {
                return (
                  <li key={job.id}>
                    {onOpenJob ? (
                      <button
                        type="button"
                        className={`month-day-sheet-row${isGhostStatus(job.status) ? " is-ghost" : ""}${job.status === "done" ? " is-done" : ""}${!job.assigneeId ? " is-unassigned" : ""}${booked.has(job.id) ? " is-double" : ""}`}
                        style={{
                          ["--tech" as string]: techColorValue(job.assigneeId, memberIds),
                        }}
                        onClick={() => onOpenJob(job.id)}
                      >
                        <span className="month-day-sheet-time">
                          {isAnytimeJob(job)
                            ? "Anytime"
                            : formatTime(job.startTime)}
                        </span>
                        <span className="month-day-sheet-body">
                          <strong>{labelFor(job)}</strong>
                          <span>
                            {STATUS_LABELS[job.status]}
                            {!job.assigneeId ? " · Unassigned" : ""}
                          </span>
                        </span>
                      </button>
                    ) : (
                    <Link
                      href={`/schedule/${job.id}`}
                      className={`month-day-sheet-row${isGhostStatus(job.status) ? " is-ghost" : ""}${job.status === "done" ? " is-done" : ""}${!job.assigneeId ? " is-unassigned" : ""}${booked.has(job.id) ? " is-double" : ""}`}
                      style={{
                        ["--tech" as string]: techColorValue(job.assigneeId, memberIds),
                      }}
                    >
                      <span className="month-day-sheet-time">
                        {isAnytimeJob(job)
                          ? "Anytime"
                          : formatTime(job.startTime)}
                      </span>
                      <span className="month-day-sheet-body">
                        <strong>{labelFor(job)}</strong>
                        <span>
                          {STATUS_LABELS[job.status]}
                          {!job.assigneeId ? " · Unassigned" : ""}
                        </span>
                      </span>
                    </Link>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="month-day-sheet-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  const date = daySheetDate;
                  setDaySheetDate(null);
                  onOpenDay(date);
                }}
              >
                Open day board
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const date = daySheetDate;
                  setDaySheetDate(null);
                  onAddJob(date);
                }}
              >
                + Add job
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
