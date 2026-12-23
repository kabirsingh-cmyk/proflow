"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  readyToInvoiceSummary,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  compareJobs,
  daySummary,
  filterJobs,
  formatTime,
  isGhostStatus,
  todayIsoDate,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getBackofficeProposals,
  getServerBackofficeProposals,
  subscribeBackofficeProposals,
} from "@/lib/backoffice";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const STOP_LIMIT = 6;

export function HomeDashboard() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const invoices = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const proposals = useSyncExternalStore(
    subscribeBackofficeProposals,
    getBackofficeProposals,
    getServerBackofficeProposals,
  );
  const canInvoice = useCan("nav.invoices");
  const canInsights = useCan("nav.insights");
  const today = todayIsoDate();

  const dayJobs = useMemo(
    () =>
      filterJobs(schedule.jobs, {
        date: today,
        customers: customers.customers,
        showCancelledRescheduled: false,
      }).filter((job) => !isGhostStatus(job.status)),
    [schedule.jobs, today, customers.customers],
  );
  const summary = useMemo(() => daySummary(dayJobs), [dayJobs]);
  const pulse = {
    total: summary.total,
    live: summary.live + summary.enRoute,
    done: summary.done,
    unassigned: summary.unassigned,
  };
  const readyInvoice = useMemo(
    () => readyToInvoiceSummary(invoices.invoices, customers.customers),
    [invoices.invoices, customers.customers],
  );
  const customerById = useMemo(
    () => new Map(customers.customers.map((customer) => [customer.id, customer])),
    [customers.customers],
  );
  const stops = useMemo(
    () => [...dayJobs].sort(compareJobs).slice(0, STOP_LIMIT),
    [dayJobs],
  );
  const exceptionCount = canInsights
    ? proposals.filter((proposal) => {
        if (proposal.status !== "pending") return false;
        if (workspace.orgId && proposal.orgId && proposal.orgId !== workspace.orgId) {
          return false;
        }
        if (!workspace.orgId && proposal.orgId) return false;
        return true;
      }).length
    : 0;

  return (
    <div className="profile-page settings-page home-dashboard">
      <header className="page-hero">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-summary">Today at a glance.</p>
        </div>
        <div className="hero-actions">
          <Link href="/jobs?view=day" className="btn btn-primary">
            Open Schedule
          </Link>
        </div>
      </header>

      <div className="home-pulse" aria-label="Today's pulse">
        <div className="home-pulse-meters">
          <div className="home-meter">
            <span className="home-meter-value">{pulse.total}</span>
            <span className="home-meter-label">Today</span>
          </div>
          <div className="home-meter is-live">
            <span className="home-meter-value">{pulse.live}</span>
            <span className="home-meter-label">Live</span>
          </div>
          <div className="home-meter">
            <span className="home-meter-value">{pulse.done}</span>
            <span className="home-meter-label">Done</span>
          </div>
          <div className="home-meter is-warn">
            <span className="home-meter-value">{pulse.unassigned}</span>
            <span className="home-meter-label">Unassigned</span>
          </div>
        </div>
      </div>

      {canInvoice && readyInvoice.draftCount > 0 ? (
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

      {canInsights ? (
        <Link href="/#exception-desk" className="panel settings-panel home-exception-count">
          <p className="section-kicker">Exceptions</p>
          <p className="summary-value">{exceptionCount}</p>
          <p className="field-hint">
            {exceptionCount === 1 ? "1 item needs a look" : `${exceptionCount} items need a look`}
          </p>
        </Link>
      ) : null}

      <section className="panel settings-panel" aria-label="Today's stops">
        <div className="home-stops-head">
          <h2 className="section-title">Today&apos;s stops</h2>
          <Link href="/jobs?view=day" className="text-link">
            Schedule
          </Link>
        </div>
        {stops.length === 0 ? (
          <p className="field-hint">No stops on the board today.</p>
        ) : (
          <ul className="home-stops-list">
            {stops.map((job) => {
              const customer = job.customerId
                ? customerById.get(job.customerId)
                : undefined;
              const title =
                job.kind === "assessment" ? "Assessment" : job.title;
              return (
                <li key={job.id}>
                  <Link href={`/schedule/${job.id}`} className="home-stop-link">
                    <span className="inventory-mono">
                      {job.startTime ? formatTime(job.startTime) : "Anytime"}
                    </span>
                    <span>
                      {title}
                      {customer ? ` · ${displayName(customer)}` : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
