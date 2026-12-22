"use client";

import Link from "next/link";
import {
  STATUS_LABELS,
  endTime,
  formatDayHeading,
  formatTime,
  isAnytimeJob,
  statusTone,
  type Job,
  type JobStatus,
} from "@/lib/schedule";

type Props = {
  job: Job;
  customerName: string;
  siteText: string;
  assignedLabel: string;
  canEdit: boolean;
  onClose: () => void;
  onStatusChange: (jobId: string, status: JobStatus) => void;
};

const STATUS_OPTIONS = Object.entries(STATUS_LABELS) as [JobStatus, string][];

export function JobRightNav({
  job,
  customerName,
  siteText,
  assignedLabel,
  canEdit,
  onClose,
  onStatusChange,
}: Props) {
  const when = isAnytimeJob(job)
    ? `${formatDayHeading(job.date)} · Anytime · ${job.durationMinutes} min`
    : `${formatDayHeading(job.date)} · ${formatTime(job.startTime)}–${formatTime(endTime(job.startTime, job.durationMinutes))} · ${job.durationMinutes} min`;

  return (
    <aside className="job-right-nav" aria-label="Job detail">
      <div className="job-right-nav-head">
        <div>
          <span className={`job-status ${statusTone(job.status)}`}>
            {STATUS_LABELS[job.status]}
          </span>
          <h2>{job.kind === "assessment" ? "Assessment" : job.title}</h2>
          <p className="page-summary">
            {customerName}
            <br />
            {siteText}
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="job-right-nav-grid">
        <div>
          <span>When</span>
          <strong>{when}</strong>
        </div>
        <div>
          <span>Assigned</span>
          <strong>{assignedLabel}</strong>
        </div>
        <div>
          <span>Status</span>
          <select
            className="field-control jobs-status-select"
            value={job.status}
            disabled={!canEdit}
            onChange={(event) =>
              onStatusChange(job.id, event.target.value as JobStatus)
            }
          >
            {STATUS_OPTIONS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span>Notes</span>
          <strong>{job.notes || "—"}</strong>
        </div>
      </div>
      <Link href={`/schedule/${job.id}`} className="text-link">
        Open visit
      </Link>
    </aside>
  );
}
