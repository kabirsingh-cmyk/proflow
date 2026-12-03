"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  PRIORITY_LABELS,
  RECURRENCE_LABELS,
  STATUS_LABELS,
  deleteJob,
  endTime,
  formatDayHeading,
  formatDuration,
  formatTime,
  mapsUrlForSite,
  priorityTone,
  setJobStatus,
  statusTone,
  type Job,
  type JobStatus,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

const STATUS_FLOW: JobStatus[] = [
  "scheduled",
  "en_route",
  "in_progress",
  "done",
];

const EXTRA_STATUSES: JobStatus[] = ["cancelled", "rescheduled"];

type Props = {
  jobId: string;
};

export function JobDetail({ jobId }: Props) {
  const router = useRouter();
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
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [toast, setToast] = useState<string | null>(null);

  const job = useMemo(
    () => schedule.jobs.find((item) => item.id === jobId),
    [schedule.jobs, jobId],
  );

  const customer = useMemo(
    () =>
      job?.customerId
        ? customers.customers.find((item) => item.id === job.customerId)
        : undefined,
    [customers.customers, job],
  );
  const site = customer?.sites.find((item) => item.id === job?.siteId);
  const crew = job?.crewId
    ? team.crews.find((item) => item.id === job.crewId)
    : undefined;
  const assignee = job?.assigneeId
    ? team.members.find((item) => item.id === job.assigneeId)
    : undefined;
  const mapsUrl = mapsUrlForSite(site);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function advanceStatus() {
    if (!job) return;
    const index = STATUS_FLOW.indexOf(job.status);
    if (index < 0 || index >= STATUS_FLOW.length - 1) {
      flash("Already at end of flow (or cancelled).");
      return;
    }
    const next = STATUS_FLOW[index + 1];
    setJobStatus(job.id, next);
    flash(`Marked ${STATUS_LABELS[next]}.`);
  }

  function markStatus(status: JobStatus) {
    if (!job) return;
    setJobStatus(job.id, status);
    flash(`Status → ${STATUS_LABELS[status]}.`);
  }

  function onDelete() {
    if (!job) return;
    if (!window.confirm("Delete this job permanently?")) return;
    deleteJob(job.id);
    router.push("/schedule");
  }

  if (!job) {
    return (
      <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
        <section className="hero-band">
          <div>
            <p className="section-kicker">Missing</p>
            <h1 className="page-title">Job not found</h1>
            <p className="page-lede">
              That appointment is not in local storage — it may have been
              deleted.
            </p>
          </div>
          <Link href="/schedule" className="btn btn-primary">
            Back to schedule
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            {job.kind === "assessment"
              ? "Assessment"
              : job.kind === "stop"
                ? "Stop"
                : "Appointment"}
          </p>
          <h1 className="page-title">
            {job.kind === "assessment" ? "Assessment" : job.title}
          </h1>
          <p className="page-lede">
            {formatDayHeading(job.date)} · {formatTime(job.startTime)}–
            {formatTime(endTime(job.startTime, job.durationMinutes))} ·{" "}
            {formatDuration(job.durationMinutes)}
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/schedule" className="btn btn-ghost">
            Board
          </Link>
          <Link href={`/schedule/${job.id}/edit`} className="btn btn-ghost">
            Edit
          </Link>
          <button type="button" className="btn btn-primary" onClick={advanceStatus}>
            Advance status
          </button>
        </div>
      </section>

      <div className="status-row">
        <span className={`job-status ${statusTone(job.status)}`}>
          {STATUS_LABELS[job.status]}
        </span>
        <span className={`job-prio ${priorityTone(job.priority)}`}>
          {PRIORITY_LABELS[job.priority]}
        </span>
        <span className="topbar-chip">{RECURRENCE_LABELS[job.recurrence]}</span>
        {toast ? <span className="saved-pill">{toast}</span> : null}
      </div>

      <div className="job-detail-grid">
        <section className="panel settings-panel">
          <header className="panel-head panel-head-spread">
            <div>
              <p className="section-kicker">Assignment</p>
              <h2 className="panel-title">Crew &amp; tech</h2>
            </div>
          </header>
          <dl className="detail-dl">
            <div>
              <dt>Crew</dt>
              <dd>
                {crew ? (
                  <Link href="/team#crews" className="inline-link">
                    <span
                      className="crew-swatch"
                      style={{ background: crew.color }}
                      aria-hidden
                    />
                    {crew.name}
                  </Link>
                ) : (
                  <span className="is-muted">Unassigned</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Tech</dt>
              <dd>
                {assignee ? (
                  <Link
                    href={`/team/members/${assignee.id}`}
                    className="inline-link"
                  >
                    {assignee.fullName}
                    {assignee.title ? ` · ${assignee.title}` : ""}
                  </Link>
                ) : (
                  <span className="is-muted">Unassigned</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Drive</dt>
              <dd>
                {job.driveMinutes != null
                  ? `${job.driveMinutes} min estimate`
                  : "—"}
              </dd>
            </div>
          </dl>

          <div className="status-actions">
            <p className="field-label">Status stubs</p>
            <div className="panel-actions">
              {STATUS_FLOW.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={`btn btn-ghost btn-tiny${job.status === status ? " is-selected" : ""}`}
                  onClick={() => markStatus(status)}
                >
                  {STATUS_LABELS[status]}
                </button>
              ))}
              {EXTRA_STATUSES.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={`btn btn-danger-ghost btn-tiny${job.status === status ? " is-selected" : ""}`}
                  onClick={() => markStatus(status)}
                >
                  {STATUS_LABELS[status]}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="panel settings-panel">
          <header className="panel-head panel-head-spread">
            <div>
              <p className="section-kicker">Customer &amp; site</p>
              <h2 className="panel-title">Where</h2>
            </div>
          </header>
          <dl className="detail-dl">
            <div>
              <dt>Customer</dt>
              <dd>
                {customer ? (
                  <Link
                    href={`/customers/${customer.id}`}
                    className="inline-link"
                  >
                    {displayName(customer)}
                  </Link>
                ) : (
                  <span className="is-muted">No customer</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Site</dt>
              <dd>{site ? siteLabel(site) : "—"}</dd>
            </div>
            <div>
              <dt>Access</dt>
              <dd>{job.accessNotes || site?.accessNotes || "—"}</dd>
            </div>
            <div>
              <dt>Maps</dt>
              <dd>
                {mapsUrl ? (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-link"
                  >
                    Open in Google Maps
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
        </section>

        <section className="panel settings-panel job-detail-wide">
          <header className="panel-head">
            <div>
              <p className="section-kicker">Work</p>
              <h2 className="panel-title">Notes &amp; service</h2>
            </div>
          </header>
          <dl className="detail-dl">
            <div>
              <dt>Service</dt>
              <dd>{job.service || "—"}</dd>
            </div>
            <div>
              <dt>Customer notes</dt>
              <dd className="pre-wrap">{job.notes || "—"}</dd>
            </div>
            <div>
              <dt>Internal</dt>
              <dd className="pre-wrap">{job.internalNotes || "—"}</dd>
            </div>
            {job.completedAt ? (
              <div>
                <dt>Completed</dt>
                <dd>{new Date(job.completedAt).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })} PT</dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>

      <div className="panel settings-panel danger-zone">
        <header className="panel-head panel-head-spread">
          <div>
            <p className="section-kicker">Danger zone</p>
            <h2 className="panel-title">Remove job</h2>
          </div>
          <button type="button" className="btn btn-danger" onClick={onDelete}>
            Delete
          </button>
        </header>
        <p className="field-hint">
          Deletes from localStorage only. Completing a visit does not create an
          invoice yet (Invoices ships separately).
        </p>
      </div>
    </div>
  );
}

/** Keep type import available for pages that pass a seed Job. */
export type { Job };
