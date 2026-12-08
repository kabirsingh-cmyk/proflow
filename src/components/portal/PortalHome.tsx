"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { displayName, siteAddress } from "@/lib/customers";
import {
  effectiveStatus,
  formatInvoiceNumber,
  formatMoney,
  invoiceTotalCents,
  statusLabel,
} from "@/lib/invoices";
import {
  getPortalContext,
  getServerPortalContext,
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
  const openInvoices = portal.invoices.filter((invoice) => {
    const status = effectiveStatus(invoice);
    return status === "sent" || status === "overdue";
  });
  const upcomingJobs = portal.jobs
    .filter((job) => job.status !== "done" && job.status !== "cancelled")
    .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
    .slice(0, 4);
  const openQuotes = portal.quotes.filter((quote) => {
    const status = quoteEffectiveStatus(quote);
    return status === "sent" || status === "expired";
  });

  if (!customer) {
    return (
      <section className="portal-panel">
        <p className="section-kicker">Portal</p>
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
      <section className="portal-hero">
        <p className="section-kicker">{portal.businessName}</p>
        <h2>{displayName(customer)}</h2>
        <p className="portal-hero-support">
          Jobs, quotes, and invoices for your account — payments stay mock until
          live rails are unparked.
        </p>
        <div className="portal-owe">
          <span>{portalOwedLabel(portal.owedCents)}</span>
          {portal.owedCents > 0 ? (
            <Link href="/portal/invoices" className="btn btn-primary">
              Review invoices
            </Link>
          ) : (
            <Link href="/portal/jobs" className="btn btn-primary">
              View jobs
            </Link>
          )}
        </div>
      </section>

      <section className="portal-section">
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
              .slice(0, 4)
              .map((invoice) => (
                <li key={invoice.id}>
                  <Link href={`/portal/invoices/${invoice.id}`} className="portal-row">
                    <div>
                      <strong>{formatInvoiceNumber(invoice.number)}</strong>
                      <span>{invoice.issueDate}</span>
                    </div>
                    <div className="portal-row-end">
                      <span className={`portal-badge status-${effectiveStatus(invoice)}`}>
                        {statusLabel(effectiveStatus(invoice))}
                      </span>
                      <strong>{formatMoney(invoiceTotalCents(invoice))}</strong>
                    </div>
                  </Link>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="portal-section">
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
            {(openQuotes.length ? openQuotes : portal.quotes).slice(0, 4).map((quote) => {
              const status = quoteEffectiveStatus(quote);
              return (
                <li key={quote.id}>
                  <Link href={`/portal/quotes/${quote.id}`} className="portal-row">
                    <div>
                      <strong>{formatQuoteNumber(quote.number)}</strong>
                      <span>
                        {quote.services[0]?.name || "Quote"}
                        {status === "accepted" ? " · Next: invoice" : ""}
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

      <section className="portal-section">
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
                  <Link href={`/portal/jobs/${job.id}`} className="portal-row">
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
    </div>
  );
}
