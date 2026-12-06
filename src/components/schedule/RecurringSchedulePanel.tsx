"use client";

import Link from "next/link";
import { useState } from "react";
import {
  generateUpcomingVisits,
  isRecurringCadence,
  previewSeriesCount,
  upcomingSeriesJobs,
  updateSeriesSchedule,
  VISIT_BILLING_MODE_HINTS,
  type VisitBillingMode,
} from "@/lib/recurring";
import {
  formatDayShort,
  formatTime,
  RECURRENCE_LABELS,
  STATUS_LABELS,
  VISIT_BILLING_MODE_LABELS,
  type Job,
  type RecurrenceKind,
} from "@/lib/schedule";

type Props = {
  job: Job;
  canEdit: boolean;
  onFlash: (message: string) => void;
};

const CADENCE_OPTIONS: RecurrenceKind[] = [
  "one_off",
  "weekly",
  "biweekly",
  "monthly",
  "on_demand",
];

const BILLING_OPTIONS: VisitBillingMode[] = ["per_visit", "manual"];

export function RecurringSchedulePanel({ job, canEdit, onFlash }: Props) {
  // Parent remounts via key when persisted cadence fields change.
  const [frequency, setFrequency] = useState<RecurrenceKind>(job.recurrence);
  const [endDate, setEndDate] = useState(job.recurrenceEndDate || "");
  const [billingMode, setBillingMode] = useState<VisitBillingMode>(
    job.visitBillingMode || "per_visit",
  );
  const [busy, setBusy] = useState(false);

  const seriesId = job.seriesId || (isRecurringCadence(job.recurrence) ? job.id : null);
  const upcoming = upcomingSeriesJobs(seriesId);

  const previewCount = isRecurringCadence(frequency)
    ? previewSeriesCount(job.date, frequency, endDate || null)
    : 0;

  function saveSchedule(rebuild: boolean) {
    if (!canEdit) return;
    setBusy(true);
    const result = updateSeriesSchedule(
      job.id,
      {
        recurrence: frequency,
        recurrenceEndDate: endDate || null,
        visitBillingMode: billingMode,
      },
      { rebuild },
    );
    setBusy(false);
    if (!result.ok) {
      onFlash(result.reason || "Could not update schedule");
      setFrequency(job.recurrence);
      setEndDate(job.recurrenceEndDate || "");
      setBillingMode(job.visitBillingMode || "per_visit");
      return;
    }
    if (!isRecurringCadence(frequency)) {
      onFlash(result.reason || "Schedule cleared to one-off.");
      return;
    }
    onFlash(
      result.created.length
        ? `Schedule saved · ${result.created.length} upcoming visit${
            result.created.length === 1 ? "" : "s"
          } on the board`
        : `Schedule saved · ${upcoming.length || previewCount} visit${
            (upcoming.length || previewCount) === 1 ? "" : "s"
          } already planned`,
    );
  }

  function generateOnly() {
    if (!canEdit) return;
    setBusy(true);
    // Persist cadence first if dirty.
    updateSeriesSchedule(
      job.id,
      {
        recurrence: frequency,
        recurrenceEndDate: endDate || null,
        visitBillingMode: billingMode,
      },
      { rebuild: false },
    );
    const result = generateUpcomingVisits(job.id, { rebuildScheduled: false });
    setBusy(false);
    if (!result.ok) {
      onFlash(result.reason || "Could not generate visits");
      return;
    }
    onFlash(
      result.created.length
        ? `Added ${result.created.length} visit${
            result.created.length === 1 ? "" : "s"
          } to the schedule`
        : "No new visits to add — chain already covers the horizon",
    );
  }

  function rebuildChain() {
    if (!canEdit) return;
    const ok = window.confirm(
      "Rebuild upcoming scheduled visits from this cadence? Completed and started visits stay put.",
    );
    if (!ok) return;
    saveSchedule(true);
  }

  return (
    <section className="panel settings-panel visit-dense-panel recurring-schedule-panel">
      <header className="panel-head panel-head-spread">
        <div>
          <p className="section-kicker">Recurring</p>
          <h2 className="panel-title">Visit schedule</h2>
        </div>
        {seriesId ? (
          <span className="job-billing-chip billing-series">Series</span>
        ) : null}
      </header>

      <label className="field">
        <span className="field-label">Frequency</span>
        <select
          className="field-control"
          value={frequency}
          disabled={!canEdit || busy}
          onChange={(event) =>
            setFrequency(event.target.value as RecurrenceKind)
          }
        >
          {CADENCE_OPTIONS.map((kind) => (
            <option key={kind} value={kind}>
              {RECURRENCE_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>

      {isRecurringCadence(frequency) ? (
        <>
          <label className="field">
            <span className="field-label">End date (optional)</span>
            <input
              type="date"
              className="field-control"
              value={endDate}
              disabled={!canEdit || busy}
              min={job.date}
              onChange={(event) => setEndDate(event.target.value)}
            />
            <span className="field-hint">
              Blank = generate up to one year from the first visit (
              {previewCount} upcoming after {formatDayShort(job.date)}).
            </span>
          </label>

          <div>
            <p className="field-label" style={{ marginBottom: "0.35rem" }}>
              Visit billing
            </p>
            <div
              className="settings-tabs inventory-tabs checklists-tabs price-book-billing-tabs"
              role="tablist"
              aria-label="Visit billing schedule"
            >
              {BILLING_OPTIONS.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  className={`settings-tab${
                    billingMode === mode ? " is-active" : ""
                  }`}
                  aria-selected={billingMode === mode}
                  disabled={!canEdit || busy}
                  onClick={() => setBillingMode(mode)}
                >
                  {mode === "per_visit" ? "After each visit" : "Manual"}
                </button>
              ))}
            </div>
            <p className="field-hint" style={{ marginTop: "0.55rem" }}>
              {VISIT_BILLING_MODE_HINTS[billingMode]}
            </p>
          </div>
        </>
      ) : (
        <p className="field-hint">
          One-off and on-demand jobs stay as a single appointment. Pick weekly,
          biweekly, or monthly to generate a visit chain onto Schedule.
        </p>
      )}

      {canEdit ? (
        <div className="recurring-schedule-actions">
          <button
            type="button"
            className="btn btn-primary btn-tiny"
            disabled={busy}
            onClick={() => saveSchedule(isRecurringCadence(frequency))}
          >
            {busy ? "Saving…" : "Save schedule"}
          </button>
          {isRecurringCadence(frequency) ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={busy}
                onClick={generateOnly}
              >
                Generate upcoming
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={busy}
                onClick={rebuildChain}
              >
                Rebuild chain
              </button>
            </>
          ) : null}
        </div>
      ) : (
        <p className="field-hint">
          Field view · office sets frequency and visit billing. This visit:{" "}
          {VISIT_BILLING_MODE_LABELS[job.visitBillingMode || "per_visit"]}.
        </p>
      )}

      {isRecurringCadence(job.recurrence) || upcoming.length ? (
        <div className="recurring-upcoming">
          <p className="field-label">Upcoming on Schedule</p>
          {upcoming.length === 0 ? (
            <p className="field-hint">
              No future visits yet
              {canEdit ? " — Generate upcoming to fill the board." : "."}
            </p>
          ) : (
            <ul className="recurring-upcoming-list">
              {upcoming.slice(0, 12).map((visit) => (
                <li key={visit.id}>
                  <Link href={`/schedule/${visit.id}`} className="text-link">
                    {formatDayShort(visit.date)} · {formatTime(visit.startTime)}
                  </Link>
                  <span className="field-hint">
                    {STATUS_LABELS[visit.status]}
                    {visit.id === job.id ? " · this visit" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {upcoming.length > 12 ? (
            <p className="field-hint">
              +{upcoming.length - 12} more on the calendar
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
