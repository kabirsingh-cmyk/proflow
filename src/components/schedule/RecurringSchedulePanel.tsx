"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClickableRow } from "@/components/ClickableRow";
import {
  isRecurringCadence,
  previewSeriesCount,
  upcomingSeriesJobs,
  updateSeriesSchedule,
  VISIT_BILLING_MODE_HINTS,
  type VisitBillingMode,
} from "@/lib/recurring";
import {
  agreementForSeries,
  agreementIsEnded,
  generateBlockReasonForSeries,
  syncExpiredServiceAgreements,
  visitsUsedForAgreement,
  visitsUsedLabel,
} from "@/lib/service-agreements";
import {
  formatDayShort,
  formatTime,
  getJob,
  todayIsoDate,
  RECURRENCE_LABELS,
  STATUS_LABELS,
  VISIT_BILLING_MODE_LABELS,
  type Job,
  type RecurrenceKind,
} from "@/lib/schedule";
import { loadSeriesVisits } from "@/lib/workspace/store";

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
  const [frequency, setFrequency] = useState<RecurrenceKind>(job.recurrence);
  const [endDate, setEndDate] = useState(job.recurrenceEndDate || "");
  const [billingMode, setBillingMode] = useState<VisitBillingMode>(
    job.visitBillingMode || "per_visit",
  );
  /** What the form started from, so a save sends only what was changed here. */
  const [saved, setSaved] = useState({ frequency, endDate, billingMode });
  const [busy, setBusy] = useState(false);
  /** Bump after writes so upcoming re-reads the workspace snapshot. */
  const [listEpoch, setListEpoch] = useState(0);

  const seriesId =
    job.seriesId || (isRecurringCadence(job.recurrence) ? job.id : null);
  // listEpoch is intentional — forces a fresh store read after Save/Generate.
  void listEpoch;
  const agreement = agreementForSeries(seriesId);
  const visitsUsed = agreement ? visitsUsedForAgreement(agreement) : 0;
  const agreementBlock = generateBlockReasonForSeries(seriesId);
  const upcoming = upcomingSeriesJobs(
    job.seriesId ||
      (isRecurringCadence(frequency) ? job.id : null) ||
      seriesId,
  );

  const previewCount = isRecurringCadence(frequency)
    ? previewSeriesCount(job.date, frequency, endDate || null)
    : 0;

  useEffect(() => {
    syncExpiredServiceAgreements();
  }, [job.id, seriesId]);

  async function applySchedule(opts?: { rebuild?: boolean; generate?: boolean }) {
    setBusy(true);
    try {
      await loadSeriesVisits(job.id);
    } catch {
      onFlash(
        "Could not load every visit in this series, so nothing was changed. Try again.",
      );
      return null;
    } finally {
      setBusy(false);
    }
    const result = updateSeriesSchedule(
      job.id,
      {
        recurrence: frequency !== saved.frequency ? frequency : undefined,
        recurrenceEndDate: endDate !== saved.endDate ? endDate || null : undefined,
        visitBillingMode:
          billingMode !== saved.billingMode ? billingMode : undefined,
      },
      opts,
    );
    setListEpoch((n) => n + 1);
    if (result.ok) setSaved({ frequency, endDate, billingMode });
    return result;
  }

  async function saveSchedule(rebuild = false) {
    if (!canEdit) return;
    const result = await applySchedule({ rebuild });
    if (!result) return;
    if (!result.ok) {
      onFlash(result.reason || "Could not update schedule");
      setFrequency(saved.frequency);
      setEndDate(saved.endDate);
      setBillingMode(saved.billingMode);
      return;
    }
    const current = getJob(job.id);
    const keptOwn =
      current &&
      current.status !== "scheduled" &&
      current.status !== "rescheduled" &&
      (current.recurrence !== frequency ||
        (isRecurringCadence(frequency) &&
          ((current.recurrenceEndDate || "") !== endDate ||
            current.visitBillingMode !== billingMode)))
        ? " · this visit kept its own settings"
        : "";
    if (!isRecurringCadence(frequency)) {
      onFlash((result.reason || "Schedule cleared to one-off.") + keptOwn);
      return;
    }
    const visits = upcomingSeriesJobs(result.seriesId);
    const pastEnd = endDate
      ? visits.filter((visit) => visit.date > endDate).length
      : 0;
    onFlash(
      (result.created.length
        ? `Schedule saved · ${result.created.length} upcoming visit${
            result.created.length === 1 ? "" : "s"
          } on the board`
        : `Schedule saved · ${visits.length} visit${
            visits.length === 1 ? "" : "s"
          } on the board`) +
        (pastEnd
          ? ` · ${pastEnd} ${pastEnd === 1 ? "is" : "are"} after the end date`
          : "") +
        keptOwn,
    );
  }

  async function generateOnly() {
    if (!canEdit) return;
    const result = await applySchedule({ generate: true });
    if (!result) return;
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
    void saveSchedule(true);
  }

  const showUpcomingBlock =
    isRecurringCadence(frequency) ||
    isRecurringCadence(job.recurrence) ||
    upcoming.length > 0;

  return (
    <section className="panel settings-panel visit-dense-panel recurring-schedule-panel">
      <header className="panel-head panel-head-spread">
        <div>
          <h2 className="panel-title">Visit schedule</h2>
        </div>
        {seriesId || upcoming.length ? (
          <span className="job-billing-chip billing-series">Series</span>
        ) : null}
      </header>

      {agreement ? (
        <p className="field-hint">
          Agreement {agreement.name} · Visits{" "}
          {visitsUsedLabel(visitsUsed, agreement.visitAllowance)} ·{" "}
          {agreementIsEnded(agreement, todayIsoDate()) ? "Ended" : "Active"}
        </p>
      ) : null}
      {agreementBlock ? <p className="field-hint">{agreementBlock}</p> : null}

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
              Leave blank for a one-year horizon · about {previewCount} visits
              after {formatDayShort(job.date)}.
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
            disabled={busy || Boolean(agreementBlock)}
            onClick={() => void saveSchedule()}
          >
            {busy ? "Saving…" : "Save schedule"}
          </button>
          {isRecurringCadence(frequency) ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={busy || Boolean(agreementBlock)}
                onClick={() => void generateOnly()}
              >
                Generate upcoming
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={busy || Boolean(agreementBlock)}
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

      {showUpcomingBlock ? (
        <div className="recurring-upcoming" aria-live="polite">
          <p className="field-label">
            Upcoming on Schedule
            {upcoming.length > 0 ? ` · ${upcoming.length}` : ""}
          </p>
          {upcoming.length > 0 ? (
            <ul className="recurring-upcoming-list">
              {upcoming.slice(0, 12).map((visit) => (
                <ClickableRow
                  as="li"
                  key={visit.id}
                  href={`/jobs/${visit.id}`}
                >
                  <Link href={`/jobs/${visit.id}`} className="text-link">
                    {formatDayShort(visit.date)} · {formatTime(visit.startTime)}
                  </Link>
                  <span className="field-hint">
                    {STATUS_LABELS[visit.status]}
                    {visit.id === job.id ? " · this visit" : ""}
                  </span>
                </ClickableRow>
              ))}
            </ul>
          ) : (
            <p className="field-hint recurring-upcoming-empty">
              No future visits on the board yet
              {!canEdit
                ? "."
                : frequency === saved.frequency
                  ? " — Generate upcoming."
                  : " — Save schedule or Generate upcoming."}
            </p>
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
