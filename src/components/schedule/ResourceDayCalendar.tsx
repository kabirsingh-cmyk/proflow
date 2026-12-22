"use client";

import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
} from "react";
import {
  STATUS_LABELS,
  endTime,
  formatTime,
  isAnytimeJob,
  type Job,
} from "@/lib/schedule";
import { canRescheduleVisit } from "@/lib/week-grid-dnd";
import { techColorValue } from "@/lib/schedule-blocks";
import {
  RESOURCE_DAY_END_HOUR,
  RESOURCE_DAY_HOURS,
  RESOURCE_DAY_START_HOUR,
  minutesFromHhmm,
  resourceDayClock,
  resourceDayJobLayout,
  resourceHourLabel,
  schedulerRowIdForJob,
  snapQuarterHour,
  stackResourceDayJobs,
  type SchedulerRow,
} from "@/lib/jobs-calendar";
import type { Crew } from "@/lib/team";

type DropTarget = { rowId: string; hour: number };

type Props = {
  jobs: Job[];
  rows: SchedulerRow[];
  soloIds: ReadonlySet<string>;
  crews: readonly Pick<Crew, "id" | "memberIds">[];
  memberIds: readonly string[];
  labelFor: (job: Job) => string;
  canEdit: boolean;
  onOpenJob: (jobId: string) => void;
  onDropJob: (jobId: string, target: DropTarget) => void;
  onResizeJob: (jobId: string, startTime: string, durationMinutes: number) => void;
};

function jobIdFromDrop(event: DragEvent): string {
  return (
    event.dataTransfer.getData("text/proflow-job-id") ||
    event.dataTransfer.getData("text/plain")
  );
}

export function ResourceDayCalendar({
  jobs,
  rows,
  soloIds,
  crews,
  memberIds,
  labelFor,
  canEdit,
  onOpenJob,
  onDropJob,
  onResizeJob,
}: Props) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const resizeRef = useRef<{
    jobId: string;
    edge: "start" | "end";
    originStart: number;
    originEnd: number;
    moved: boolean;
  } | null>(null);
  const [resizingId, setResizingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    jobId: string;
    start: number;
    duration: number;
  } | null>(null);

  function minutesAtClientX(clientX: number): number {
    const grid = gridRef.current;
    const dayStart = RESOURCE_DAY_START_HOUR * 60;
    const dayEnd = RESOURCE_DAY_END_HOUR * 60;
    if (!grid) return dayStart;
    const rect = grid.getBoundingClientRect();
    const corner = grid.querySelector(".resource-corner");
    const labelWidth = corner?.getBoundingClientRect().width ?? 168;
    const hourWidth = Math.max(
      1,
      (rect.width - labelWidth) / RESOURCE_DAY_HOURS.length,
    );
    const raw =
      dayStart + ((clientX - rect.left - labelWidth) / hourWidth) * 60;
    return Math.max(dayStart, Math.min(dayEnd, snapQuarterHour(raw)));
  }

  function startResize(
    event: PointerEvent<HTMLSpanElement>,
    job: Job,
    edge: "start" | "end",
  ) {
    if (!canEdit || !canRescheduleVisit(job)) return;
    event.preventDefault();
    event.stopPropagation();
    const originStart = minutesFromHhmm(job.startTime);
    resizeRef.current = {
      jobId: job.id,
      edge,
      originStart,
      originEnd: originStart + job.durationMinutes,
      moved: false,
    };
    setResizingId(job.id);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events in tests may not support capture.
    }
  }

  function applyResizeAt(clientX: number) {
    const state = resizeRef.current;
    if (!state) return null;
    state.moved = true;
    const snapped = minutesAtClientX(clientX);
    const dayStart = RESOURCE_DAY_START_HOUR * 60;
    const dayEnd = RESOURCE_DAY_END_HOUR * 60;
    const next =
      state.edge === "start"
        ? (() => {
            const nextStart = Math.max(
              dayStart,
              Math.min(snapped, state.originEnd - 15),
            );
            return {
              jobId: state.jobId,
              start: nextStart,
              duration: state.originEnd - nextStart,
            };
          })()
        : (() => {
            const nextEnd = Math.min(
              dayEnd,
              Math.max(snapped, state.originStart + 15),
            );
            return {
              jobId: state.jobId,
              start: state.originStart,
              duration: nextEnd - state.originStart,
            };
          })();
    setPreview(next);
    return next;
  }

  function moveResize(event: PointerEvent<HTMLSpanElement>) {
    applyResizeAt(event.clientX);
  }

  function endResize(event?: PointerEvent<HTMLSpanElement>) {
    const state = resizeRef.current;
    const next = event ? applyResizeAt(event.clientX) : preview;
    resizeRef.current = null;
    setResizingId(null);
    setPreview(null);
    if (!state?.moved || !next || next.jobId !== state.jobId) return;
    onResizeJob(state.jobId, resourceDayClock(next.start), next.duration);
  }

  useEffect(() => {
    function onMove(event: globalThis.PointerEvent) {
      if (!resizeRef.current) return;
      applyResizeAt(event.clientX);
    }
    function onUp(event: globalThis.PointerEvent) {
      if (!resizeRef.current) return;
      endResize({ clientX: event.clientX } as PointerEvent<HTMLSpanElement>);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // Resize helpers close over the latest grid ref and callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onResizeJob]);

  return (
    <div className="resource-board">
      <div
        ref={gridRef}
        className="resource-day-grid"
        style={{
          gridTemplateColumns: `168px repeat(${RESOURCE_DAY_HOURS.length}, minmax(64px, 1fr))`,
        }}
      >
        <div className="resource-corner">Crew / tech</div>
        {RESOURCE_DAY_HOURS.map((hour) => (
          <div key={hour} className="resource-col-head">
            {resourceHourLabel(hour)}
          </div>
        ))}
        {rows.map((row) => {
          const rowJobs = jobs
            .filter((job) => schedulerRowIdForJob(job, soloIds, crews) === row.id)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          const stack = stackResourceDayJobs(
            rowJobs.map((job) => {
              const live = preview?.jobId === job.id ? preview : null;
              return {
                id: job.id,
                startMinutes: live?.start ?? minutesFromHhmm(job.startTime),
                durationMinutes: live?.duration ?? job.durationMinutes,
              };
            }),
          );
          const placementById = new Map(
            stack.placements.map((placement) => [placement.id, placement]),
          );
          return (
            <div key={row.id} className="resource-row">
              <div
                className="resource-row-label"
                style={{ minHeight: stack.rowHeight }}
              >
                <div>
                  <span
                    className="crew-swatch"
                    style={{ background: row.color }}
                    aria-hidden
                  />
                  {row.name}
                </div>
                <small>{row.sub}</small>
              </div>
              <div
                className="resource-row-track"
                style={{
                  gridTemplateColumns: `repeat(${RESOURCE_DAY_HOURS.length}, minmax(64px, 1fr))`,
                  minHeight: stack.rowHeight,
                }}
              >
                {RESOURCE_DAY_HOURS.map((hour) => {
                  const key = `${row.id}:${hour}`;
                  return (
                    <div
                      key={key}
                      className={`resource-slot${dropKey === key ? " is-drop" : ""}`}
                      style={{ minHeight: stack.rowHeight }}
                      onDragOver={(event) => {
                        if (!canEdit) return;
                        event.preventDefault();
                        setDropKey(key);
                      }}
                      onDragLeave={() => {
                        if (dropKey === key) setDropKey(null);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDropKey(null);
                        const id = jobIdFromDrop(event);
                        if (id) onDropJob(id, { rowId: row.id, hour });
                      }}
                    />
                  );
                })}
                {rowJobs.map((job) => {
                  const live = preview?.jobId === job.id ? preview : null;
                  const start = live?.start ?? minutesFromHhmm(job.startTime);
                  const duration = live?.duration ?? job.durationMinutes;
                  const { left, width } = resourceDayJobLayout(start, duration);
                  const placement = placementById.get(job.id);
                  const draggable = canEdit && canRescheduleVisit(job);
                  const startLabel = live
                    ? resourceDayClock(live.start)
                    : job.startTime;
                  const endLabel = live
                    ? endTime(resourceDayClock(live.start), live.duration)
                    : endTime(job.startTime, job.durationMinutes);
                  return (
                    <button
                      key={job.id}
                      type="button"
                      draggable={draggable && resizingId !== job.id}
                      className={`resource-job${schedulerRowIdForJob(job, soloIds, crews) === "unassigned" ? " is-unassigned" : ""}${job.status === "done" ? " is-done" : ""}${draggingId === job.id ? " is-dragging" : ""}`}
                      style={{
                        left: `${left}%`,
                        width: `calc(${width}% - 4px)`,
                        top: placement?.top ?? 6,
                        height: placement?.height ?? 64,
                        ["--tech" as string]: techColorValue(
                          job.assigneeId,
                          memberIds,
                        ),
                      }}
                      title={`${labelFor(job)} · ${STATUS_LABELS[job.status]}`}
                      onClick={() => onOpenJob(job.id)}
                      onDragStart={(event) => {
                        if (!draggable) {
                          event.preventDefault();
                          return;
                        }
                        event.dataTransfer.setData("text/proflow-job-id", job.id);
                        event.dataTransfer.setData("text/plain", job.id);
                        setDraggingId(job.id);
                      }}
                      onDragEnd={() => setDraggingId(null)}
                    >
                      {draggable ? (
                        <span
                          className="resource-resize is-start"
                          onClick={(event) => event.stopPropagation()}
                          onPointerDown={(event) => startResize(event, job, "start")}
                          onPointerMove={moveResize}
                          onPointerUp={endResize}
                          onPointerCancel={endResize}
                        />
                      ) : null}
                      <span className="resource-job-title">
                        {job.kind === "assessment" ? "Assessment" : job.title}
                      </span>
                      <span className="resource-job-meta">
                        {isAnytimeJob(job)
                          ? "Anytime"
                          : `${formatTime(startLabel)}–${formatTime(endLabel)}`}{" "}
                        · {STATUS_LABELS[job.status]}
                      </span>
                      {draggable ? (
                        <span
                          className="resource-resize is-end"
                          onClick={(event) => event.stopPropagation()}
                          onPointerDown={(event) => startResize(event, job, "end")}
                          onPointerMove={moveResize}
                          onPointerUp={endResize}
                          onPointerCancel={endResize}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
