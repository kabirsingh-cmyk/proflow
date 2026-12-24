/** Customer profile lists. Last five of each record, then More opens the shop list. */

import {
  billingCustomerId,
  childCustomers,
  displayName,
  siteTitle,
  type Customer,
} from "@/lib/customers";
import type { PaymentTerms } from "@/lib/settings";
import {
  effectiveStatus as invoiceStatus,
  formatInvoiceNumber,
  formatMoney,
  invoiceBalanceCents,
  invoiceTotalCents,
  type Invoice,
} from "@/lib/invoices";
import {
  invoicePaymentMethodLabel,
  type InvoicePayment,
} from "@/lib/payments";
import {
  effectiveStatus as quoteStatus,
  formatQuoteLabel,
  quoteTotalCents,
  statusLabel as quoteStatusLabel,
  type Quote,
} from "@/lib/quotes";
import {
  requestDisplayStatus,
  requestIsAssessment,
  requestStatusLabel,
  requestsWithAssessments,
  type RequestStatus,
  type ServiceRequest,
} from "@/lib/requests";
import type { Assessment } from "@/lib/assessments";
import {
  STATUS_LABELS,
  compareJobs,
  type Job,
  type JobStatus,
} from "@/lib/schedule";

export const PROFILE_LIST_LIMIT = 5;

export type ProfileListFilters = {
  status: string;
  siteId: string;
  method: string;
  date: string;
};

export function emptyProfileListFilters(): ProfileListFilters {
  return { status: "all", siteId: "", method: "all", date: "all" };
}

export function isServiceJob(job: Job): boolean {
  return job.kind !== "stop" && job.kind !== "assessment";
}

export function customerProfileJobs(jobs: Job[], customerId: string): Job[] {
  return customerServiceJobs(jobs, customerId);
}

export function customerServiceJobs(jobs: Job[], customerId: string): Job[] {
  return jobs
    .filter((job) => job.customerId === customerId && isServiceJob(job))
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return compareJobs(a, b);
    });
}

export function customerProfileRequests(
  requests: ServiceRequest[],
  assessments: Assessment[],
  customerId: string,
): ServiceRequest[] {
  return requestsWithAssessments(requests, assessments)
    .filter((request) => request.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function customerProfileQuotes(
  quotes: Quote[],
  customerId: string,
): Quote[] {
  return quotes
    .filter((quote) => quote.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function billedCustomerIds(
  customer: Customer,
  customers: Customer[],
): Set<string> {
  const ids = new Set<string>([customer.id]);
  for (const child of childCustomers(customers, customer.id)) {
    if (child.billToParent) ids.add(child.id);
  }
  return ids;
}

export function invoiceMatchesCustomerFilter(
  invoiceCustomerId: string,
  filterCustomerId: string,
  customers: Customer[],
): boolean {
  if (!filterCustomerId) return true;
  if (invoiceCustomerId === filterCustomerId) return true;
  const work = customers.find((item) => item.id === invoiceCustomerId);
  return Boolean(
    work?.billToParent && work.parentCustomerId === filterCustomerId,
  );
}

export function customerInvoiceTerms(
  customer: Customer,
  customers: Customer[],
  shopTerms: PaymentTerms,
  shopDueDays: number,
): { terms: PaymentTerms; customDueDays: number } {
  const billed = invoiceBillToCustomer(customer, customers);
  const source = billed.paymentTerms ? billed : customer;
  const terms = source.paymentTerms ?? shopTerms;
  return {
    terms,
    customDueDays:
      source.paymentTerms === "custom"
        ? (source.customDueDays ?? shopDueDays)
        : shopDueDays,
  };
}

export function customerProfileInvoices(
  invoices: Invoice[],
  customer: Customer,
  customers: Customer[],
): Invoice[] {
  const ids = billedCustomerIds(customer, customers);
  return invoices
    .filter((invoice) => ids.has(invoice.customerId))
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.number - a.number);
}

export function customerProfilePayments(
  payments: InvoicePayment[],
  invoices: Invoice[],
  customer: Customer,
  customers: Customer[],
): InvoicePayment[] {
  const invoiceIds = new Set(
    customerProfileInvoices(invoices, customer, customers).map(
      (invoice) => invoice.id,
    ),
  );
  return payments
    .filter((payment) => invoiceIds.has(payment.invoiceId))
    .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn));
}

export function customerDeposits(quotes: Quote[], customerId: string): Quote[] {
  return customerProfileQuotes(quotes, customerId).filter(
    (quote) => quote.depositCents > 0,
  );
}

export function canDeleteCustomer(input: {
  customerId: string;
  jobs: Array<{ customerId?: string | null }>;
  invoices: Array<{ customerId: string }>;
  quotes: Array<{ customerId?: string | null }>;
  assessments: Array<{ customerId?: string | null }>;
  customers: Customer[];
}): boolean {
  if (input.jobs.some((job) => job.customerId === input.customerId)) return false;
  if (input.invoices.some((invoice) => invoice.customerId === input.customerId)) {
    return false;
  }
  if (input.quotes.some((quote) => quote.customerId === input.customerId)) {
    return false;
  }
  if (
    input.assessments.some(
      (assessment) => assessment.customerId === input.customerId,
    )
  ) {
    return false;
  }
  if (childCustomers(input.customers, input.customerId).length > 0) return false;
  return true;
}

export function profileBalanceCents(
  invoices: Invoice[],
  customer: Customer,
  customers: Customer[],
): number {
  return customerProfileInvoices(invoices, customer, customers).reduce(
    (sum, invoice) => {
      const status = invoiceStatus(invoice);
      if (status !== "sent" && status !== "overdue") return sum;
      return sum + Math.max(0, invoiceBalanceCents(invoice));
    },
    0,
  );
}

function matchesStatus(value: string, filter: string): boolean {
  return filter === "all" || filter === "" || value === filter;
}

function matchesSite(siteId: string | null | undefined, filter: string): boolean {
  return !filter || siteId === filter;
}

export function filterProfileRequests(
  requests: ServiceRequest[],
  assessments: Assessment[],
  filters: ProfileListFilters,
  today: string,
): ServiceRequest[] {
  const byId = new Map(assessments.map((item) => [item.id, item]));
  return requests.filter((request) => {
    const status = requestDisplayStatus(
      request,
      request.assessmentId ? byId.get(request.assessmentId) : null,
      today,
    );
    return (
      matchesStatus(status, filters.status) &&
      matchesSite(request.siteId, filters.siteId)
    );
  });
}

export function filterProfileQuotes(
  quotes: Quote[],
  filters: ProfileListFilters,
): Quote[] {
  return quotes.filter(
    (quote) =>
      matchesStatus(quoteStatus(quote), filters.status) &&
      matchesSite(quote.siteId, filters.siteId),
  );
}

export function filterProfileJobs(
  jobs: Job[],
  filters: ProfileListFilters,
): Job[] {
  return jobs.filter(
    (job) =>
      matchesStatus(job.status, filters.status) &&
      matchesSite(job.siteId, filters.siteId),
  );
}

export function filterProfileInvoices(
  invoices: Invoice[],
  filters: ProfileListFilters,
): Invoice[] {
  return invoices.filter(
    (invoice) =>
      matchesStatus(invoiceStatus(invoice), filters.status) &&
      matchesSite(invoice.siteId, filters.siteId),
  );
}

export function filterProfilePayments(
  payments: InvoicePayment[],
  filters: ProfileListFilters,
  today: string,
): InvoicePayment[] {
  return payments.filter((payment) => {
    if (filters.method !== "all" && payment.method !== filters.method) {
      return false;
    }
    if (filters.date === "all" || !filters.date) return true;
    if (filters.date === "last_30_days") {
      return payment.receivedOn >= addDays(today, -29) && payment.receivedOn <= today;
    }
    if (filters.date === "this_month") {
      return (
        payment.receivedOn >= `${today.slice(0, 7)}-01` &&
        payment.receivedOn <= today
      );
    }
    if (filters.date === "this_year") {
      return (
        payment.receivedOn >= `${today.slice(0, 4)}-01-01` &&
        payment.receivedOn <= today
      );
    }
    return true;
  });
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function lastFive<T>(rows: T[]): T[] {
  return rows.slice(0, PROFILE_LIST_LIMIT);
}

function withQuery(
  path: string,
  params: Record<string, string | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && value !== "all") search.set(key, value);
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export function requestsMoreHref(
  customerId: string,
  filters: ProfileListFilters,
): string {
  return withQuery("/requests", {
    customer: customerId,
    status: filters.status,
    site: filters.siteId,
  });
}

export function quotesMoreHref(
  customerId: string,
  filters: ProfileListFilters,
): string {
  return withQuery("/sales", {
    type: "quotes",
    layout: "list",
    customer: customerId,
    status: filters.status,
    site: filters.siteId,
  });
}

export function jobsMoreHref(
  customerId: string,
  filters: ProfileListFilters,
): string {
  return withQuery("/jobs", {
    view: "list",
    customer: customerId,
    status: filters.status,
    site: filters.siteId,
  });
}

export function invoicesMoreHref(
  customerId: string,
  filters: ProfileListFilters,
): string {
  return withQuery("/invoices", {
    customer: customerId,
    status: filters.status,
    site: filters.siteId,
  });
}

export function paymentsMoreHref(
  customerId: string,
  filters: ProfileListFilters,
): string {
  return withQuery("/payments", {
    customer: customerId,
    method: filters.method,
    date: filters.date,
  });
}

export function requestRowLabel(
  request: ServiceRequest,
  assessments: Assessment[],
  today: string,
): { title: string; status: string; kind: string } {
  const assessment = request.assessmentId
    ? assessments.find((item) => item.id === request.assessmentId)
    : undefined;
  const status = requestDisplayStatus(request, assessment, today);
  return {
    title: request.title || (requestIsAssessment(request) ? "Assessment" : "Request"),
    status: requestStatusLabel(status),
    kind: requestIsAssessment(request) ? "Assessment" : "Request",
  };
}

export function quoteRowLabel(quote: Quote, showMoney: boolean): {
  title: string;
  status: string;
  amount: string | null;
} {
  return {
    title: quote.title || formatQuoteLabel(quote),
    status: quoteStatusLabel(quoteStatus(quote)),
    amount: showMoney ? formatMoney(quoteTotalCents(quote)) : null,
  };
}

export function jobRowLabel(job: Job): { title: string; status: string } {
  return {
    title: job.title,
    status: STATUS_LABELS[job.status as JobStatus] ?? job.status,
  };
}

export function invoiceRowLabel(invoice: Invoice): {
  title: string;
  status: string;
  amount: string;
} {
  return {
    title: formatInvoiceNumber(invoice.number),
    status: invoiceStatus(invoice),
    amount: formatMoney(invoiceTotalCents(invoice)),
  };
}

export function paymentRowLabel(payment: InvoicePayment): {
  title: string;
  status: string;
  amount: string;
} {
  return {
    title: invoicePaymentMethodLabel(payment.method),
    status: payment.receivedOn,
    amount: formatMoney(payment.amountCents),
  };
}

export function siteFilterOptions(customer: Customer): { id: string; label: string }[] {
  return customer.sites.map((site) => ({
    id: site.id,
    label: siteTitle(site),
  }));
}

export function parentAccountLabel(
  customer: Customer,
  customers: Customer[],
): string | null {
  if (!customer.parentCustomerId) return null;
  const parent = customers.find((item) => item.id === customer.parentCustomerId);
  if (!parent) return "Parent account";
  return displayName(parent);
}

export function invoiceBillToCustomer(
  customer: Customer,
  customers: Customer[],
): Customer {
  const id = billingCustomerId(customer, customers);
  return customers.find((item) => item.id === id) ?? customer;
}

export type { RequestStatus };
