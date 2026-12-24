"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  customerDeposits,
  customerProfileInvoices,
  customerProfilePayments,
  customerProfileJobs,
  customerProfileQuotes,
  customerProfileRequests,
  emptyProfileListFilters,
  filterProfileInvoices,
  filterProfileJobs,
  filterProfilePayments,
  filterProfileQuotes,
  filterProfileRequests,
  invoicesMoreHref,
  invoiceRowLabel,
  jobRowLabel,
  jobsMoreHref,
  lastFive,
  paymentRowLabel,
  paymentsMoreHref,
  quoteRowLabel,
  quotesMoreHref,
  requestRowLabel,
  requestsMoreHref,
  siteFilterOptions,
  type ProfileListFilters,
} from "@/lib/customer-profile";
import { formatMoney, type Invoice } from "@/lib/invoices";
import {
  INVOICE_PAYMENT_METHODS,
  type InvoicePayment,
} from "@/lib/payments";
import type { Assessment } from "@/lib/assessments";
import type { Customer } from "@/lib/customers";
import type { Quote } from "@/lib/quotes";
import type { ServiceRequest } from "@/lib/requests";
import { STATUS_LABELS, todayIsoDate, type Job } from "@/lib/schedule";

const REQUEST_STATUS_OPTIONS = [
  "all",
  "new",
  "needs_approval",
  "unscheduled",
  "today",
  "upcoming",
  "overdue",
  "assessment",
  "converted",
  "archived",
] as const;

const QUOTE_STATUS_OPTIONS = [
  "all",
  "draft",
  "sent",
  "accepted",
  "declined",
  "expired",
  "void",
] as const;

const INVOICE_STATUS_OPTIONS = [
  "all",
  "draft",
  "sent",
  "overdue",
  "paid",
  "void",
] as const;

function RecordList({
  title,
  empty,
  moreHref,
  moreLabel,
  filters,
  onFilters,
  statusOptions,
  sites,
  paymentFilters,
  hasRows,
  children,
}: {
  title: string;
  empty: string;
  moreHref: string | null;
  moreLabel: string;
  filters: ProfileListFilters;
  onFilters: (next: ProfileListFilters) => void;
  statusOptions?: readonly string[];
  sites?: { id: string; label: string }[];
  paymentFilters?: boolean;
  hasRows: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="panel settings-panel">
      <div className="panel-head panel-head-spread">
        <div>
          <h2>{title}</h2>
        </div>
        {moreHref ? (
          <Link href={moreHref} className="btn btn-ghost">
            {moreLabel}
          </Link>
        ) : null}
      </div>
      <div className="ledger-filters">
        {statusOptions ? (
          <label className="field">
            <span className="field-label">Status</span>
            <select
              className="field-control"
              value={filters.status}
              onChange={(event) =>
                onFilters({ ...filters, status: event.target.value })
              }
            >
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {status === "all" ? "All" : status.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {sites ? (
          <label className="field">
            <span className="field-label">Site</span>
            <select
              className="field-control"
              value={filters.siteId}
              onChange={(event) =>
                onFilters({ ...filters, siteId: event.target.value })
              }
            >
              <option value="">All sites</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {paymentFilters ? (
          <>
            <label className="field">
              <span className="field-label">Method</span>
              <select
                className="field-control"
                value={filters.method}
                onChange={(event) =>
                  onFilters({ ...filters, method: event.target.value })
                }
              >
                <option value="all">All</option>
                {INVOICE_PAYMENT_METHODS.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Date</span>
              <select
                className="field-control"
                value={filters.date}
                onChange={(event) =>
                  onFilters({ ...filters, date: event.target.value })
                }
              >
                <option value="all">All</option>
                <option value="last_30_days">Last 30 days</option>
                <option value="this_month">This month</option>
                <option value="this_year">This year</option>
              </select>
            </label>
          </>
        ) : null}
      </div>
      {hasRows ? (
        <ul className="customer-upcoming-jobs">{children}</ul>
      ) : (
        <p className="body-copy">{empty}</p>
      )}
    </section>
  );
}

function RowLink({
  href,
  title,
  detail,
  aside,
}: {
  href: string | null;
  title: string;
  detail: string;
  aside?: string | null;
}) {
  const body = (
    <>
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      {aside ? <span>{aside}</span> : null}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="customer-upcoming-link">
          {body}
        </Link>
      ) : (
        <div className="customer-upcoming-link">{body}</div>
      )}
    </li>
  );
}

export function CustomerProfileRecords({
  customer,
  customers,
  requests,
  assessments,
  quotes,
  jobs,
  invoices,
  payments,
}: {
  customer: Customer;
  customers: Customer[];
  requests: ServiceRequest[];
  assessments: Assessment[];
  quotes: Quote[];
  jobs: Job[];
  invoices: Invoice[];
  payments: InvoicePayment[];
}) {
  const canSeeMoney = useCan("action.invoiceMoney");
  const canSeeQuotes = useCan("nav.quotes");
  const canSeeRequests = useCan("nav.sales");
  const canSeeInvoices = useCan("nav.invoices");
  const today = todayIsoDate();
  const sites = siteFilterOptions(customer);
  const [requestFilters, setRequestFilters] = useState(emptyProfileListFilters);
  const [quoteFilters, setQuoteFilters] = useState(emptyProfileListFilters);
  const [jobFilters, setJobFilters] = useState(emptyProfileListFilters);
  const [invoiceFilters, setInvoiceFilters] = useState(emptyProfileListFilters);
  const [paymentFilters, setPaymentFilters] = useState(emptyProfileListFilters);

  const requestRows = useMemo(
    () =>
      filterProfileRequests(
        customerProfileRequests(requests, assessments, customer.id),
        assessments,
        requestFilters,
        today,
      ),
    [requests, assessments, customer.id, requestFilters, today],
  );
  const quoteRows = useMemo(
    () =>
      filterProfileQuotes(
        customerProfileQuotes(quotes, customer.id),
        quoteFilters,
      ),
    [quotes, customer.id, quoteFilters],
  );
  const jobRows = useMemo(
    () =>
      filterProfileJobs(customerProfileJobs(jobs, customer.id), jobFilters),
    [jobs, customer.id, jobFilters],
  );
  const invoiceRows = useMemo(
    () =>
      filterProfileInvoices(
        customerProfileInvoices(invoices, customer, customers),
        invoiceFilters,
      ),
    [invoices, customer, customers, invoiceFilters],
  );
  const paymentRows = useMemo(
    () =>
      filterProfilePayments(
        customerProfilePayments(payments, invoices, customer, customers),
        paymentFilters,
        today,
      ),
    [payments, invoices, customer, customers, paymentFilters, today],
  );
  const deposits = customerDeposits(quotes, customer.id);

  return (
    <>
      <RecordList
        title="Requests"
        empty="No requests for this customer."
        moreHref={
          canSeeRequests ? requestsMoreHref(customer.id, requestFilters) : null
        }
        moreLabel="More"
        filters={requestFilters}
        onFilters={setRequestFilters}
        statusOptions={REQUEST_STATUS_OPTIONS}
        sites={sites}
        hasRows={requestRows.length > 0}
      >
        {lastFive(requestRows).map((request) => {
          const row = requestRowLabel(request, assessments, today);
          const href = request.id.startsWith("req-from-")
            ? request.assessmentId
              ? `/assessments/${request.assessmentId}`
              : null
            : `/requests/${request.id}`;
          return (
            <RowLink
              key={request.id}
              href={canSeeRequests ? href : null}
              title={row.title}
              detail={`${row.kind} · ${row.status}`}
            />
          );
        })}
      </RecordList>

      <RecordList
        title="Quotes"
        empty="No quotes for this customer."
        moreHref={canSeeQuotes ? quotesMoreHref(customer.id, quoteFilters) : null}
        moreLabel="More"
        filters={quoteFilters}
        onFilters={setQuoteFilters}
        statusOptions={QUOTE_STATUS_OPTIONS}
        sites={sites}
        hasRows={quoteRows.length > 0}
      >
        {lastFive(quoteRows).map((quote) => {
          const row = quoteRowLabel(quote, canSeeMoney);
          return (
            <RowLink
              key={quote.id}
              href={canSeeQuotes ? `/quotes/${quote.id}` : null}
              title={row.title}
              detail={row.status}
              aside={row.amount}
            />
          );
        })}
      </RecordList>

      <RecordList
        title="Jobs"
        empty="No service jobs for this customer."
        moreHref={jobsMoreHref(customer.id, jobFilters)}
        moreLabel="More"
        filters={jobFilters}
        onFilters={setJobFilters}
        statusOptions={["all", ...Object.keys(STATUS_LABELS)] as string[]}
        sites={sites}
        hasRows={jobRows.length > 0}
      >
        {lastFive(jobRows).map((job) => {
          const row = jobRowLabel(job);
          return (
            <RowLink
              key={job.id}
              href={`/jobs/${job.id}`}
              title={row.title}
              detail={`${job.date} · ${row.status}`}
            />
          );
        })}
      </RecordList>

      {canSeeInvoices && canSeeMoney ? (
        <RecordList
          title="Invoices"
          empty="No invoices for this customer."
          moreHref={invoicesMoreHref(customer.id, invoiceFilters)}
          moreLabel="More"
          filters={invoiceFilters}
          onFilters={setInvoiceFilters}
          statusOptions={INVOICE_STATUS_OPTIONS}
          sites={sites}
          hasRows={invoiceRows.length > 0}
        >
          {lastFive(invoiceRows).map((invoice) => {
            const row = invoiceRowLabel(invoice);
            return (
              <RowLink
                key={invoice.id}
                href={`/invoices/${invoice.id}`}
                title={row.title}
                detail={row.status}
                aside={row.amount}
              />
            );
          })}
        </RecordList>
      ) : null}

      {canSeeInvoices && canSeeMoney ? (
        <RecordList
          title="Payments"
          empty="No payments for this customer."
          moreHref={paymentsMoreHref(customer.id, paymentFilters)}
          moreLabel="More"
          filters={paymentFilters}
          onFilters={setPaymentFilters}
          paymentFilters
          hasRows={paymentRows.length > 0}
        >
          {lastFive(paymentRows).map((payment) => {
            const row = paymentRowLabel(payment);
            return (
              <RowLink
                key={payment.id}
                href={`/payments/${payment.id}`}
                title={row.title}
                detail={row.status}
                aside={row.amount}
              />
            );
          })}
        </RecordList>
      ) : null}

      {canSeeMoney ? (
        <section className="panel settings-panel">
          <div className="panel-head">
            <div>
              <h2>Deposits</h2>
              <p>Quote deposits on this customer. Open the quote to change one.</p>
            </div>
          </div>
          {deposits.length === 0 ? (
            <p className="body-copy">No quote deposits on this customer.</p>
          ) : (
            <ul className="customer-upcoming-jobs">
              {deposits.map((quote) => (
                <RowLink
                  key={quote.id}
                  href={canSeeQuotes ? `/quotes/${quote.id}` : null}
                  title={quote.title || "Quote"}
                  detail={quote.status}
                  aside={formatMoney(quote.depositCents)}
                />
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}
