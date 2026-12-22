"use client";

import {
  STATUS_LABELS,
  endTime,
  formatDayShort,
  formatTime,
  isAnytimeJob,
  statusTone,
  type Job,
  type JobStatus,
} from "@/lib/schedule";

type Props = {
  jobs: Job[];
  selectedId: string | null;
  customerFor: (job: Job) => string;
  siteFor: (job: Job) => string;
  crewFor: (job: Job) => string;
  canEdit: boolean;
  onOpenJob: (jobId: string) => void;
  onStatusChange: (jobId: string, status: JobStatus) => void;
};

const STATUS_OPTIONS = Object.entries(STATUS_LABELS) as [JobStatus, string][];

function whenLabel(job: Job): string {
  if (isAnytimeJob(job)) {
    return `${formatDayShort(job.date)} · Anytime · ${job.durationMinutes} min`;
  }
  return `${formatDayShort(job.date)} · ${formatTime(job.startTime)}–${formatTime(endTime(job.startTime, job.durationMinutes))} · ${job.durationMinutes} min`;
}

export function JobsBoardList({
  jobs,
  selectedId,
  customerFor,
  siteFor,
  crewFor,
  canEdit,
  onOpenJob,
  onStatusChange,
}: Props) {
  return (
    <section className="jobs-board-list panel settings-panel" aria-label="Jobs list">
      <div className="jobs-board-list-head">
        <h2 className="panel-title">Jobs list</h2>
        <span>
          {jobs.length} job{jobs.length === 1 ? "" : "s"} · drag onto the scheduler
        </span>
      </div>
      {jobs.length === 0 ? (
        <p className="empty-column">No jobs in this view.</p>
      ) : (
        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Job</th>
                <th>Customer</th>
                <th>Site</th>
                <th>Crew / tech</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr
                  key={job.id}
                  draggable={canEdit}
                  className={`jobs-index-row ${statusTone(job.status)}${selectedId === job.id ? " is-selected" : ""}`}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/proflow-job-id", job.id);
                    event.dataTransfer.setData("text/plain", job.id);
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("select")) return;
                    onOpenJob(job.id);
                  }}
                >
                  <td>{whenLabel(job)}</td>
                  <td>
                    <button
                      type="button"
                      className="ledger-row-link"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenJob(job.id);
                      }}
                    >
                      {job.kind === "assessment" ? "Assessment" : job.title}
                    </button>
                  </td>
                  <td>{customerFor(job)}</td>
                  <td>{siteFor(job)}</td>
                  <td>{crewFor(job)}</td>
                  <td>
                    <select
                      className="field-control jobs-status-select"
                      aria-label={`Status for ${job.title}`}
                      value={job.status}
                      disabled={!canEdit}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        event.stopPropagation();
                        onStatusChange(job.id, event.target.value as JobStatus);
                      }}
                    >
                      {STATUS_OPTIONS.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
