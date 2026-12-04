"use client";

import Link from "next/link";
import {
  STATUS_LABELS,
  formatDuration,
  formatOnSiteClock,
  formatTime,
  isGhostStatus,
  priorityTone,
  statusTone,
  type Job,
} from "@/lib/schedule";
import type { Customer } from "@/lib/customers";
import { displayName, siteLabel } from "@/lib/customers";
import type { Crew, TeamMember } from "@/lib/team";

type Props = {
  job: Job;
  customer?: Customer;
  crew?: Crew;
  assignee?: TeamMember;
  compact?: boolean;
  /** 1-based stop index on the day ops list. */
  stopIndex?: number;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onComplete?: () => void;
};

export function JobCard({
  job,
  customer,
  crew,
  assignee,
  compact = false,
  stopIndex,
  onMoveUp,
  onMoveDown,
  onComplete,
}: Props) {
  const site = customer?.sites.find((item) => item.id === job.siteId);
  const customerLabel =
    job.kind === "stop"
      ? "Non-service stop"
      : customer
        ? displayName(customer)
        : "No customer";
  const siteText =
    job.kind === "stop"
      ? job.address || "No address"
      : site
        ? siteLabel(site)
        : "No site";
  const ghost = isGhostStatus(job.status);
  const isAssessment = job.kind === "assessment";
  const canComplete =
    Boolean(onComplete) &&
    !ghost &&
    job.status !== "done" &&
    job.kind !== "stop";
  const isLive =
    job.status === "in_progress" || job.status === "paused";

  return (
    <article
      className={`job-card ${statusTone(job.status)} ${priorityTone(job.priority)}${compact ? " is-compact" : ""}${job.kind === "stop" ? " is-stop" : ""}${isAssessment ? " is-assessment" : ""}${ghost ? " is-ghost" : ""}${isLive ? " is-live-stop" : ""}`}
    >
      <div className="job-card-top">
        <div className="job-card-time">
          {typeof stopIndex === "number" ? (
            <span className="job-stop-index" aria-label={`Stop ${stopIndex}`}>
              {stopIndex}
            </span>
          ) : null}
          <div className="job-card-time-text">
            <strong>{formatTime(job.startTime)}</strong>
            <span>{formatDuration(job.durationMinutes)}</span>
          </div>
        </div>
        <div className="job-card-badges">
          {isAssessment ? (
            <span className="job-prio prio-assessment">Assessment</span>
          ) : (
            <span className="job-prio prio-job-kind">Job</span>
          )}
          {job.onDemand ? (
            <span className="job-prio prio-urgent">On demand</span>
          ) : null}
          {(job.priority === "high" || job.priority === "urgent") &&
          !job.onDemand &&
          !isAssessment ? (
            <span className={`job-prio ${priorityTone(job.priority)}`}>
              {job.priority}
            </span>
          ) : null}
          <span className={`job-status ${statusTone(job.status)}`}>
            {STATUS_LABELS[job.status]}
          </span>
        </div>
      </div>

      <Link href={`/schedule/${job.id}`} className="job-card-body">
        <h3 className="job-card-title">
          {isAssessment ? "Assessment" : job.title || "Untitled job"}
        </h3>
        {!isAssessment && job.service ? (
          <p className="job-card-service">{job.service}</p>
        ) : null}
        <p className="job-card-customer">{customerLabel}</p>
        {!compact ? <p className="job-card-site">{siteText}</p> : null}
        {isLive ? (
          <p className="job-card-onsite">
            {job.status === "paused" ? "PAUSED" : "ON SITE"} ·{" "}
            {formatOnSiteClock(job.onSiteAccumulatedMs || 0)}
            {job.status === "in_progress" ? "+" : ""}
          </p>
        ) : null}
      </Link>

      <div className="job-card-meta">
        {crew ? (
          <span
            className="job-crew-chip"
            style={{ ["--crew-color" as string]: crew.color }}
          >
            {crew.name}
          </span>
        ) : assignee ? (
          <span className="job-crew-chip is-solo">Solo</span>
        ) : (
          <span className="job-crew-chip is-unassigned">Unassigned</span>
        )}
        {assignee ? (
          <span className="job-assignee">{assignee.fullName}</span>
        ) : (
          <span className="job-assignee is-muted">No tech</span>
        )}
      </div>

      {(canComplete || onMoveUp || onMoveDown) && !ghost ? (
        <div className="job-card-actions">
          {canComplete ? (
            <button
              type="button"
              className="btn btn-primary btn-tiny"
              onClick={onComplete}
            >
              Complete
            </button>
          ) : null}
          <Link href={`/schedule/${job.id}`} className="btn btn-ghost btn-tiny">
            Open
          </Link>
          {(onMoveUp || onMoveDown) && !ghost ? (
            <div className="job-card-reorder">
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={onMoveUp}
                disabled={!onMoveUp}
                aria-label="Move earlier in route"
              >
                ↑
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={onMoveDown}
                disabled={!onMoveDown}
                aria-label="Move later in route"
              >
                ↓
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
