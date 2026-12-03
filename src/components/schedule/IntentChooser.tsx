"use client";

import Link from "next/link";

type Props = {
  onClose: () => void;
  /** Prefill date for Schedule a Job when opened from a day/week cell. */
  date?: string;
  onBack?: () => void;
};

export function IntentChooser({ onClose, date, onBack }: Props) {
  const jobHref = date
    ? `/schedule/new?date=${encodeURIComponent(date)}`
    : "/schedule/new";

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-labelledby="intent-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="section-kicker">New Job</p>
            <h2 id="intent-title" className="panel-title">
              What would you like to do?
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={onClose}
          >
            Close
          </button>
        </header>
        <p className="field-hint intent-lede">
          Schedule work you&apos;ve priced, visit the property first, or send a
          quote.
        </p>
        <div className="intent-list">
          <Link
            href={jobHref}
            className="intent-card intent-job"
            onClick={onClose}
          >
            <span className="intent-icon" aria-hidden>
              ▣
            </span>
            <strong>Schedule a Job</strong>
            <span>I have a price and just need to schedule the work.</span>
          </Link>
          <Link
            href="/assessments/new"
            className="intent-card intent-visit"
            onClick={onClose}
          >
            <span className="intent-icon" aria-hidden>
              ⌕
            </span>
            <strong>Visit the Property First</strong>
            <span>
              I need to see the property — or get photos from the customer —
              before pricing.
            </span>
          </Link>
          <Link
            href="/quotes/new"
            className="intent-card intent-quote"
            onClick={onClose}
          >
            <span className="intent-icon" aria-hidden>
              $
            </span>
            <strong>Send a Quote</strong>
            <span>
              I&apos;m ready to send the customer a quote for them to approve the
              work.
            </span>
          </Link>
        </div>
        {onBack ? (
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            Back
          </button>
        ) : null}
      </div>
    </div>
  );
}
