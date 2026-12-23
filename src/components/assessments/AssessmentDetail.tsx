"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ASSESSMENT_STATUS_LABELS,
  assessmentListMeta,
  deleteAssessment,
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  photoLinkUrl,
  smsPhotoDraft,
  subscribeAssessments,
  upsertAssessment,
} from "@/lib/assessments";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  personName,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  formatDayHeading,
  formatDuration,
  formatTime,
} from "@/lib/schedule";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type Props = {
  assessmentId: string;
};

export function AssessmentDetail({ assessmentId }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [toast, setToast] = useState<string | null>(
    searchParams.get("booked") === "1" ? "Visit scheduled." : null,
  );
  const [confirmOpen, setConfirmOpen] = useState(
    searchParams.get("booked") === "1",
  );
  const [customerPhotoUrls, setCustomerPhotoUrls] = useState<
    Record<string, string>
  >({});

  const assessment = useMemo(
    () =>
      assessmentsState.assessments.find((item) => item.id === assessmentId),
    [assessmentsState.assessments, assessmentId],
  );

  const customer = useMemo(
    () =>
      assessment
        ? customersState.customers.find((c) => c.id === assessment.customerId)
        : undefined,
    [assessment, customersState.customers],
  );

  const site = useMemo(
    () => customer?.sites.find((s) => s.id === assessment?.siteId),
    [customer, assessment?.siteId],
  );

  const customerPhotos = assessment?.customerPhotos;
  const shouldClearCustomerPhotos =
    !isSupabaseConfigured() || (customerPhotos ?? []).length === 0;
  if (shouldClearCustomerPhotos && Object.keys(customerPhotoUrls).length > 0) {
    setCustomerPhotoUrls({});
  }

  useEffect(() => {
    const photos = customerPhotos ?? [];
    if (!isSupabaseConfigured() || photos.length === 0) {
      return;
    }
    let cancelled = false;
    const sb = createClient();
    void Promise.all(
      photos.map(async (photo) => {
        if (photo.url) return [photo.id, photo.url] as const;
        const { data } = await sb.storage
          .from("visit-photos")
          .createSignedUrl(photo.path, 60 * 60);
        return [photo.id, data?.signedUrl ?? ""] as const;
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [id, url] of entries) {
        if (url) next[id] = url;
      }
      setCustomerPhotoUrls(next);
    });
    return () => {
      cancelled = true;
    };
  }, [customerPhotos]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading assessment…" />
        </section>
      </div>
    );
  }

  if (!assessment) {
    return (
      <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
        <section className="panel settings-panel empty-state">
          <h2>Assessment not found</h2>
          <p className="body-copy">
            It may have been removed from this workspace.
          </p>
          <Link href="/sales?type=assessments&layout=list" className="btn btn-primary">
            Back to assessments
          </Link>
        </section>
      </div>
    );
  }

  const link = photoLinkUrl(assessment);

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/sales?type=assessments&layout=list" className="text-link">
              Quotes
            </Link>
          </p>
          <h1 className="page-title">
            {customer ? displayName(customer) : "Assessment"}{" "}
            <span className={`status-badge status-${assessment.status}`}>
              {ASSESSMENT_STATUS_LABELS[assessment.status]}
            </span>
          </h1>
          <p className="page-summary">{assessmentListMeta(assessment)}</p>
        </div>
        <div className="hero-actions">
          {assessment.status === "waiting_on_customer" ? (
            <Link
              href={`/assessments/${assessment.id}/ask-for-photos`}
              className="btn btn-ghost"
            >
              Photo link
            </Link>
          ) : null}
          {assessment.visitJobId ? (
            <Link
              href={`/schedule/${assessment.visitJobId}`}
              className="btn btn-primary"
            >
              Open calendar stop
            </Link>
          ) : null}
        </div>
      </section>

      <section className="panel settings-panel summary-grid">
        <div>
          <p className="field-label">Customer</p>
          <p className="summary-value">
            {customer ? (
              <Link href={`/customers/${customer.id}`} className="text-link">
                {displayName(customer)}
              </Link>
            ) : (
              "—"
            )}
          </p>
        </div>
        <div>
          <p className="field-label">Property / site</p>
          <p className="summary-value">
            {site ? siteLabel(site) : "—"}
            {customer ? (
              <>
                {" "}
                <Link
                  href={`/customers/${customer.id}`}
                  className="text-link"
                >
                  Sites
                </Link>
              </>
            ) : null}
          </p>
        </div>
        <div>
          <p className="field-label">Method</p>
          <p className="summary-value">
            {assessment.method === "photos"
              ? "Ask for photos"
              : assessment.method === "onsite"
                ? "On-site visit"
                : "Not chosen"}
          </p>
        </div>
        <div>
          <p className="field-label">Status</p>
          <p className="summary-value">
            {ASSESSMENT_STATUS_LABELS[assessment.status]}
          </p>
        </div>
      </section>

      {assessment.method === "photos" ? (
        <section className="panel settings-panel">
          <div className="panel-head">
            <div>
              <h2>Photo ask</h2>
              <p>Customer link stays open until this assessment is resolved.</p>
            </div>
          </div>
          <p className="body-copy">
            {assessment.photoQuestion || "No question set yet."}
          </p>
          {link ? (
            <p className="mono-link">{link}</p>
          ) : (
            <p className="field-hint">No link minted yet.</p>
          )}
          {assessment.customerReply ? (
            <p className="body-copy" style={{ whiteSpace: "pre-wrap" }}>
              From the customer: {assessment.customerReply}
            </p>
          ) : null}
          {assessment.customerPhotos.length > 0 ? (
            <ul className="customer-upload-thumbs">
              {assessment.customerPhotos.map((photo) => {
                const url = customerPhotoUrls[photo.id] || photo.url;
                return (
                  <li key={photo.id}>
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer">
                        {/* Signed customer photo. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={photo.label} />
                      </a>
                    ) : (
                      <span>{photo.label}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : assessment.method === "photos" ? (
            <p className="field-hint">No customer photos yet.</p>
          ) : null}
          <div className="panel-actions form-actions">
            <Link
              href={`/assessments/${assessment.id}/ask-for-photos`}
              className="btn btn-primary"
            >
              {link ? "Manage link" : "Get the link"}
            </Link>
            {link ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      smsPhotoDraft(assessment),
                    );
                    flash("SMS draft copied");
                  } catch {
                    flash("Could not copy");
                  }
                }}
              >
                Copy SMS
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {assessment.method === "onsite" ? (
        <section className="panel settings-panel">
          <div className="panel-head">
            <div>
              <h2>On-site visit</h2>
              <p>Calendar stop labeled Assessment — not a priced job.</p>
            </div>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>When</dt>
              <dd>
                {assessment.visitDate
                  ? formatDayHeading(assessment.visitDate)
                  : "—"}
                {assessment.visitStartTime
                  ? ` · ${formatTime(assessment.visitStartTime)}`
                  : ""}
                {assessment.visitDurationMinutes
                  ? ` · ${formatDuration(assessment.visitDurationMinutes)}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt>Stop</dt>
              <dd>
                {assessment.visitJobId ? (
                  <Link
                    href={`/schedule/${assessment.visitJobId}`}
                    className="text-link"
                  >
                    Open on Schedule
                  </Link>
                ) : (
                  "Not linked"
                )}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Resolve</h2>
            <p>Mark complete when you have enough to quote or schedule.</p>
          </div>
        </div>
        <div className="panel-actions form-actions">
          {assessment.status !== "completed" ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                upsertAssessment({
                  ...assessment,
                  status: "completed",
                });
                flash("Assessment completed");
              }}
            >
              Mark completed
            </button>
          ) : null}
          <Link href="/schedule/new" className="btn btn-ghost">
            Schedule a job
          </Link>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              deleteAssessment(assessment.id);
              router.push("/sales?type=assessments&layout=list");
            }}
          >
            Delete
          </button>
        </div>
      </section>

      {confirmOpen && customer ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="modal-sheet"
            role="dialog"
            aria-labelledby="confirm-visit-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="modal-head">
              <h2 id="confirm-visit-title" className="panel-title">
                Confirm with {personName(customer) || displayName(customer)}?
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setConfirmOpen(false)}
              >
                Close
              </button>
            </header>
            <p className="body-copy">
              Optional SMS stub — copy the confirmation or skip for now.
            </p>
            <pre className="sms-preview">
              {`Hi ${(personName(customer).split(" ")[0] || "there")} — you're booked for an assessment${
                assessment.visitDate
                  ? ` on ${formatDayHeading(assessment.visitDate)}`
                  : ""
              }${
                assessment.visitStartTime
                  ? ` at ${formatTime(assessment.visitStartTime)}`
                  : ""
              }.`}
            </pre>
            <div className="panel-actions form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const text = `Hi ${(personName(customer).split(" ")[0] || "there")} — you're booked for an assessment${
                    assessment.visitDate
                      ? ` on ${formatDayHeading(assessment.visitDate)}`
                      : ""
                  }${
                    assessment.visitStartTime
                      ? ` at ${formatTime(assessment.visitStartTime)}`
                      : ""
                  }.`;
                  try {
                    await navigator.clipboard.writeText(text);
                    flash("Confirmation copied");
                  } catch {
                    flash("Could not copy");
                  }
                  setConfirmOpen(false);
                }}
              >
                Copy
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
