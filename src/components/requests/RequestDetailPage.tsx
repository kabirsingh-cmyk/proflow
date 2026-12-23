"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteAddress,
  siteTitle,
  statusOf,
  subscribeCustomers,
} from "@/lib/customers";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  archiveRequest,
  canActOnRequest,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  markRequestAssessmentComplete,
  requestDisplayStatus,
  requestStatusLabel,
  subscribeRequests,
} from "@/lib/requests";
import { formatDayShort, formatTime, todayIsoDate } from "@/lib/schedule";
import { getQuotesSnapshot, getServerQuotesSnapshot, subscribeQuotes } from "@/lib/quotes";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";

export function RequestDetailPage({ requestId }: { requestId: string }) {
  const router = useRouter();
  const requestsState = useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const quotesState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const scheduleState = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  useEffect(() => {
    if (!confirmArchive && !completeOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setConfirmArchive(false);
      setCompleteOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmArchive, completeOpen]);
  const request = requestsState.requests.find((item) => item.id === requestId);
  const today = todayIsoDate();

  if (!request) {
    return (
      <div className="profile-page settings-page">
        <p>
          Request not found. <Link href="/requests">Back to requests</Link>
        </p>
      </div>
    );
  }

  const customer = customersState.customers.find((item) => item.id === request.customerId);
  const site = customer?.sites.find((item) => item.id === request.siteId);
  const assessment = request.assessmentId
    ? assessmentsState.assessments.find((item) => item.id === request.assessmentId)
    : undefined;
  const status = requestDisplayStatus(request, assessment, today);
  const quote = request.quoteId
    ? quotesState.quotes.find((item) => item.id === request.quoteId)
    : undefined;
  const job = request.jobId
    ? scheduleState.jobs.find((item) => item.id === request.jobId)
    : undefined;
  const actionable = canActOnRequest(request);

  return (
    <div className="profile-page settings-page">
      <p>
        <Link href="/requests" className="text-link">
          Requests
        </Link>
      </p>
      <section className="hero-band">
        <div>
          <h1 className="page-title">{request.title}</h1>
          <p className="page-summary">
            {customer ? (
              <Link href={`/customers/${customer.id}`} className="text-link">
                {displayName(customer)}
              </Link>
            ) : (
              "Unknown customer"
            )}
            {customer && statusOf(customer) === "lead" ? (
              <span className="request-lead">Lead</span>
            ) : null}
            {site ? ` · ${siteTitle(site)}` : ""}
            {" · "}
            <span className={`status-pill request-status-${status}`}>
              {requestStatusLabel(status)}
            </span>
          </p>
        </div>
        <div className="hero-actions">
          {actionable ? (
            <>
              <Link href={`/requests/${request.id}/schedule`} className="btn btn-ghost">
                Schedule assessment
              </Link>
              <Link
                href={`/quotes/new?requestId=${encodeURIComponent(request.id)}`}
                className="btn btn-ghost"
              >
                Convert to quote
              </Link>
              <Link
                href={`/schedule/new?requestId=${encodeURIComponent(request.id)}`}
                className="btn btn-ghost"
              >
                Convert to job
              </Link>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmArchive(true)}
              >
                Archive
              </button>
            </>
          ) : null}
          {actionable &&
          assessment &&
          assessment.status !== "completed" &&
          assessment.visitDate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setCompleteOpen(true)}
            >
              Mark assessment complete
            </button>
          ) : null}
        </div>
      </section>

      <div className="request-detail-grid">
        <div>
          <section className="panel">
            <h2>Overview</h2>
            <dl className="request-kv">
              <dt>Requested</dt>
              <dd>{formatDayShort(request.requestedOn)}</dd>
              <dt>Referral source</dt>
              <dd>{request.referralSource || "—"}</dd>
              <dt>Service details</dt>
              <dd>{request.details || "—"}</dd>
              <dt>Availability</dt>
              <dd>{request.availability}</dd>
              {request.quoteId ? (
                <>
                  <dt>Converted to</dt>
                  <dd>
                    <Link href={`/quotes/${request.quoteId}`} className="text-link">
                      Quote {quote?.number ? `#${quote.number}` : request.quoteId}
                    </Link>
                  </dd>
                </>
              ) : null}
              {request.jobId ? (
                <>
                  <dt>Converted to</dt>
                  <dd>
                    <Link href={`/schedule/${request.jobId}`} className="text-link">
                      Job {job?.title || request.jobId}
                    </Link>
                  </dd>
                </>
              ) : null}
            </dl>
          </section>
          <section className="panel">
            <h2>On-site assessment</h2>
            {assessment ? (
              <dl className="request-kv">
                <dt>Schedule</dt>
                <dd>
                  {assessment.visitDate
                    ? `${formatDayShort(assessment.visitDate)}${
                        assessment.visitStartTime
                          ? ` · ${formatTime(assessment.visitStartTime)}`
                          : ""
                      }`
                    : "Unscheduled"}
                </dd>
                <dt>Instructions</dt>
                <dd>{assessment.notes || "—"}</dd>
                <dt>Complete</dt>
                <dd>{assessment.status === "completed" ? "Yes" : "No"}</dd>
                <dt>Assessment</dt>
                <dd>
                  <Link href={`/assessments/${assessment.id}`} className="text-link">
                    Open assessment
                  </Link>
                </dd>
              </dl>
            ) : actionable ? (
              <button
                type="button"
                className="request-assess-cta"
                onClick={() => router.push(`/requests/${request.id}/schedule`)}
              >
                Visit the property to assess the job before you do the work.
              </button>
            ) : (
              <p className="body-copy">No assessment on this request.</p>
            )}
          </section>
        </div>
        <aside>
          <section className="panel">
            <h2>Client</h2>
            {customer ? (
              <>
                <p>
                  <Link href={`/customers/${customer.id}`} className="text-link">
                    {customer.companyName || displayName(customer)}
                  </Link>
                </p>
                <p>
                  {customer.firstName} {customer.lastName}
                </p>
                <p className="body-copy">{customer.phone}</p>
                <p className="body-copy">{customer.email}</p>
              </>
            ) : (
              <p>Unknown customer</p>
            )}
            <h2>Property</h2>
            <p>{site ? siteTitle(site) : "—"}</p>
            <p className="body-copy">{site ? siteAddress(site) : ""}</p>
          </section>
          <section className="panel">
            <h2>History</h2>
            {request.history
              .slice()
              .reverse()
              .map((entry, index) => (
                <p key={`${entry.at}-${index}`}>
                  {entry.text}
                  <span className="body-copy"> · {entry.at.slice(0, 10)}</span>
                </p>
              ))}
          </section>
        </aside>
      </div>

      {confirmArchive ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setConfirmArchive(false)}
        >
          <div
            className="modal-panel request-dialog"
            role="dialog"
            aria-labelledby="archive-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="archive-title">Archive request</h2>
            <p>
              Archive is the end state when the work will not go ahead. A scheduled
              assessment is marked complete.
            </p>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmArchive(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  archiveRequest(request);
                  setConfirmArchive(false);
                }}
              >
                Archive
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {completeOpen && assessment ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setCompleteOpen(false)}
        >
          <div
            className="modal-panel request-dialog"
            role="dialog"
            aria-labelledby="complete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="complete-title">Assessment complete</h2>
            <p>Convert the request to a quote or job, leave it as assessment complete, or archive it.</p>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  markRequestAssessmentComplete(request);
                  setCompleteOpen(false);
                }}
              >
                Leave as assessment complete
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  markRequestAssessmentComplete(request);
                  router.push(`/quotes/new?requestId=${encodeURIComponent(request.id)}`);
                }}
              >
                Convert to quote
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  markRequestAssessmentComplete(request);
                  router.push(`/schedule/new?requestId=${encodeURIComponent(request.id)}`);
                }}
              >
                Convert to job
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  markRequestAssessmentComplete(request);
                  setCompleteOpen(false);
                  setConfirmArchive(true);
                }}
              >
                Archive
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
