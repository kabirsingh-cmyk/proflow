"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  photoLinkUrl,
  publishPhotoAsk,
  smsPhotoDraft,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  displayName,
  formatPhone,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const SUGGESTIONS = [
  "Can you send a few pictures of the backyard and the gate?",
  "Please photo the roof edge, gutters, and any visible damage.",
  "Snap the equipment from the front and a close-up of the label plate.",
  "Show the access path, locked gates, and any pets on the property.",
];

type Props = {
  assessmentId: string;
};

export function AskForPhotos({ assessmentId }: Props) {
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

  const [question, setQuestion] = useState(SUGGESTIONS[0]);
  const [phase, setPhase] = useState<"compose" | "link">("compose");
  const [toast, setToast] = useState<string | null>(null);
  const [hydratedLocal, setHydratedLocal] = useState(false);

  useEffect(() => {
    if (!assessment || hydratedLocal) return;
    setQuestion(assessment.photoQuestion || SUGGESTIONS[0]);
    setPhase(assessment.photoLinkToken ? "link" : "compose");
    setHydratedLocal(true);
  }, [assessment, hydratedLocal]);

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
          <Link href="/sales?type=assessments&layout=list" className="btn btn-primary">
            Back to assessments
          </Link>
        </section>
      </div>
    );
  }

  const live = phase === "link" ? assessment : null;
  const link = live ? photoLinkUrl(live) : null;

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link
              href={`/assessments/${assessment.id}`}
              className="text-link"
            >
              Assessment
            </Link>
          </p>
          <h1 className="page-title">Ask for photos</h1>
          <p className="page-summary">
            To {customer ? displayName(customer) : "customer"}
            {customer?.phone ? ` · ${formatPhone(customer.phone)}` : ""}
            {site ? ` · ${siteLabel(site)}` : ""}
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/sales?type=assessments&layout=list" className="btn btn-ghost">
            Assessments
          </Link>
        </div>
      </section>

      {phase === "compose" ? (
        <section className="panel settings-panel">
          <div className="ask-layout">
            <div>
              <label className="field">
                <span className="field-label">What do you need from them?</span>
                <textarea
                  className="field-control field-textarea"
                  rows={5}
                  value={question}
                  placeholder="e.g. backyard / gate photos"
                  onChange={(event) => setQuestion(event.target.value)}
                />
              </label>
              <p className="field-hint">
                They&apos;ll see your question with a space to upload photos and
                one text box. The link stays open until this assessment is
                resolved.
              </p>
              <div className="chip-row" style={{ marginBottom: "1rem" }}>
                {SUGGESTIONS.map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    className={`chip${question === hint ? " is-selected" : ""}`}
                    onClick={() => setQuestion(hint)}
                  >
                    {hint.length > 42 ? `${hint.slice(0, 42)}…` : hint}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!question.trim()}
                onClick={() => {
                  const next = publishPhotoAsk(assessment, question);
                  setQuestion(next.photoQuestion);
                  setPhase("link");
                  flash("Link ready — Waiting on customer");
                }}
              >
                Get the link
              </button>
            </div>
            <aside className="ask-preview">
              <p className="field-label">Customer preview</p>
              <div className="customer-upload-preview">
                <h3>Photos for your visit</h3>
                <p>{question.trim() || "Your question appears here."}</p>
                <div className="upload-stub">Drop photos</div>
                <div className="upload-stub is-text">One text box</div>
              </div>
              {customer ? (
                <p className="field-hint">
                  Prefer editing the site first?{" "}
                  <Link
                    href={`/customers/${customer.id}`}
                    className="text-link"
                  >
                    Open Sites
                  </Link>
                </p>
              ) : null}
            </aside>
          </div>
        </section>
      ) : (
        <section className="panel settings-panel">
          <h2 className="panel-title">You asked…</h2>
          <p className="body-copy">{assessment.photoQuestion}</p>
          <p className="mono-link">{link}</p>
          <p className="field-hint">
            Status is <strong>Waiting on customer</strong>. Resend anytime —
            same link until the assessment is resolved.
          </p>
          <div className="panel-actions form-actions">
            <button
              type="button"
              className="btn btn-primary"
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
              Send text (copy)
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                if (!link) return;
                try {
                  await navigator.clipboard.writeText(link);
                  flash("Link copied");
                } catch {
                  flash("Could not copy");
                }
              }}
            >
              Copy link
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setPhase("compose")}
            >
              Edit question
            </button>
            <Link
              href={`/assessments/${assessment.id}`}
              className="btn btn-ghost"
            >
              Not now
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
