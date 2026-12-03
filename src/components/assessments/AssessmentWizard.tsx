"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  bookOnsiteVisit,
  defaultVisitDate,
  emptyAssessment,
  upsertAssessment,
  VISIT_DURATIONS,
  type Assessment,
} from "@/lib/assessments";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
  type Customer,
} from "@/lib/customers";
import {
  formatTime,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  isGhostStatus,
  subscribeSchedule,
} from "@/lib/schedule";

const STEPS = ["Customer", "Site", "Method"] as const;

const PHOTO_HINTS = [
  "Can you send a few pictures of the backyard and the gate?",
  "Please photo the roof edge, gutters, and any visible damage.",
  "Snap the unit from the street plus close-ups of the access panel.",
];

type Props = {
  defaultDate?: string;
};

export function AssessmentWizard({ defaultDate }: Props) {
  const router = useRouter();
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const [step, setStep] = useState(0);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [siteId, setSiteId] = useState<string | null>(null);
  const [onsiteOpen, setOnsiteOpen] = useState(false);
  const [visitDate, setVisitDate] = useState(
    defaultDate || defaultVisitDate(),
  );
  const [startTime, setStartTime] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const customers = useMemo(
    () =>
      customersState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customersState.customers],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((customer) => {
      const hay = [
        displayName(customer),
        customer.phone,
        customer.email,
        ...customer.sites.map((site) => siteLabel(site)),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [customers, customerQuery]);

  const selectedCustomer: Customer | undefined = customers.find(
    (customer) => customer.id === customerId,
  );
  const selectedSite = selectedCustomer?.sites.find(
    (site) => site.id === siteId,
  );

  const dayJobs = useMemo(
    () =>
      schedule.jobs
        .filter(
          (job) => job.date === visitDate && !isGhostStatus(job.status),
        )
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [schedule.jobs, visitDate],
  );

  function pickCustomer(id: string) {
    setCustomerId(id);
    const customer = customers.find((item) => item.id === id);
    setSiteId(customer?.sites[0]?.id || null);
    setError(null);
    setStep(1);
  }

  function draftAssessment(): Assessment | null {
    if (!customerId || !siteId) return null;
    return emptyAssessment({
      customerId,
      siteId,
      status: "draft",
      method: null,
    });
  }

  function startPhotos() {
    const draft = draftAssessment();
    if (!draft) {
      setError("Pick a customer and site first.");
      return;
    }
    setSaving(true);
    upsertAssessment({
      ...draft,
      method: "photos",
      status: "draft",
      photoQuestion: PHOTO_HINTS[0],
    });
    setSaving(false);
    router.push(`/assessments/${draft.id}/ask-for-photos`);
  }

  function bookVisit() {
    const draft = draftAssessment();
    if (!draft) {
      setError("Pick a customer and site first.");
      return;
    }
    if (!visitDate || !startTime) {
      setError("Set date and start time.");
      return;
    }
    setSaving(true);
    const booked = bookOnsiteVisit({
      assessment: {
        ...draft,
        method: "onsite",
      },
      date: visitDate,
      startTime,
      durationMinutes,
    });
    setSaving(false);
    setOnsiteOpen(false);
    router.push(`/assessments/${booked.id}?booked=1`);
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            Step {step + 1} of {STEPS.length} —{" "}
            {step === 0
              ? "Customer"
              : step === 1
                ? "Property / Site"
                : "Assessment method"}
          </p>
          <h1 className="page-title">New assessment</h1>
          <p className="page-lede">
            Visit the property first — ask for photos or book an on-site look
            before you price the work. Denser than a thin job stub.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/assessments" className="btn btn-ghost">
            Assessments
          </Link>
          <Link href="/schedule" className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </section>

      <div className="wizard-steps" role="list">
        {STEPS.map((label, index) => (
          <button
            key={label}
            type="button"
            className={`wizard-step${index === step ? " is-active" : ""}${index < step ? " is-done" : ""}`}
            onClick={() => index <= step && setStep(index)}
          >
            <span>{index + 1}</span>
            {label}
          </button>
        ))}
      </div>

      <section className="panel settings-panel job-form">
        {step === 0 ? (
          <>
            <h2 className="panel-title">Who&apos;s this for?</h2>
            <p className="field-hint">
              Assessments attach to a customer + site — same book as jobs and
              quotes.
            </p>
            <label className="field">
              <span className="field-label">Search customers</span>
              <input
                className="field-control"
                value={customerQuery}
                placeholder="Name, email, phone, or address"
                onChange={(event) => setCustomerQuery(event.target.value)}
              />
            </label>
            {filteredCustomers.length === 0 ? (
              <div className="empty-inline">
                <p className="body-copy">
                  No customers match. Add one, then come back to start the
                  visit.
                </p>
                <Link href="/customers/new" className="btn btn-primary">
                  New customer
                </Link>
              </div>
            ) : (
              <ul className="wizard-pick-list">
                {filteredCustomers.map((customer) => (
                  <li key={customer.id}>
                    <button
                      type="button"
                      className={`wizard-pick${customerId === customer.id ? " is-selected" : ""}`}
                      onClick={() => pickCustomer(customer.id)}
                    >
                      <strong>{displayName(customer)}</strong>
                      <span>
                        {customer.phone || customer.email || "No contact"}
                        {customer.sites[0]
                          ? ` · ${customer.sites.length} site${customer.sites.length === 1 ? "" : "s"} · ${siteLabel(customer.sites[0])}`
                          : " · No sites yet"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/customers/new" className="btn btn-ghost">
              New customer
            </Link>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h2 className="panel-title">Which property?</h2>
            <p className="field-hint">
              For {selectedCustomer ? displayName(selectedCustomer) : "…"}{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => setStep(0)}
              >
                Change
              </button>
            </p>
            {!selectedCustomer?.sites.length ? (
              <div className="empty-inline">
                <p className="form-error">
                  This customer has no sites yet — assessments need a property
                  to visit or photograph.
                </p>
                <Link
                  href={`/customers/${selectedCustomer?.id}/edit`}
                  className="btn btn-primary"
                >
                  Add a site on the customer
                </Link>
              </div>
            ) : (
              <ul className="wizard-pick-list">
                {selectedCustomer.sites.map((site) => (
                  <li key={site.id}>
                    <button
                      type="button"
                      className={`wizard-pick${siteId === site.id ? " is-selected" : ""}`}
                      onClick={() => {
                        setSiteId(site.id);
                        setError(null);
                      }}
                    >
                      <strong>{site.name || "Site"}</strong>
                      <span>
                        {siteLabel(site)}
                        {site.accessNotes
                          ? ` · ${site.accessNotes.slice(0, 72)}${site.accessNotes.length > 72 ? "…" : ""}`
                          : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selectedCustomer ? (
              <div className="panel-actions form-actions">
                <Link
                  href={`/customers/${selectedCustomer.id}`}
                  className="btn btn-ghost"
                >
                  Open customer sites
                </Link>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!siteId}
                  onClick={() => {
                    if (!siteId) {
                      setError("Pick a site / property.");
                      return;
                    }
                    setError(null);
                    setStep(2);
                  }}
                >
                  Continue
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h2 className="panel-title">How do you want to assess this work?</h2>
            <div className="assessment-context">
              <div>
                <p className="field-label">For</p>
                <p className="summary-value">
                  {selectedCustomer ? displayName(selectedCustomer) : "—"}
                </p>
              </div>
              <div>
                <p className="field-label">Property</p>
                <p className="summary-value">
                  {selectedSite ? siteLabel(selectedSite) : "—"}
                </p>
              </div>
              <button
                type="button"
                className="text-link"
                onClick={() => setStep(1)}
              >
                Change
              </button>
            </div>

            <div className="method-fork">
              <button
                type="button"
                className="method-card method-photos"
                disabled={saving}
                onClick={startPhotos}
              >
                <span className="method-kicker">Remote</span>
                <strong>Ask for photos</strong>
                <span>
                  Text{" "}
                  {selectedCustomer
                    ? displayName(selectedCustomer).split("·")[0].trim()
                    : "the customer"}{" "}
                  a link — they send pictures and answers. Lands as{" "}
                  <em>Waiting on customer</em>.
                </span>
              </button>
              <button
                type="button"
                className="method-card method-onsite"
                disabled={saving}
                onClick={() => {
                  setError(null);
                  setOnsiteOpen(true);
                }}
              >
                <span className="method-kicker">On calendar</span>
                <strong>Schedule on-site visit</strong>
                <span>
                  Book a time to look yourself. Creates an{" "}
                  <em>Assessment</em> stop on the day board — not a priced job.
                </span>
              </button>
            </div>
            <p className="field-hint method-footnote">
              Neither path prices the work yet. After photos or the visit, send
              a quote or schedule a job from the same customer.
            </p>
          </>
        ) : null}

        {error ? <p className="form-error">{error}</p> : null}

        {step > 0 && step < 2 ? (
          <div className="panel-actions form-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setError(null);
                setStep((current) => Math.max(0, current - 1));
              }}
            >
              Back
            </button>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="panel-actions form-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setError(null);
                setOnsiteOpen(false);
                setStep(1);
              }}
            >
              Back
            </button>
          </div>
        ) : null}
      </section>

      {onsiteOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setOnsiteOpen(false)}
        >
          <div
            className="modal-sheet"
            role="dialog"
            aria-labelledby="onsite-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="modal-head">
              <div>
                <p className="section-kicker">On-site visit</p>
                <h2 id="onsite-title" className="panel-title">
                  When will you go?
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setOnsiteOpen(false)}
              >
                Close
              </button>
            </header>
            <p className="field-hint">
              {selectedCustomer ? displayName(selectedCustomer) : "Customer"} ·{" "}
              {selectedSite ? siteLabel(selectedSite) : "Site"}
            </p>
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Date</span>
                <input
                  type="date"
                  className="field-control"
                  value={visitDate}
                  onChange={(event) => setVisitDate(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Start time</span>
                <input
                  type="time"
                  className="field-control"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                />
              </label>
            </div>
            <label className="field">
              <span className="field-label">Duration</span>
              <select
                className="field-control"
                value={durationMinutes}
                onChange={(event) =>
                  setDurationMinutes(Number(event.target.value) || 30)
                }
              >
                {VISIT_DURATIONS.map((mins) => (
                  <option key={mins} value={mins}>
                    {mins} minutes
                  </option>
                ))}
              </select>
            </label>
            <div className="day-occupancy">
              <p className="field-label">Already booked that day</p>
              {dayJobs.length === 0 ? (
                <p className="body-copy">Nothing else booked this day.</p>
              ) : (
                <ul className="occupancy-list">
                  {dayJobs.map((job) => (
                    <li key={job.id}>
                      <strong>{formatTime(job.startTime)}</strong>
                      <span>
                        {job.kind === "assessment"
                          ? "Assessment"
                          : job.kind === "stop"
                            ? "Stop"
                            : "Job"}{" "}
                        · {job.title}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {error ? <p className="form-error">{error}</p> : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={bookVisit}
            >
              {saving ? "Booking…" : "Book visit"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
