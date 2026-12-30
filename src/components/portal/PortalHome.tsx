"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { displayName, siteAddress } from "@/lib/customers";
import {
  agreementIsEnded,
  agreementSiteLabel,
  visitsUsedForAgreement,
  visitsUsedLabel,
} from "@/lib/service-agreements";
import { todayIsoDate } from "@/lib/schedule";
import {
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  invoiceTotalCents,
  statusLabel,
} from "@/lib/invoices";
import {
  getPortalContext,
  getServerPortalContext,
  portalAttention,
  portalJobTitle,
  portalOwedLabel,
  subscribePortal,
} from "@/lib/portal";
import {
  effectiveStatus as quoteEffectiveStatus,
  formatQuoteNumber,
  quoteTotalCents,
  statusLabel as quoteStatusLabel,
} from "@/lib/quotes";

export function PortalHome() {
  const searchParams = useSearchParams();
  const asCustomer = searchParams.get("as");
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(asCustomer),
    getServerPortalContext,
  );

  const customer = portal.customer;
  const agreements = customer?.agreements ?? [];
  const today = todayIsoDate();
  const attention = portalAttention(portal);
  const openInvoices = portal.invoices.filter((invoice) => {
    const status = effectiveStatus(invoice);
    return status === "sent" || status === "overdue";
  });
  const showUpcomingVisits = portal.settings.showUpcomingVisitsOnCustomerPages;
  const upcomingJobs = showUpcomingVisits
    ? portal.jobs
        .filter((job) => job.status !== "done" && job.status !== "cancelled")
        .sort((a, b) =>
          `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`),
        )
        .slice(0, 4)
    : [];
  const openQuotes = portal.quotes.filter((quote) => {
    const status = quoteEffectiveStatus(quote);
    return status === "sent" || status === "expired";
  });

  if (!customer) {
    return (
      <section className="portal-panel">
        <h2>No customer linked</h2>
        <p>
          Ask your service provider to invite you to the portal, or pick a
          customer above if you are previewing as staff.
        </p>
      </section>
    );
  }

  return (
    <div className="portal-home">
      <section className="portal-hero portal-hero-dense">
        <p className="section-kicker">{portal.businessName}</p>
        <div className="portal-hero-title-row">
          <h2>{displayName(customer)}</h2>
          <div className="portal-owe portal-owe-compact">
            <span>{portalOwedLabel(portal.owedCents)}</span>
            {portal.owedCents > 0 ? (
              <Link href="/portal/invoices" className="btn btn-primary btn-tiny">
                Review invoices
              </Link>
            ) : (
              <Link href="/portal/jobs" className="btn btn-primary btn-tiny">
                View jobs
              </Link>
            )}
          </div>
        </div>

        <ul className="portal-home-attn" aria-label="Account attention">
          <li>
            <Link href="/portal/invoices">
              <strong>{attention.openInvoiceCount}</strong>
              <span>Open invoices</span>
            </Link>
          </li>
          <li>
            <Link href="/portal/quotes">
              <strong>{attention.awaitingQuoteCount}</strong>
              <span>Quotes to review</span>
            </Link>
          </li>
          {showUpcomingVisits ? (
            <li>
              {attention.nextJob ? (
                <Link href={`/portal/jobs/${attention.nextJob.id}`}>
                  <strong>{attention.nextJob.date}</strong>
                  <span>Next visit · {portalJobTitle(attention.nextJob)}</span>
                </Link>
              ) : (
                <span className="portal-home-attn-static">
                  <strong>—</strong>
                  <span>No upcoming visit</span>
                </span>
              )}
            </li>
          ) : null}
        </ul>
      </section>

      <section className="portal-section portal-section-dense">
        <div className="portal-section-head">
          <h3>Service agreements</h3>
        </div>
        {agreements.length === 0 ? (
          <p className="portal-empty">No service agreements on this account.</p>
        ) : (
          <ul className="portal-list">
            {agreements.map((agreement) => {
              const used = visitsUsedForAgreement(agreement);
              const ended = agreementIsEnded(agreement, today);
              return (
                <li key={agreement.id}>
                  <div className="portal-row portal-row-dense">
                    <div>
                      <strong>{agreement.name}</strong>
                      <span>
                        {agreementSiteLabel(customer, agreement.siteId)} ·{" "}
                        {agreement.startDate} → {agreement.endDate} · Visits{" "}
                        {visitsUsedLabel(used, agreement.visitAllowance)}
                      </span>
                    </div>
                    <span
                      className={`portal-badge status-${
                        ended ? "void" : "sent"
                      }`}
                    >
                      {ended ? "Ended" : "Active"}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="portal-section portal-section-dense">
        <div className="portal-section-head">
          <h3>Invoices</h3>
          <Link href="/portal/invoices">All</Link>
        </div>
        {portal.invoices.length === 0 ? (
          <div className="portal-empty-block">
            <p className="portal-empty">No invoices yet.</p>
            <p className="portal-lead">
              {openQuotes.length > 0
                ? "Approve open quotes first — invoices show up after your provider bills."
                : "Approved work bills here. Check quotes if you are waiting on a proposal."}{" "}
              <Link href="/portal/quotes" className="text-link">
                Quotes
              </Link>
            </p>
          </div>
        ) : (
          <ul className="portal-list">
            {(openInvoices.length ? openInvoices : portal.invoices)
              .slice(0, 5)
              .map((invoice) => {
                const status = effectiveStatus(invoice);
                return (
                  <li key={invoice.id}>
                    <Link
                      href={`/portal/invoices/${invoice.id}`}
                      className="portal-row portal-row-dense"
                    >
                      <div>
                        <strong>{formatInvoiceNumber(invoice.number)}</strong>
                        <span>
                          Issued {formatInvoiceDate(invoice.issueDate)}
                          {status === "overdue" ||
                          portal.settings.showOverdueToCustomers
                            ? ` · Due ${formatInvoiceDate(invoice.dueDate)}`
                            : ""}
                        </span>
                      </div>
                      <div className="portal-row-end">
                        <span className={`portal-badge status-${status}`}>
                          {statusLabel(status)}
                        </span>
                        <strong>{formatMoney(invoiceTotalCents(invoice))}</strong>
                      </div>
                    </Link>
                  </li>
                );
              })}
          </ul>
        )}
      </section>

      <section className="portal-section portal-section-dense">
        <div className="portal-section-head">
          <h3>Quotes</h3>
          <Link href="/portal/quotes">All</Link>
        </div>
        {openQuotes.length === 0 && portal.quotes.length === 0 ? (
          <div className="portal-empty-block">
            <p className="portal-empty">No quotes to review.</p>
            <p className="portal-lead">
              When a proposal arrives, approve it here, then follow the invoice
              step when billing is ready.
            </p>
          </div>
        ) : (
          <ul className="portal-list">
            {(openQuotes.length ? openQuotes : portal.quotes).slice(0, 5).map((quote) => {
              const status = quoteEffectiveStatus(quote);
              return (
                <li key={quote.id}>
                  <Link
                    href={`/portal/quotes/${quote.id}`}
                    className="portal-row portal-row-dense"
                  >
                    <div>
                      <strong>{formatQuoteNumber(quote.number)}</strong>
                      <span>
                        {quote.services[0]?.name || "Quote"}
                        {status === "accepted" ? " · Next: invoice" : ""}
                        {status === "sent" ? " · Awaiting your reply" : ""}
                      </span>
                    </div>
                    <div className="portal-row-end">
                      <span className={`portal-badge status-${status}`}>
                        {quoteStatusLabel(status)}
                      </span>
                      <strong>{formatMoney(quoteTotalCents(quote))}</strong>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {showUpcomingVisits ? (
        <section className="portal-section portal-section-dense">
          <div className="portal-section-head">
            <h3>Your jobs</h3>
            <Link href="/portal/jobs">All</Link>
          </div>
          {upcomingJobs.length === 0 ? (
            <p className="portal-empty">No upcoming visits on the board.</p>
          ) : (
            <ul className="portal-list">
              {upcomingJobs.map((job) => {
                const site = customer.sites.find((item) => item.id === job.siteId);
                return (
                  <li key={job.id}>
                    <Link
                      href={`/portal/jobs/${job.id}`}
                      className="portal-row portal-row-dense"
                    >
                      <div>
                        <strong>{portalJobTitle(job)}</strong>
                        <span>
                          {job.date} · {job.startTime}
                          {site ? ` · ${siteAddress(site)}` : ""}
                        </span>
                      </div>
                      <span className={`portal-badge status-${job.status}`}>
                        {job.status.replaceAll("_", " ")}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
