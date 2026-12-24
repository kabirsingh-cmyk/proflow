"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type DragEvent } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  formatDayHeading,
  formatTime,
  isGhostStatus,
  rescheduleJobToSlot,
  todayIsoDate,
  weekRevenue,
  formatMoney,
  type Job,
} from "@/lib/schedule";
import {
  WEEK_END_MINUTES,
  WEEK_HOURS,
  WEEK_START_MINUTES,
  compactTime,
  doubleBookedIds,
  layoutWeekDay,
  minutesNowInScheduleTz,
  isUnassignedVisit,
  scheduleStatusLabel,
  techColorValue,
  techFirstName,
} from "@/lib/schedule-blocks";
import { canRescheduleVisit, minutesToHhmm } from "@/lib/week-grid-dnd";
import type { TeamMember } from "@/lib/team";

type MovePending = {
  job: Job;
  date: string;
  startTime: string;
};

type Props = {
  week: string[];
  jobs: Job[];
  memberById: Map<string, TeamMember>;
  memberIds: readonly string[];
  siteFor: (job: Job) => string;
  labelFor: (job: Job) => string;
  canEdit: boolean;
  onOpenDay: (date: string) => void;
  onAddJob: (date: string) => void;
};

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function weekdayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return WEEKDAY[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "";
}

export function WeekCalendar({
  week,
  jobs,
  memberById,
  memberIds,
  siteFor,
  labelFor,
  canEdit,
  onOpenDay,
  onAddJob,
}: Props) {
  const canSeePrices = useCan("nav.priceBook");
  const revenue = useMemo(() => weekRevenue(jobs), [jobs]);
  const today = todayIsoDate();
  const booked = useMemo(() => doubleBookedIds(jobs), [jobs]);
  const [nowMinutes, setNowMinutes] = useState(() => minutesNowInScheduleTz());

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropDate, setDropDate] = useState<string | null>(null);
  const [pending, setPending] = useState<MovePending | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMinutes(minutesNowInScheduleTz());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const jobsByDate = useMemo(() => {
    const map = new Map<string, Job[]>();
    for (const job of jobs) {
      const list = map.get(job.date);
      if (list) list.push(job);
      else map.set(job.date, [job]);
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

  function startTimeFromEvent(event: DragEvent<HTMLDivElement>): string {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0;
    const raw =
      WEEK_START_MINUTES +
      Math.max(0, Math.min(1, ratio)) * (WEEK_END_MINUTES - WEEK_START_MINUTES);
    const snapped = Math.round(raw / 30) * 30;
    const clamped = Math.max(
      WEEK_START_MINUTES,
      Math.min(WEEK_END_MINUTES - 30, snapped),
    );
    return minutesToHhmm(clamped);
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
    setDropDate(null);
    setError(null);
  }

  function onDragEnd() {
    setDraggingId(null);
    setDropDate(null);
  }

  function onDropDay(event: DragEvent<HTMLDivElement>, date: string) {
    event.preventDefault();
    if (!canEdit) return;
    const jobId =
      event.dataTransfer.getData("text/proflow-job-id") ||
      event.dataTransfer.getData("text/plain");
    const startTime = startTimeFromEvent(event);
    setDraggingId(null);
    setDropDate(null);
    if (!jobId) return;
    const job = jobs.find((item) => item.id === jobId);
    if (!job || !canRescheduleVisit(job)) return;
    if (job.date === date && job.startTime === startTime) return;
    setPending({ job, date, startTime });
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
    flash(`Moved to ${formatDayHeading(date)} · ${formatTime(startTime)}`);
  }

  const showNow =
    week.includes(today) &&
    nowMinutes >= WEEK_START_MINUTES &&
    nowMinutes <= WEEK_END_MINUTES;
  const nowTop =
    ((nowMinutes - WEEK_START_MINUTES) / (WEEK_END_MINUTES - WEEK_START_MINUTES)) *
    100;

  return (
    <div className={`week-calendar${draggingId ? " is-dnd-active" : ""}`}>
      <div className="week-revenue panel settings-panel">
        <span className="rev-done">
          <strong>
            {revenue.doneCount} done
            {canSeePrices ? ` · ${formatMoney(revenue.doneCents)}` : ""}
          </strong>
        </span>
        <span className="rev-sched">
          <strong>
            {revenue.scheduledCount} scheduled
            {canSeePrices
              ? ` · ${formatMoney(revenue.scheduledCents)} projected`
              : ""}
          </strong>
        </span>
        {canEdit ? (
          <span className="week-dnd-hint">Drag visits to a day · half-hour · confirm move</span>
        ) : null}
      </div>

      <div className="week-grid-wrap panel settings-panel">
        <div className="week-grid" role="grid" aria-label="Week schedule">
          <div className="week-grid-corner" />
          {week.map((date) => {
            const count = jobs.filter((job) => job.date === date).length;
            const isToday = date === today;
            return (
              <button
                key={date}
                type="button"
                className={`week-grid-dayhead${isToday ? " is-today" : ""}`}
                onClick={() => onOpenDay(date)}
              >
                <span className="week-day-name">{weekdayLabel(date)}</span>
                <span className={`week-day-num${isToday ? " is-today" : ""}`}>
                  {Number(date.slice(8))}
                </span>
                <span className="week-day-count">{count}</span>
              </button>
            );
          })}
          <div className="week-grid-gutter">
            {WEEK_HOURS.map((hour) => (
              <div key={hour} className="week-grid-time">
                {hour > 12 ? hour - 12 : hour}
                {hour >= 12 ? " PM" : " AM"}
              </div>
            ))}
          </div>
          {week.map((date) => {
            const dayJobs = jobsByDate.get(date) || [];
            const layouts = layoutWeekDay(dayJobs);
            const isToday = date === today;
            return (
              <div
                key={date}
                className={`week-day-col${isToday ? " is-today" : ""}${dropDate === date ? " is-drop-target" : ""}`}
                onDragOver={(event) => {
                  if (!draggingId || !canEdit) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (dropDate !== date) setDropDate(date);
                }}
                onDragLeave={() => {
                  if (dropDate === date) setDropDate(null);
                }}
                onDrop={(event) => onDropDay(event, date)}
              >
                {WEEK_HOURS.map((hour) => (
                  <div key={hour} className="week-hour-line" />
                ))}
                {canEdit && !dayJobs.length ? (
                  <button
                    type="button"
                    className="week-cell-add"
                    aria-label={`Add job ${date}`}
                    onClick={() => onAddJob(date)}
                  >
                    +
                  </button>
                ) : null}
                {layouts.map((layout) => {
                  const job = layout.job;
                  const member = job.assigneeId
                    ? memberById.get(job.assigneeId)
                    : undefined;
                  const doubleBooked = booked.has(job.id);
                  const unassigned = isUnassignedVisit(job);
                  const status = scheduleStatusLabel(job, doubleBooked);
                  const draggable = canEdit && canRescheduleVisit(job);
                  const showSite = job.durationMinutes >= 90;
                  return (
                    <Link
                      key={job.id}
                      href={`/jobs/${job.id}`}
                      draggable={draggable}
                      onDragStart={(event) => onDragStart(event, job)}
                      onDragEnd={onDragEnd}
                      className={`week-block${job.status === "done" ? " is-done" : ""}${unassigned ? " is-unassigned" : ""}${doubleBooked ? " is-double" : ""}${isGhostStatus(job.status) ? " is-ghost" : ""}${draggingId === job.id ? " is-dragging" : ""}${draggable ? " is-draggable" : ""}`}
                      style={{
                        top: `${layout.topPct}%`,
                        height: `${layout.heightPct}%`,
                        left: `calc(${layout.leftPct}% + 2px)`,
                        width: `calc(${layout.widthPct}% - 4px)`,
                        ["--tech" as string]: techColorValue(job.assigneeId, memberIds),
                      }}
                      title={
                        draggable
                          ? `${labelFor(job)} · drag to move`
                          : labelFor(job)
                      }
                      onClick={(event) => {
                        if (draggingId === job.id) event.preventDefault();
                      }}
                    >
                      <span className="week-block-title">
                        <span className="week-tech-dot" aria-hidden />
                        <span className="week-block-name">
                          {job.kind === "assessment" ? "Assessment" : job.title}
                        </span>
                      </span>
                      <span className="week-block-meta">
                        {compactTime(job.startTime)} · {techFirstName(member?.fullName)}
                      </span>
                      {showSite ? (
                        <span className="week-block-site">{siteFor(job)}</span>
                      ) : null}
                      {status ? (
                        <span
                          className={`job-status week-block-status${doubleBooked ? " tone-cancelled" : unassigned ? " tone-unassigned" : job.status === "en_route" ? " tone-en-route" : " tone-progress"}`}
                          title={status}
                        >
                          <span className="week-block-status-label">{status}</span>
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
                {showNow && isToday ? (
                  <div className="week-now" style={{ top: `${nowTop}%` }} aria-hidden>
                    <span className="week-now-dot" />
                  </div>
                ) : null}
              </div>
            );
          })}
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
            <h2 id="week-move-title" className="page-title">
              Move visit?
            </h2>
            <p className="page-summary">
              <strong>{labelFor(pending.job)}</strong>
              <br />
              {formatDayHeading(pending.job.date)} · {formatTime(pending.job.startTime)}
              {" → "}
              {formatDayHeading(pending.date)} · {formatTime(pending.startTime)}
            </p>
            {pending.job.seriesId ? (
              <p className="field-hint">
                Recurring series — this moves only this occurrence, not the whole chain.
              </p>
            ) : null}
            <div className="week-move-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={confirmMove}>
                Move visit
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
