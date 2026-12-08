"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  computeInsightsSnapshot,
  deltaTone,
  formatDeltaCount,
  formatDeltaMoney,
  formatDeltaPoints,
  formatInsightsMoney,
  type InsightsPeriodKind,
  type InsightsSnapshot,
} from "@/lib/insights";
import {
  ensureTimesheetsHydrated,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  subscribeTimesheets,
} from "@/lib/timesheets";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

function Delta({
  tone,
  label,
}: {
  tone: "up" | "down" | "flat";
  label: string;
}) {
  return (
    <span className={`insights-delta insights-delta-${tone}`}>{label}</span>
  );
}

function MetricBlock({
  label,
  value,
  hint,
  delta,
  tone,
  href,
}: {
  label: string;
  value: string;
  hint?: string;
  delta: string;
  tone: "up" | "down" | "flat";
  href?: string;
}) {
  const body = (
    <>
      <p className="insights-metric-label">{label}</p>
      <p className="insights-metric-value">{value}</p>
      {hint ? <p className="insights-metric-hint">{hint}</p> : null}
      <Delta tone={tone} label={delta} />
    </>
  );
  if (href) {
    return (
      <Link href={href} className="insights-metric insights-metric-link">
        {body}
      </Link>
    );
  }
  return <div className="insights-metric">{body}</div>;
}

function headlineFor(snapshot: InsightsSnapshot): string {
  const jobs = snapshot.jobsCompleted.value;
  const invoiced = snapshot.invoicedCents.value;
  if (jobs === 0 && invoiced === 0) {
    return "Quiet period — nothing completed or invoiced yet.";
  }
  if (snapshot.outstandingArCents > 0 && jobs > 0) {
    return `${jobs} jobs done · ${formatInsightsMoney(invoiced)} invoiced · AR still open.`;
  }
  if (jobs > 0) {
    return `${jobs} jobs completed · ${formatInsightsMoney(invoiced)} on the books.`;
  }
  return `${formatInsightsMoney(invoiced)} invoiced this ${snapshot.period.kind}.`;
}

export function InsightsPage() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const timesheets = useSyncExternalStore(
    subscribeTimesheets,
    getTimesheetsSnapshot,
    getServerTimesheetsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [kind, setKind] = useState<InsightsPeriodKind>("week");

  useEffect(() => {
    void ensureTimesheetsHydrated();
  }, []);

  const snapshot = useMemo(() => {
    void workspace;
    void timesheets;
    if (!hydrated) return null;
    return computeInsightsSnapshot(kind);
  }, [kind, workspace, timesheets, hydrated]);

  const jobsTone = snapshot
    ? deltaTone(snapshot.jobsCompleted.delta.absolute)
    : "flat";
  const invoicedTone = snapshot
    ? deltaTone(snapshot.invoicedCents.delta.absolute)
    : "flat";
  const marginTone = snapshot
    ? deltaTone(snapshot.marginPct.delta.absolute)
    : "flat";
  const utilTone = snapshot
    ? deltaTone(snapshot.utilizationPct.delta.absolute)
    : "flat";

  return (
    <div className="profile-page settings-page insights-page">
      <header className="page-hero insights-hero">
        <div className="insights-hero-copy">
          <p className="section-kicker">Shop pulse</p>
          <h1 className="page-title">Insights</h1>
          <p className="page-lede insights-lede">
            {snapshot
              ? headlineFor(snapshot)
              : "Loading shop metrics from jobs, invoices, and timesheets…"}
          </p>
        </div>
        <div className="insights-period" role="group" aria-label="Period">
          <button
            type="button"
            className={`insights-period-btn${kind === "week" ? " is-active" : ""}`}
            onClick={() => setKind("week")}
            aria-pressed={kind === "week"}
          >
            This week
          </button>
          <button
            type="button"
            className={`insights-period-btn${kind === "month" ? " is-active" : ""}`}
            onClick={() => setKind("month")}
            aria-pressed={kind === "month"}
          >
            This month
          </button>
        </div>
      </header>

      {snapshot ? (
        <>
          <p className="insights-period-label">
            {snapshot.period.label}
            <span className="insights-period-vs">
              {" "}
              · vs {snapshot.priorPeriod.label}
            </span>
          </p>

          <section className="insights-composition" aria-label="Key metrics">
            <MetricBlock
              label="Jobs completed"
              value={String(snapshot.jobsCompleted.value)}
              delta={formatDeltaCount(snapshot.jobsCompleted.delta)}
              tone={jobsTone}
              href="/jobs"
            />
            <MetricBlock
              label="Invoiced"
              value={formatInsightsMoney(snapshot.invoicedCents.value)}
              hint="Issued in period · includes tax"
              delta={formatDeltaMoney(snapshot.invoicedCents.delta)}
              tone={invoicedTone}
              href="/invoices"
            />
            <div className="insights-metric insights-metric-ar">
              <p className="insights-metric-label">Outstanding AR</p>
              <p className="insights-metric-value">
                {formatInsightsMoney(snapshot.outstandingArCents)}
              </p>
              <p className="insights-metric-hint">
                {snapshot.outstandingArCount === 0
                  ? "No open invoices"
                  : `${snapshot.outstandingArCount} sent / overdue · now`}
              </p>
              <Link href="/invoices" className="insights-inline-link">
                Open invoices
              </Link>
            </div>
          </section>

          <section className="insights-support" aria-label="Margin and utilization">
            <div className="insights-support-row">
              <div>
                <p className="insights-metric-label">Blended job margin</p>
                <p className="insights-metric-value insights-metric-value-sm">
                  {snapshot.marginPct.jobCount === 0
                    ? "—"
                    : `${snapshot.marginPct.value}%`}
                </p>
              </div>
              <div className="insights-support-meta">
                <p className="insights-metric-hint">
                  {snapshot.marginPct.jobCount === 0
                    ? "No completed jobs with cost data in this period"
                    : `${snapshot.marginPct.jobCount} completed job${snapshot.marginPct.jobCount === 1 ? "" : "s"} · labor + parts vs billable`}
                  {snapshot.marginPct.missingCostRate
                    ? " · some pay rates missing"
                    : ""}
                </p>
                {snapshot.marginPct.jobCount > 0 ? (
                  <Delta
                    tone={marginTone}
                    label={formatDeltaPoints(snapshot.marginPct.delta)}
                  />
                ) : null}
                <Link
                  href="/timesheets?tab=jobs"
                  className="insights-inline-link"
                >
                  Job margins
                </Link>
              </div>
            </div>

            <div className="insights-support-row">
              <div>
                <p className="insights-metric-label">Crew utilization</p>
                <p className="insights-metric-value insights-metric-value-sm">
                  {snapshot.utilizationPct.activeTechs === 0 &&
                  snapshot.utilizationPct.hoursLogged === 0
                    ? "—"
                    : `${snapshot.utilizationPct.value}%`}
                </p>
              </div>
              <div className="insights-support-meta">
                <p className="insights-metric-hint">
                  {snapshot.utilizationPct.hoursLogged}h logged of{" "}
                  {snapshot.utilizationPct.capacityHours}h capacity ·{" "}
                  {snapshot.utilizationPct.activeTechs} active tech
                  {snapshot.utilizationPct.activeTechs === 1 ? "" : "s"} ·
                  40h/week convention
                </p>
                <Delta
                  tone={utilTone}
                  label={formatDeltaPoints(snapshot.utilizationPct.delta)}
                />
                <Link href="/timesheets" className="insights-inline-link">
                  Timesheets
                </Link>
              </div>
            </div>
          </section>
        </>
      ) : (
        <p className="insights-period-label" aria-live="polite">
          Preparing period…
        </p>
      )}

      <p className="insights-trust">
        Numbers come from jobs, invoices, and timesheets already in Jobsflow —
        mock payment rails count as paid when recorded. Not a bank balance or
        live payroll export.
      </p>
    </div>
  );
}
