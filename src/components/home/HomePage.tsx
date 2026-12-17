"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { displayName, siteLabel } from "@/lib/customers";
import { formatMoney, readyToInvoiceSummary } from "@/lib/invoices";
import { can } from "@/lib/permissions";
import {
  STATUS_LABELS,
  filterJobs,
  formatDayHeading,
  formatTime,
  isGhostStatus,
  statusTone,
  todayIsoDate,
  type Job,
} from "@/lib/schedule";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function pulseHeadline(counts: {
  total: number;
  live: number;
  done: number;
  unassigned: number;
}): string {
  if (counts.total === 0) return "Clear board today.";
  if (counts.live > 0) {
    return `${counts.live} live · ${counts.total - counts.done} still open.`;
  }
  if (counts.unassigned > 0) {
    return `${counts.unassigned} need a crew.`;
  }
  if (counts.done === counts.total) return "Every stop is done.";
  return `${counts.total - counts.done} left on the board.`;
}

export function HomePage() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const today = todayIsoDate();
  const hour = new Date().getHours();

  const todayJobs = useMemo(() => {
    const filtered = filterJobs(workspace.jobs, {
      date: today,
      customers: workspace.customers,
      showCancelledRescheduled: false,
    });
    return filtered
      .slice()
      .sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [workspace.jobs, workspace.customers, today]);

  const counts = useMemo(() => {
    const active = todayJobs.filter((job) => !isGhostStatus(job.status));
    const live = active.filter(
      (job) =>
        job.status === "en_route" ||
        job.status === "in_progress" ||
        job.status === "paused",
    ).length;
    const done = active.filter((job) => job.status === "done").length;
    const unassigned = active.filter(
      (job) => !job.crewId && !job.assigneeId && job.kind !== "stop",
    ).length;
    return { total: active.length, live, done, unassigned };
  }, [todayJobs]);

  const nextStops = useMemo(() => {
    return todayJobs
      .filter(
        (job) =>
          !isGhostStatus(job.status) &&
          job.status !== "done" &&
          job.kind !== "stop",
      )
      .slice(0, 5);
  }, [todayJobs]);

  const customerById = useMemo(
    () => new Map(workspace.customers.map((c) => [c.id, c])),
    [workspace.customers],
  );
  const crewById = useMemo(
    () => new Map(workspace.crews.map((c) => [c.id, c])),
    [workspace.crews],
  );

  const orgLabel = workspace.orgName?.trim();
  const role = workspace.membershipRole;
  const greeting = greetingForHour(hour);
  const headline = pulseHeadline(counts);
  const dispatchHref = `/schedule?view=dispatch&date=${today}`;
  const dayHref = `/schedule?date=${today}`;
  const canDispatch = can(role, "nav.dispatch");
  const showAssessments = can(role, "nav.assessments");
  const showQuotes = can(role, "nav.quotes");
  const showSales = can(role, "nav.sales");
  const showInvoices = can(role, "nav.invoices");
  const readyInvoice = useMemo(
    () => readyToInvoiceSummary(workspace.invoices, workspace.customers),
    [workspace.invoices, workspace.customers],
  );

  return (
    <div className="home-page is-ready">
      <section className="home-hero" aria-labelledby="home-brand">
        <div className="home-hero-copy">
          <p className="section-kicker">
            {greeting}
            {orgLabel ? ` · ${orgLabel}` : ""}
          </p>
          <h1 id="home-brand" className="home-brand">
            Jobsflow
          </h1>
          <p className="home-headline">{headline}</p>
          <p className="page-lede home-lede">
            {formatDayHeading(today)} — today&apos;s{" "}
            {canDispatch ? "dispatch pulse" : "job loop"}, without the dashboard
            noise.
          </p>
          <div className="hero-actions">
            {canDispatch ? (
              <Link href={dispatchHref} className="btn btn-primary">
                Open dispatch board
              </Link>
            ) : (
              <Link href="/jobs" className="btn btn-primary">
                My jobs
              </Link>
            )}
            <Link
              href={dayHref}
              className={canDispatch ? "btn btn-ghost" : "btn btn-ghost"}
            >
              Day board
            </Link>
          </div>
        </div>

        <div className="home-pulse" aria-label="Today's dispatch pulse">
          <div className="home-pulse-meters">
            <div className="home-meter">
              <span className="home-meter-value">{counts.total}</span>
              <span className="home-meter-label">Today</span>
            </div>
            <div className="home-meter is-live">
              <span className="home-meter-value">{counts.live}</span>
              <span className="home-meter-label">Live</span>
            </div>
            <div className="home-meter">
              <span className="home-meter-value">{counts.done}</span>
              <span className="home-meter-label">Done</span>
            </div>
            <div className="home-meter is-warn">
              <span className="home-meter-value">{counts.unassigned}</span>
              <span className="home-meter-label">Unassigned</span>
            </div>
          </div>

          <ol className="home-timeline">
            {nextStops.length === 0 ? (
              <li className="home-timeline-empty">
                No open stops — schedule the next job when you&apos;re ready.
              </li>
            ) : (
              nextStops.map((job, index) => {
                const customer = job.customerId
                  ? customerById.get(job.customerId)
                  : undefined;
                const site = customer?.sites.find((s) => s.id === job.siteId);
                return (
                  <HomeStopRow
                    key={job.id}
                    job={job}
                    index={index + 1}
                    customerLabel={
                      customer ? displayName(customer) : "No customer"
                    }
                    siteText={
                      site ? siteLabel(site) : job.address || "No site"
                    }
                    crewLabel={
                      job.crewId
                        ? crewById.get(job.crewId)?.name || "Crew"
                        : job.assigneeId
                          ? "Solo"
                          : "Unassigned"
                    }
                  />
                );
              })
            )}
          </ol>
        </div>
      </section>

      {showInvoices && readyInvoice.draftCount > 0 ? (
        <Link href="/invoices/batch" className="home-ready-invoice panel">
          <div>
            <p className="section-kicker">Ready to Invoice</p>
            <p className="home-ready-total">
              {formatMoney(readyInvoice.totalCents)}
              <span>
                · {readyInvoice.draftCount} draft
                {readyInvoice.draftCount === 1 ? "" : "s"} ·{" "}
                {readyInvoice.customerCount} customer
                {readyInvoice.customerCount === 1 ? "" : "s"}
              </span>
            </p>
          </div>
          <span className="btn btn-primary btn-tiny">Review and send</span>
        </Link>
      ) : null}

      <nav className="home-jump" aria-label="Jump into the loop">
        <Link href="/jobs" className="home-jump-link">
          <span>Jobs</span>
          <em>All work</em>
        </Link>
        {showSales ? (
          <Link href="/sales" className="home-jump-link">
            <span>Sales board</span>
            <em>Kanban</em>
          </Link>
        ) : null}
        {showAssessments ? (
          <Link href="/assessments" className="home-jump-link">
            <span>Assessments</span>
            <em>Visits</em>
          </Link>
        ) : null}
        {showQuotes ? (
          <Link href="/quotes" className="home-jump-link">
            <span>Quotes</span>
            <em>Pipeline</em>
          </Link>
        ) : null}
        {showInvoices ? (
          <Link href="/invoices" className="home-jump-link">
            <span>Invoices</span>
            <em>AR</em>
          </Link>
        ) : (
          <>
            <Link href="/parts-requests" className="home-jump-link">
              <span>Parts queue</span>
              <em>Shop</em>
            </Link>
            <Link href="/checklists" className="home-jump-link">
              <span>Checklists</span>
              <em>Forms</em>
            </Link>
          </>
        )}
      </nav>
    </div>
  );
}

function HomeStopRow({
  job,
  index,
  customerLabel,
  siteText,
  crewLabel,
}: {
  job: Job;
  index: number;
  customerLabel: string;
  siteText: string;
  crewLabel: string;
}) {
  return (
    <li>
      <Link
        href={`/schedule/${job.id}`}
        className={`home-stop ${statusTone(job.status)}`}
      >
        <span className="home-stop-index" aria-hidden="true">
          {index}
        </span>
        <span className="home-stop-body">
          <strong>{job.title || job.service || "Stop"}</strong>
          <span>
            {formatTime(job.startTime)} · {customerLabel} · {siteText}
          </span>
        </span>
        <span className="home-stop-meta">
          <span className={`job-status ${statusTone(job.status)}`}>
            {STATUS_LABELS[job.status]}
          </span>
          <span className="home-stop-crew">{crewLabel}</span>
        </span>
      </Link>
    </li>
  );
}
