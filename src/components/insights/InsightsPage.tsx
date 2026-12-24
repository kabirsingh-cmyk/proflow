"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { JobMarginsPanel } from "@/components/timesheets/JobMarginsPanel";
import {
  computeInsightsSnapshot,
  deltaTone,
  formatDeltaCount,
  formatDeltaMoney,
  formatDeltaPoints,
  formatInsightsMoney,
  sparklinePoints,
  type InsightsPeriodKind,
  type InsightsSnapshot,
  type InsightsSparkPoint,
} from "@/lib/insights";
import {
  ensureTimesheetsHydrated,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  subscribeTimesheets,
} from "@/lib/timesheets";
import { ExceptionDesk } from "@/components/backoffice/ExceptionDesk";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

function useScrollToExceptionDesk() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#exception-desk") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("exception-desk")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
}

function useScrollToJobMargins(showMargins: boolean) {
  useEffect(() => {
    if (!showMargins || typeof window === "undefined") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("job-margins")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showMargins]);
}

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

function Sparkline({
  points,
  series,
  ariaLabel,
}: {
  points: InsightsSparkPoint[];
  series: "jobsCompleted" | "invoicedCents";
  ariaLabel: string;
}) {
  const values = points.map((point) => point[series]);
  const poly = sparklinePoints(values);
  const empty = values.every((value) => value === 0);
  return (
    <svg
      className={`insights-spark${empty ? " is-empty" : ""}`}
      viewBox="0 0 100 28"
      preserveAspectRatio="none"
      role="img"
      aria-label={ariaLabel}
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={poly || "0,26 100,26"}
      />
    </svg>
  );
}

function headlineFor(snapshot: InsightsSnapshot): string {
  const jobs = snapshot.jobsCompleted.value;
  const invoiced = snapshot.invoicedCents.value;
  const attention =
    snapshot.attentionInvoices.length + snapshot.attentionJobs.length;
  if (attention > 0 && (jobs > 0 || invoiced > 0)) {
    return `${jobs} done · ${formatInsightsMoney(invoiced)} invoiced · ${attention} need a look.`;
  }
  if (jobs === 0 && invoiced === 0) {
    return "Quiet on completions — watch the board and open AR below.";
  }
  if (snapshot.outstandingArCents > 0 && jobs > 0) {
    return `${jobs} jobs done · ${formatInsightsMoney(invoiced)} invoiced · AR still open.`;
  }
  if (jobs > 0) {
    return `${jobs} jobs completed · ${formatInsightsMoney(invoiced)} on the books.`;
  }
  return `${formatInsightsMoney(invoiced)} invoiced this ${snapshot.period.kind}.`;
}

function reasonLabel(reason: "unassigned" | "live" | "high_priority"): string {
  switch (reason) {
    case "unassigned":
      return "Unassigned";
    case "live":
      return "Live now";
    case "high_priority":
      return "High priority";
  }
}

export function InsightsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const insightsPath = pathname === "/insights" ? "/" : pathname;
  const canViewMargins = useCan("action.viewJobMargins");
  const showMargins = canViewMargins && searchParams.get("tab") === "margins";
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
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
  const [deskToast, setDeskToast] = useState<string | null>(null);
  useScrollToExceptionDesk();
  useScrollToJobMargins(showMargins);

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

  const thinTechs = snapshot
    ? snapshot.techUtilization.filter((row) => row.thin).slice(0, 4)
    : [];

  const quietPeriod =
    snapshot != null &&
    snapshot.jobsCompleted.value === 0 &&
    snapshot.invoicedCents.value === 0;

  return (
    <div className="profile-page settings-page insights-page">
      <header className="page-hero insights-hero">
        <div className="insights-hero-copy">
          {embedded ? (
            <h2 className="page-title">Insights</h2>
          ) : (
            <h1 className="page-title">Insights</h1>
          )}
          <p className="page-summary insights-lede">
            {snapshot
              ? headlineFor(snapshot)
              : "Loading shop metrics from jobs, invoices, and timesheets…"}
          </p>
        </div>
        {showMargins ? null : (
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
        )}
      </header>

      {canViewMargins ? (
        <div className="checklists-tabs" role="tablist" aria-label="Insights">
          <button
            type="button"
            role="tab"
            aria-selected={!showMargins}
            className={`chip${!showMargins ? " is-active" : ""}`}
            onClick={() => {
              const params = new URLSearchParams(searchParams.toString());
              params.delete("tab");
              const query = params.toString();
              router.replace(query ? `${insightsPath}?${query}` : insightsPath, {
                scroll: false,
              });
            }}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showMargins}
            className={`chip${showMargins ? " is-active" : ""}`}
            onClick={() => {
              const params = new URLSearchParams(searchParams.toString());
              params.set("tab", "margins");
              router.replace(`${insightsPath}?${params.toString()}`, {
                scroll: false,
              });
            }}
          >
            Job margins
          </button>
        </div>
      ) : null}

      {showMargins ? (
        <div id="job-margins">
          <JobMarginsPanel />
        </div>
      ) : (
        <>
      <ExceptionDesk
        compact
        onDecided={(message) => {
          setDeskToast(message);
          window.setTimeout(() => setDeskToast(null), 2800);
        }}
      />
      {deskToast ? (
        <p className="insights-desk-toast" role="status">
          {deskToast}
        </p>
      ) : null}

      {snapshot ? (
        <>
          <p className="insights-period-label">
            {snapshot.period.label}
            <span className="insights-period-vs">
              {" "}
              · vs {snapshot.priorPeriod.label}
            </span>
          </p>

          {quietPeriod ? (
            <div className="insights-quiet" role="status">
              <p className="insights-quiet-title">Quiet period so far</p>
              <p className="insights-quiet-copy">
                No completions or invoices issued in this window yet. The board
                and open AR below still show what needs a look.
              </p>
              <div className="insights-quiet-actions">
                <Link href={snapshot.drill.board} className="insights-inline-link">
                  Open board jobs
                </Link>
                <Link href={snapshot.drill.ar} className="insights-inline-link">
                  Open unpaid
                </Link>
                <Link href="/jobs?view=day" className="insights-inline-link">
                  Day board
                </Link>
              </div>
            </div>
          ) : null}

          <section className="insights-composition" aria-label="Key metrics">
            <Link
              href={snapshot.drill.jobsCompleted}
              className="insights-metric insights-metric-link"
            >
              <p className="insights-metric-label">Jobs completed</p>
              <p className="insights-metric-value">
                {snapshot.jobsCompleted.value}
              </p>
              <Sparkline
                points={snapshot.sparkline}
                series="jobsCompleted"
                ariaLabel="Daily jobs completed in period"
              />
              <p className="insights-metric-hint">
                {snapshot.jobsCompleted.value === 0
                  ? "No visits marked done in this period"
                  : "Done in period · tap to open filtered Jobs"}
              </p>
              <Delta
                tone={jobsTone}
                label={formatDeltaCount(snapshot.jobsCompleted.delta)}
              />
            </Link>
            <Link
              href={snapshot.drill.invoiced}
              className="insights-metric insights-metric-link"
            >
              <p className="insights-metric-label">Invoiced</p>
              <p className="insights-metric-value">
                {formatInsightsMoney(snapshot.invoicedCents.value)}
              </p>
              <Sparkline
                points={snapshot.sparkline}
                series="invoicedCents"
                ariaLabel="Daily invoiced amount in period"
              />
              <p className="insights-metric-hint">
                {snapshot.invoicedCents.value === 0
                  ? "No invoices issued in this period"
                  : "Issued in period · before tax · tap to filter"}
              </p>
              <Delta
                tone={invoicedTone}
                label={formatDeltaMoney(snapshot.invoicedCents.delta)}
              />
            </Link>
            <Link
              href={snapshot.drill.ar}
              className="insights-metric insights-metric-link insights-metric-ar"
            >
              <p className="insights-metric-label">Outstanding AR</p>
              <p className="insights-metric-value">
                {formatInsightsMoney(snapshot.outstandingArCents)}
              </p>
              <p className="insights-metric-hint">
                {snapshot.outstandingArCount === 0
                  ? "No open invoices right now"
                  : `${snapshot.outstandingArCount} unpaid · point-in-time, not period`}
              </p>
              <span className="insights-inline-link">Open unpaid</span>
            </Link>
            <div className="insights-metric">
              <p className="insights-metric-label">Retention still to bill</p>
              <p className="insights-metric-value">
                {formatInsightsMoney(snapshot.retentionStillToBillCents)}
              </p>
              <p className="insights-metric-hint">
                Held until job completion · not overdue
              </p>
            </div>
          </section>

          <section className="insights-board" aria-label="Board mix">
            <div className="insights-board-head">
              <div>
                <p className="insights-metric-label">Board this {kind}</p>
                <p className="insights-board-total">
                  {snapshot.board.total === 0
                    ? "No visits dated in this period"
                    : `${snapshot.board.total} visits on the calendar`}
                </p>
              </div>
              <Link href={snapshot.drill.board} className="insights-inline-link">
                Open jobs
              </Link>
            </div>
            {snapshot.board.total === 0 ? (
              <div className="insights-board-empty">
                <p>
                  Nothing scheduled in this window yet. Jump to the day board to
                  place work, or widen to the month.
                </p>
                <div className="insights-quiet-actions">
                  <Link href="/jobs?view=day" className="insights-inline-link">
                    Day board
                  </Link>
                  {kind === "week" ? (
                    <button
                      type="button"
                      className="insights-inline-link insights-inline-btn"
                      onClick={() => setKind("month")}
                    >
                      Switch to month
                    </button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="insights-board-bars">
                {(
                  [
                    ["done", snapshot.board.done, "Done", snapshot.drill.boardDone],
                    ["live", snapshot.board.live, "Live", snapshot.drill.boardLive],
                    [
                      "scheduled",
                      snapshot.board.scheduled,
                      "Scheduled",
                      snapshot.drill.boardScheduled,
                    ],
                  ] as const
                ).map(([key, count, label, href]) => {
                  const pct = Math.round((count / snapshot.board.total) * 100);
                  return (
                    <Link
                      key={key}
                      href={href}
                      className="insights-board-row insights-board-row-link"
                    >
                      <span>{label}</span>
                      <span className="insights-board-track">
                        <span
                          className={`insights-board-fill insights-board-fill-${key}`}
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="insights-board-count">{count}</span>
                    </Link>
                  );
                })}
              </div>
            )}
            {snapshot.board.unassigned > 0 ? (
              <p className="insights-board-note">
                <Link href={snapshot.drill.unassigned}>
                  {snapshot.board.unassigned} unassigned
                </Link>{" "}
                still need a crew.
              </p>
            ) : snapshot.board.total > 0 ? (
              <p className="insights-board-note">Every open visit has a crew.</p>
            ) : null}
          </section>

          <section className="insights-attention" aria-label="Needs attention">
            <div className="insights-attention-col">
              <div className="insights-attention-head">
                <p className="insights-metric-label">AR aging</p>
                <Link href={snapshot.drill.ar} className="insights-inline-link">
                  Unpaid list
                </Link>
              </div>
              <ul className="insights-aging">
                {snapshot.arAging.map((bucket) => (
                  <li key={bucket.id}>
                    <Link href={bucket.href} className="insights-aging-link">
                      <span>{bucket.label}</span>
                      <span>
                        {bucket.count} · {formatInsightsMoney(bucket.cents)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <ul className="insights-attention-list">
                {snapshot.attentionInvoices.length === 0 ? (
                  <li className="insights-empty-row">
                    No open AR right now.{" "}
                    <Link href={snapshot.drill.ar} className="insights-inline-link">
                      Browse invoices
                    </Link>
                  </li>
                ) : (
                  snapshot.attentionInvoices.map((invoice) => (
                    <li key={invoice.id}>
                      <Link href={invoice.href}>
                        <span className="insights-attention-title">
                          {invoice.numberLabel} · {invoice.customerName}
                        </span>
                        <span className="insights-attention-meta">
                          {invoice.ageDays > 0
                            ? `${invoice.ageDays}d past due`
                            : `Due ${invoice.dueDate}`}{" "}
                          · {formatInsightsMoney(invoice.cents)}
                        </span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div className="insights-attention-col">
              <div className="insights-attention-head">
                <p className="insights-metric-label">Jobs to watch</p>
                <Link
                  href={snapshot.drill.unassigned}
                  className="insights-inline-link"
                >
                  Unassigned
                </Link>
              </div>
              <ul className="insights-attention-list">
                {snapshot.attentionJobs.length === 0 ? (
                  <li className="insights-empty-row">
                    Board looks covered for this period.{" "}
                    <Link
                      href={snapshot.drill.board}
                      className="insights-inline-link"
                    >
                      Open jobs
                    </Link>
                  </li>
                ) : (
                  snapshot.attentionJobs.map((job) => (
                    <li key={job.id}>
                      <Link href={job.href}>
                        <span className="insights-attention-title">
                          {job.title}
                        </span>
                        <span className="insights-attention-meta">
                          {reasonLabel(job.reason)} · {job.date}
                        </span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </section>

          <section className="insights-breakdowns" aria-label="Breakdowns">
            <div>
              <p className="insights-metric-label">Crew hours</p>
              <ul className="insights-rank">
                {snapshot.byCrew.length === 0 ? (
                  <li className="insights-empty-row">
                    No timesheet hours yet.{" "}
                    <Link
                      href={snapshot.drill.timesheets}
                      className="insights-inline-link"
                    >
                      Time
                    </Link>
                  </li>
                ) : (
                  snapshot.byCrew.map((row) => (
                    <li key={row.id}>
                      <Link href={row.href}>
                        <span>{row.label}</span>
                        <span>{row.value}h</span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
            </div>
            <div>
              <p className="insights-metric-label">Top customers invoiced</p>
              <ul className="insights-rank">
                {snapshot.topCustomers.length === 0 ? (
                  <li className="insights-empty-row">
                    No invoices issued in period.{" "}
                    <Link
                      href={snapshot.drill.invoiced}
                      className="insights-inline-link"
                    >
                      Invoices
                    </Link>
                  </li>
                ) : (
                  snapshot.topCustomers.map((row) => (
                    <li key={row.id}>
                      <Link href={row.href}>
                        <span>{row.label}</span>
                        <span>{formatInsightsMoney(row.value)}</span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
            </div>
            <div>
              <p className="insights-metric-label">Completed by service</p>
              <ul className="insights-rank">
                {snapshot.topServices.length === 0 ? (
                  <li className="insights-empty-row">
                    No completions in period.{" "}
                    <Link
                      href={snapshot.drill.jobsCompleted}
                      className="insights-inline-link"
                    >
                      Jobs
                    </Link>
                  </li>
                ) : (
                  snapshot.topServices.map((row) => (
                    <li key={row.id}>
                      <Link href={row.href}>
                        <span>{row.label}</span>
                        <span>{row.value}</span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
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
                  href={snapshot.drill.margins}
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
                <Link
                  href={snapshot.drill.timesheets}
                  className="insights-inline-link"
                >
                  Time
                </Link>
              </div>
            </div>

            {thinTechs.length > 0 ? (
              <div className="insights-thin">
                <p className="insights-metric-label">Thin utilization</p>
                <ul className="insights-rank">
                  {thinTechs.map((tech) => (
                    <li key={tech.id}>
                      <Link href={tech.href}>
                        <span>{tech.label}</span>
                        <span>
                          {tech.pct}% · {tech.hours}h
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </>
      ) : (
        <p className="insights-period-label" aria-live="polite">
          Preparing period…
        </p>
      )}
        </>
      )}

      <p className="insights-trust">
        Numbers come from jobs, invoices, and timesheets already in Jobsflow —
        mock payment rails count as paid when recorded. Not a bank balance or
        live payroll export.{" "}
        {snapshot ? (
          <Link href={snapshot.drill.help} className="insights-inline-link">
            How Insights works
          </Link>
        ) : null}
      </p>
    </div>
  );
}
