"use client";

import Link from "next/link";
import {
  STATUS_LABELS,
  WORK_ORDER_PHASE_LABELS,
  formatDuration,
  formatOnSiteClock,
  formatTime,
  isGhostStatus,
  priorityTone,
  statusTone,
  type Job,
} from "@/lib/schedule";
import {
  BILLING_TYPE_SHORT_LABELS,
  type JobBillingType,
} from "@/lib/price-book";
import type { Customer } from "@/lib/customers";
import { displayName, siteLabel } from "@/lib/customers";
import type { Crew, TeamMember } from "@/lib/team";
import { LiveEtaBadge } from "@/components/schedule/EnRouteEtaTracker";

type Props = {
  job: Job;
  customer?: Customer;
  crew?: Crew;
  assignee?: TeamMember;
  techColor?: string;
  doubleBooked?: boolean;
  compact?: boolean;
  /** 1-based stop index on the day ops list. */
  stopIndex?: number;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Job-loop status moves — Scheduled → En route → Working → Pause/Resume → Complete. */
  onEnRoute?: () => void;
  onStart?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onComplete?: () => void;
  /** Dispatch board: open assign / rebalance for this stop. */
  onAssign?: () => void;
  assignLabel?: string;
  /** Remove from this tech/crew route without deleting the job (stops are deleted). */
  onRemoveFromRoute?: () => void;
};

export function JobCard({
  job,
  customer,
  crew,
  assignee,
  techColor,
  doubleBooked = false,
  compact = false,
  stopIndex,
  onMoveUp,
  onMoveDown,
  onEnRoute,
  onStart,
  onPause,
  onResume,
  onComplete,
  onAssign,
  assignLabel = "Assign",
  onRemoveFromRoute,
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
  const serviceable = !ghost && job.kind !== "stop" && job.status !== "done";
  const canEnRoute =
    Boolean(onEnRoute) && serviceable && job.status === "scheduled";
  const canStart =
    Boolean(onStart) &&
    serviceable &&
    (job.status === "scheduled" || job.status === "en_route");
  const canPause =
    Boolean(onPause) && serviceable && job.status === "in_progress";
  const canResume =
    Boolean(onResume) && serviceable && job.status === "paused";
  const canComplete =
    Boolean(onComplete) &&
    serviceable &&
    (job.status === "scheduled" ||
      job.status === "en_route" ||
      job.status === "in_progress" ||
      job.status === "paused");
  const canAssign = Boolean(onAssign) && !ghost && job.status !== "done";
  const canRemoveFromRoute =
    Boolean(onRemoveFromRoute) && !ghost && job.status !== "done";
  const hasStatusActions =
    canAssign ||
    canEnRoute ||
    canStart ||
    canPause ||
    canResume ||
    canComplete ||
    canRemoveFromRoute;
  const isLive =
    job.status === "in_progress" || job.status === "paused";

  return (
    <article
      className={`job-card ${statusTone(job.status)} ${priorityTone(job.priority)}${compact ? " is-compact" : ""}${job.kind === "stop" ? " is-stop" : ""}${isAssessment ? " is-assessment" : ""}${ghost ? " is-ghost" : ""}${isLive ? " is-live-stop" : ""}${!job.assigneeId && !ghost && job.status !== "done" ? " is-unassigned" : ""}${doubleBooked ? " is-double" : ""}${job.status === "done" ? " is-done" : ""}`}
      style={techColor ? { ["--tech" as string]: techColor } : undefined}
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
          {job.kind === "job" ? (
            <span
              className={`job-billing-chip billing-${
                (job.billingType || "time_and_materials") as JobBillingType
              }`}
            >
              {
                BILLING_TYPE_SHORT_LABELS[
                  (job.billingType ||
                    "time_and_materials") as JobBillingType
                ]
              }
            </span>
          ) : null}
          {job.seriesId ? (
            <span className="job-billing-chip billing-series" title="Recurring series">
              {job.recurrence === "weekly"
                ? "Weekly"
                : job.recurrence === "biweekly"
                  ? "Biweekly"
                  : job.recurrence === "monthly"
                    ? "Monthly"
                    : "Series"}
            </span>
          ) : null}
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
          {doubleBooked ||
          (!job.assigneeId && !ghost && job.status !== "done") ||
          job.status === "in_progress" ||
          job.status === "en_route" ? (
            <span
              className={`job-status ${
                doubleBooked
                  ? "tone-cancelled"
                  : !job.assigneeId
                    ? "tone-unassigned"
                    : statusTone(job.status)
              }`}
            >
              {doubleBooked
                ? "Double-booked"
                : !job.assigneeId
                  ? "Unassigned"
                  : STATUS_LABELS[job.status]}
            </span>
          ) : null}
          {job.kind === "job" &&
          job.workOrderPhase &&
          job.workOrderPhase !== "open" &&
          job.workOrderPhase !== "completed" &&
          job.workOrderPhase !== "cancelled" ? (
            <span
              className={`status-badge status-wo-${job.workOrderPhase} job-wo-phase-chip`}
              title={`Work order · Visit ${job.currentVisitIndex || 1}`}
            >
              {WORK_ORDER_PHASE_LABELS[job.workOrderPhase]}
              {job.currentVisitIndex ? ` · V${job.currentVisitIndex}` : ""}
            </span>
          ) : null}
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
        {job.status === "en_route" ? (
          <p className="job-card-eta">
            <LiveEtaBadge job={job} />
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

      {(hasStatusActions || onMoveUp || onMoveDown) && !ghost ? (
        <div className="job-card-actions">
          <div className="job-card-status-actions">
            {canAssign ? (
              <button
                type="button"
                className="btn btn-primary btn-tiny job-card-assign"
                onClick={onAssign}
              >
                {assignLabel}
              </button>
            ) : null}
            {canEnRoute ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={onEnRoute}
              >
                En route
              </button>
            ) : null}
            {canStart ? (
              <button
                type="button"
                className={`btn btn-tiny${canAssign ? " btn-ghost" : " btn-primary"}`}
                onClick={onStart}
              >
                {job.status === "en_route" ? "Arrive" : "Start"}
              </button>
            ) : null}
            {canPause ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={onPause}
              >
                Pause
              </button>
            ) : null}
            {canResume ? (
              <button
                type="button"
                className={`btn btn-tiny${canAssign ? " btn-ghost" : " btn-primary"}`}
                onClick={onResume}
              >
                Resume
              </button>
            ) : null}
            {canComplete ? (
              <button
                type="button"
                className={`btn btn-tiny${canAssign || canStart || canResume ? " btn-ghost" : " btn-primary"}`}
                onClick={onComplete}
              >
                Complete
              </button>
            ) : null}
            <Link href={`/schedule/${job.id}`} className="btn btn-ghost btn-tiny">
              Open
            </Link>
            {canRemoveFromRoute ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={onRemoveFromRoute}
                title={
                  job.kind === "stop"
                    ? "Delete stop"
                    : "Remove from route (keeps job)"
                }
              >
                Remove
              </button>
            ) : null}
          </div>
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
