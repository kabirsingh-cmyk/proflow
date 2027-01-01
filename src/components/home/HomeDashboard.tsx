"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  getBackofficeProposals,
  getServerBackofficeProposals,
  subscribeBackofficeProposals,
} from "@/lib/backoffice";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  moneyNow,
  needsYouNow,
  stopIsLate,
  stopsByTech,
} from "@/lib/dashboard-today";
import {
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";
import {
  filterRequests,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  requestsWithAssessments,
  subscribeRequests,
} from "@/lib/requests";
import { shopDateFromIso } from "@/lib/request-intake";
import {
  STATUS_LABELS,
  formatTime,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  isAnytimeJob,
  scheduleTimeZone,
  subscribeSchedule,
  todayIsoDate,
  type Job,
} from "@/lib/schedule";
import { minutesNowInScheduleTz } from "@/lib/schedule-blocks";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
} from "@/lib/team";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

function subscribeMinute(onChange: () => void) {
  const timer = window.setInterval(onChange, 30_000);
  return () => window.clearInterval(timer);
}

export function HomeDashboard({
  showShop,
  shopStatus,
}: {
  /** Office roles also see Needs you now and Money. */
  showShop: boolean;
  /** Loading or error message until the shop's rows are in. */
  shopStatus: ReactNode;
}) {
  return (
    <div className="dash-today">
      {showShop ? (shopStatus ?? <ShopBlocks />) : null}
      <TodaysStops />
    </div>
  );
}

function ShopBlocks() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const { jobs } = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const { customers } = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const { invoices } = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const { quotes } = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const { requests } = useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const { assessments } = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const proposals = useSyncExternalStore(
    subscribeBackofficeProposals,
    getBackofficeProposals,
    getServerBackofficeProposals,
  );
  const { orgId, payments } = workspace;
  const today = todayIsoDate();

  const suggestionCount = proposals.filter(
    (proposal) =>
      proposal.status === "pending" &&
      (orgId ? !proposal.orgId || proposal.orgId === orgId : !proposal.orgId),
  ).length;
  const needs = useMemo(
    () =>
      needsYouNow({
        jobs,
        invoices,
        customers,
        quotes,
        newRequestDates: filterRequests(
          requestsWithAssessments(requests, assessments),
          assessments,
          "new",
          "all",
          today,
        ).map((request) =>
          shopDateFromIso(request.createdAt, scheduleTimeZone()),
        ),
        suggestionCount,
        today,
      }),
    [jobs, invoices, customers, quotes, requests, assessments, suggestionCount, today],
  );
  const money = useMemo(
    () => moneyNow({ invoices, payments, jobs, today }),
    [invoices, payments, jobs, today],
  );

  return (
    <div className="dash-top">
      <section aria-labelledby="dash-needs">
        <h2 id="dash-needs" className="dash-heading">
          Needs you now
        </h2>
        <div className="dash-card">
          {needs.length === 0 ? (
            <p className="dash-empty">Nothing is waiting on you.</p>
          ) : (
            <ul className="dash-list">
              {needs.map((row) => (
                <li key={row.id}>
                  <Link
                    href={row.href}
                    className={`dash-need${
                      row.id === "overdue-invoices" ? " is-danger" : ""
                    }`}
                  >
                    <span className="dash-need-count">{row.count}</span>
                    <span className="dash-row-text">
                      <span className="dash-row-title">{row.title}</span>
                      <span className="dash-row-detail">{row.detail}</span>
                    </span>
                    {row.cents != null ? (
                      <span className="dash-need-money">
                        {formatMoney(row.cents)}
                      </span>
                    ) : null}
                    <span className="dash-chevron" aria-hidden="true">
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="dash-money">
        <h2 id="dash-money" className="dash-heading">
          Money
        </h2>
        <div className="dash-card dash-money">
          <MoneyRow
            href="/invoices?status=unpaid"
            title="Owed to you"
            detail={`${money.owedCount} unpaid invoice${money.owedCount === 1 ? "" : "s"}`}
            cents={money.owedCents}
          />
          <MoneyRow
            href="/invoices?status=overdue"
            title="Overdue"
            detail={
              money.overdueCount
                ? `${money.overdueCount} of those ${money.owedCount}`
                : "Nothing overdue"
            }
            cents={money.overdueCents}
            danger={money.overdueCents > 0}
          />
          <MoneyRow
            href="/payments?date=this_week"
            title="Collected this week"
            detail={`${money.collectedCount} payment${money.collectedCount === 1 ? "" : "s"} since Monday`}
            cents={money.collectedCents}
          />
          <MoneyRow
            title="Retention still to bill"
            detail="Due when jobs complete"
            cents={money.retentionCents}
          />
        </div>
      </section>
    </div>
  );
}

function MoneyRow({
  href,
  title,
  detail,
  cents,
  danger = false,
}: {
  href?: string;
  title: string;
  detail: string;
  cents: number;
  danger?: boolean;
}) {
  const className = `dash-money-row${danger ? " is-danger" : ""}`;
  const body = (
    <>
      <span className="dash-row-text">
        <span className="dash-row-title">{title}</span>
        <span className="dash-row-detail">{detail}</span>
      </span>
      <span className="dash-money-value">{formatMoney(cents)}</span>
    </>
  );
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

function TodaysStops() {
  const { ready } = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const { jobs } = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const { customers } = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const nowMinutes = useSyncExternalStore(
    subscribeMinute,
    () => minutesNowInScheduleTz(),
    () => 0,
  );
  const today = todayIsoDate();
  const customerById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const groups = useMemo(
    () =>
      stopsByTech(
        jobs,
        {
          members: new Map(
            team.members.map((member) => [member.id, memberDisplayName(member)]),
          ),
          crews: new Map(team.crews.map((crew) => [crew.id, crew.name])),
        },
        today,
        nowMinutes,
      ),
    [jobs, team.members, team.crews, today, nowMinutes],
  );
  const total = groups.reduce((sum, group) => sum + group.stops.length, 0);
  const done = groups.reduce((sum, group) => sum + group.doneCount, 0);

  function stopStatus(job: Job): { label: string; tone: string } {
    if (stopIsLate(job, today, nowMinutes)) return { label: "Late", tone: "danger" };
    if (job.status === "done") return { label: "Done", tone: "success" };
    if (job.status === "scheduled") {
      return { label: STATUS_LABELS.scheduled, tone: "neutral" };
    }
    return { label: STATUS_LABELS[job.status], tone: "info" };
  }

  return (
    <section aria-labelledby="dash-stops">
      <div className="dash-stops-head">
        <h2 id="dash-stops" className="dash-heading">
          Today&apos;s stops
        </h2>
        {ready ? (
          <span className="dash-row-detail">
            {total} stop{total === 1 ? "" : "s"}, {done} done
          </span>
        ) : null}
        <Link href="/jobs?view=day" className="text-link">
          Open Schedule
        </Link>
      </div>
      {groups.length === 0 ? (
        <div className="dash-card">
          <p className="dash-empty">
            {ready ? "No stops on the board today." : "Loading stops…"}
          </p>
        </div>
      ) : (
        <div className="dash-stops">
          {groups.map((group) => (
            <div key={group.id || "none"} className="dash-card">
              <div className="dash-stops-group">
                <h3>{group.name}</h3>
                <span className="dash-row-detail">
                  {group.doneCount} of {group.stops.length} done
                </span>
              </div>
              <ul className="dash-list">
                {group.stops.map((job) => {
                  const customer = job.customerId
                    ? customerById.get(job.customerId)
                    : undefined;
                  const status = stopStatus(job);
                  return (
                    <li key={job.id}>
                      <Link href={`/jobs/${job.id}`} className="dash-stop">
                        <span className="dash-stop-time">
                          {job.startTime && !isAnytimeJob(job)
                            ? formatTime(job.startTime)
                            : "Anytime"}
                        </span>
                        <span className="dash-row-text">
                          <span className="dash-row-title">
                            {job.kind === "assessment" ? "Assessment" : job.title}
                          </span>
                          {customer ? (
                            <span className="dash-row-detail">
                              {displayName(customer)}
                            </span>
                          ) : null}
                        </span>
                        <span className={`dash-pill is-${status.tone}`}>
                          {status.label}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
