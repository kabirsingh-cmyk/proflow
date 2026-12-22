"use client";

import { useState, type DragEvent } from "react";
import {
  STATUS_LABELS,
  formatTime,
  isAnytimeJob,
  todayIsoDate,
  type Job,
} from "@/lib/schedule";
import { canRescheduleVisit } from "@/lib/week-grid-dnd";
import { techColorValue } from "@/lib/schedule-blocks";
import {
  schedulerRowIdForJob,
  type SchedulerRow,
} from "@/lib/jobs-calendar";
import type { Crew } from "@/lib/team";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function weekdayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return WEEKDAY[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "";
}

type Props = {
  week: string[];
  jobs: Job[];
  rows: SchedulerRow[];
  soloIds: ReadonlySet<string>;
  crews: readonly Pick<Crew, "id" | "memberIds">[];
  memberIds: readonly string[];
  canEdit: boolean;
  onOpenJob: (jobId: string) => void;
  onDropJob: (jobId: string, target: { rowId: string; date: string }) => void;
};

function jobIdFromDrop(event: DragEvent): string {
  return (
    event.dataTransfer.getData("text/proflow-job-id") ||
    event.dataTransfer.getData("text/plain")
  );
}

export function ResourceWeekCalendar({
  week,
  jobs,
  rows,
  soloIds,
  crews,
  memberIds,
  canEdit,
  onOpenJob,
  onDropJob,
}: Props) {
  const today = todayIsoDate();
  const [dropKey, setDropKey] = useState<string | null>(null);

  return (
    <div className="resource-board">
      <div
        className="resource-week-grid"
        style={{
          gridTemplateColumns: `168px repeat(${week.length}, minmax(110px, 1fr))`,
        }}
      >
        <div className="resource-corner">Crew / tech</div>
        {week.map((date) => (
          <div
            key={date}
            className={`resource-col-head${date === today ? " is-today" : ""}`}
          >
            {weekdayLabel(date)} {Number(date.slice(8))}
          </div>
        ))}
        {rows.map((row) => (
          <div key={row.id} className="resource-week-row">
            <div className="resource-row-label">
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
            {week.map((date) => {
              const key = `${row.id}:${date}`;
              const cellJobs = jobs
                .filter(
                  (job) =>
                    job.date === date &&
                    schedulerRowIdForJob(job, soloIds, crews) === row.id,
                )
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              return (
                <div
                  key={key}
                  className={`resource-week-cell${dropKey === key ? " is-drop" : ""}`}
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
                    if (id) onDropJob(id, { rowId: row.id, date });
                  }}
                >
                  {cellJobs.map((job) => {
                    const draggable = canEdit && canRescheduleVisit(job);
                    return (
                      <button
                        key={job.id}
                        type="button"
                        draggable={draggable}
                        className={`resource-week-chip${schedulerRowIdForJob(job, soloIds, crews) === "unassigned" ? " is-unassigned" : ""}`}
                        style={{
                          ["--tech" as string]: techColorValue(
                            job.assigneeId,
                            memberIds,
                          ),
                        }}
                        onClick={() => onOpenJob(job.id)}
                        onDragStart={(event) => {
                          event.dataTransfer.setData(
                            "text/proflow-job-id",
                            job.id,
                          );
                          event.dataTransfer.setData("text/plain", job.id);
                        }}
                      >
                        <span>
                          {job.kind === "assessment" ? "Assessment" : job.title}
                        </span>
                        <small>
                          {isAnytimeJob(job) ? "Anytime" : formatTime(job.startTime)}{" "}
                          · {STATUS_LABELS[job.status]}
                        </small>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
