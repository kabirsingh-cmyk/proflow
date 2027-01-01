/**
 * Shop-wide collected payments list. Rows come from public.payments
 * (already loaded for the signed-in org). Amounts stay integer cents.
 */

import {
  billingSite,
  displayName,
  siteAddress,
  type Customer,
} from "./customers";
import {
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  todayIsoDate,
  type Invoice,
} from "./invoices";
import {
  invoicePaymentMethodLabel,
  type InvoicePayment,
  type InvoicePaymentMethod,
} from "./payments";
import { scheduleTimeZone } from "./schedule";
import { payPeriodContaining } from "./timesheets";

/** Recorded payment rows are collected. Jobsflow does not store Jobber payout statuses. */
export type PaymentListStatus = "Succeeded";

export type PaymentStatusFilter = "all" | PaymentListStatus;

export type PaymentMethodFilter = "all" | InvoicePaymentMethod;

export type PaymentDateFilter =
  | "all"
  | "this_week"
  | "last_week"
  | "last_30_days"
  | "last_month"
  | "this_month"
  | "this_year"
  | "last_12_months"
  | "custom";

export type PaymentSortKey =
  | "customer"
  | "receivedOn"
  | "status"
  | "method"
  | "amount"
  | "invoice";

export type PaymentListFilters = {
  status: PaymentStatusFilter;
  method: PaymentMethodFilter;
  date: PaymentDateFilter;
  customStart: string;
  customEnd: string;
  query: string;
  customerId: string;
  customerIds: string[];
  sortKey: PaymentSortKey;
  sortDir: "asc" | "desc";
};

export type PaymentListRow = {
  id: string;
  invoiceId: string;
  customerId: string | null;
  customerLabel: string;
  receivedOn: string;
  status: PaymentListStatus;
  method: InvoicePaymentMethod;
  methodLabel: string;
  amountCents: number;
  invoiceNumber: number | null;
  invoiceLabel: string;
  reference: string;
  source: InvoicePayment["source"];
};

export const PAYMENT_STATUS_FILTERS: { value: PaymentStatusFilter; label: string }[] =
  [
    { value: "all", label: "All" },
    { value: "Succeeded", label: "Succeeded" },
  ];

export const PAYMENT_METHOD_FILTERS: { value: PaymentMethodFilter; label: string }[] =
  [
    { value: "all", label: "All" },
    { value: "check", label: "Check" },
    { value: "ach", label: "ACH" },
    { value: "cash", label: "Cash" },
    { value: "card", label: "Card" },
    { value: "other", label: "Other" },
  ];

export const PAYMENT_DATE_FILTERS: { value: PaymentDateFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "this_week", label: "This week" },
  { value: "last_week", label: "Last week" },
  { value: "last_30_days", label: "Last 30 days" },
  { value: "last_month", label: "Last month" },
  { value: "this_month", label: "This month" },
  { value: "this_year", label: "This year" },
  { value: "last_12_months", label: "Last 12 months" },
  { value: "custom", label: "Custom range" },
];

export function paymentListStatus(): PaymentListStatus {
  return "Succeeded";
}

export function paymentPaidThrough(payment: InvoicePayment): string {
  if (payment.source === "quickbooks") return "QuickBooks";
  if (payment.reference.startsWith("stripe:")) return "Customer portal";
  return "Recorded in Jobsflow";
}

export function paymentTransactionNumber(payment: InvoicePayment): string {
  if (payment.reference.startsWith("stripe:")) {
    return payment.reference.slice("stripe:".length) || payment.id;
  }
  return payment.id;
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

function prevMonthRange(iso: string): [string, string] {
  const [year, month] = iso.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 2, 1));
  const end = new Date(Date.UTC(year, month - 1, 0));
  return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)];
}

export function paymentInDateRange(
  receivedOn: string,
  filters: Pick<PaymentListFilters, "date" | "customStart" | "customEnd">,
  today = todayIsoDate(),
): boolean {
  if (filters.date === "all") return true;
  if (filters.date === "this_week") {
    return receivedOn >= payPeriodContaining(today).start && receivedOn <= today;
  }
  if (filters.date === "last_week") {
    return receivedOn >= addDays(today, -6) && receivedOn <= today;
  }
  if (filters.date === "last_30_days") {
    return receivedOn >= addDays(today, -29) && receivedOn <= today;
  }
  if (filters.date === "last_month") {
    const [start, end] = prevMonthRange(today);
    return receivedOn >= start && receivedOn <= end;
  }
  if (filters.date === "this_month") {
    return receivedOn >= monthStart(today) && receivedOn <= today;
  }
  if (filters.date === "this_year") {
    return receivedOn >= `${today.slice(0, 4)}-01-01` && receivedOn <= today;
  }
  if (filters.date === "last_12_months") {
    return receivedOn >= addDays(today, -364) && receivedOn <= today;
  }
  if (filters.date === "custom") {
    const start = filters.customStart || "0000-01-01";
    const end = filters.customEnd || "9999-12-31";
    return receivedOn >= start && receivedOn <= end;
  }
  return true;
}

/**
 * Payments that belong to this shop's invoices. A payment whose invoice is
 * not in the loaded shop book is dropped, so another org's row cannot appear.
 */
export function shopCollectedPayments(
  payments: InvoicePayment[],
  invoices: Invoice[],
): InvoicePayment[] {
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  return payments.filter((payment) => invoiceIds.has(payment.invoiceId));
}

export function paymentListRows(
  payments: InvoicePayment[],
  invoices: Invoice[],
  customers: Customer[],
): PaymentListRow[] {
  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  return shopCollectedPayments(payments, invoices).map((payment) => {
    const invoice = invoiceById.get(payment.invoiceId);
    const customer = invoice ? customerById.get(invoice.customerId) : undefined;
    return {
      id: payment.id,
      invoiceId: payment.invoiceId,
      customerId: invoice?.customerId ?? null,
      customerLabel: customer ? displayName(customer) : "Unknown customer",
      receivedOn: payment.receivedOn,
      status: paymentListStatus(),
      method: payment.method,
      methodLabel: invoicePaymentMethodLabel(payment.method),
      amountCents: payment.amountCents,
      invoiceNumber: invoice?.number ?? null,
      invoiceLabel: invoice ? formatInvoiceNumber(invoice.number) : "—",
      reference: payment.reference,
      source: payment.source,
    };
  });
}

function sortValue(row: PaymentListRow, key: PaymentSortKey): string | number {
  if (key === "customer") return row.customerLabel.toLowerCase();
  if (key === "receivedOn") return row.receivedOn;
  if (key === "status") return row.status;
  if (key === "method") return row.methodLabel.toLowerCase();
  if (key === "amount") return row.amountCents;
  if (key === "invoice") return row.invoiceNumber ?? 0;
  return "";
}

export function filterPaymentRows(
  rows: PaymentListRow[],
  filters: PaymentListFilters,
  today = todayIsoDate(),
): PaymentListRow[] {
  const query = filters.query.trim().toLowerCase();
  const next = rows.filter((row) => {
    if (filters.status !== "all" && row.status !== filters.status) return false;
    if (filters.method !== "all" && row.method !== filters.method) return false;
    if (filters.customerIds.length > 0) {
      if (!row.customerId || !filters.customerIds.includes(row.customerId)) {
        return false;
      }
    } else if (filters.customerId && row.customerId !== filters.customerId) {
      return false;
    }
    if (!paymentInDateRange(row.receivedOn, filters, today)) return false;
    if (!query) return true;
    const hay = [
      row.customerLabel,
      row.methodLabel,
      row.status,
      row.reference,
      row.invoiceLabel,
      row.receivedOn,
      formatInvoiceDate(row.receivedOn),
      formatMoney(row.amountCents),
      String(row.amountCents),
    ]
      .join(" ")
      .toLowerCase();
    const compactQuery = query.replace(/[$,]/g, "");
    const compactHay = hay.replace(/[$,]/g, "");
    return (
      hay.includes(query) ||
      (compactQuery.length > 0 && compactHay.includes(compactQuery))
    );
  });

  const dir = filters.sortDir === "asc" ? 1 : -1;
  next.sort((a, b) => {
    const av = sortValue(a, filters.sortKey);
    const bv = sortValue(b, filters.sortKey);
    if (av < bv) return -1 * dir;
    if (av > bv) return 1 * dir;
    return a.id.localeCompare(b.id);
  });
  return next;
}

function dateFromTimestamp(iso: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null;
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: scheduleTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function daysBetween(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export type PaymentListMetrics = {
  paymentTimeDays: number;
  onTimePct: number;
  paidCount: number;
  recentPaidCount: number;
};

function invoicePaidDate(
  invoice: Invoice,
  payments: InvoicePayment[],
): string | null {
  const received = payments
    .filter((payment) => payment.invoiceId === invoice.id && payment.receivedOn)
    .map((payment) => payment.receivedOn)
    .sort();
  if (received.length) return received[received.length - 1] ?? null;
  return invoice.paidAt ? dateFromTimestamp(invoice.paidAt) : null;
}

/** Invoice payment time and on-time rate from this shop's invoices and payments. */
export function paymentListMetrics(
  invoices: Invoice[],
  payments: InvoicePayment[],
  today = todayIsoDate(),
): PaymentListMetrics {
  const timed = invoices
    .filter((invoice) => invoice.status === "paid")
    .map((invoice) => {
      const paidOn = invoicePaidDate(invoice, payments);
      if (!paidOn || !invoice.issueDate) return null;
      return {
        issueDate: invoice.issueDate,
        paidOn,
        dueDate: invoice.dueDate,
      };
    })
    .filter(
      (
        row,
      ): row is { issueDate: string; paidOn: string; dueDate: string } =>
        Boolean(row),
    );
  const paymentTimeDays = timed.length
    ? timed.reduce(
        (sum, row) => sum + Math.max(0, daysBetween(row.issueDate, row.paidOn)),
        0,
      ) / timed.length
    : 0;
  const windowStart = addDays(today, -59);
  const recent = timed.filter((row) => row.paidOn >= windowStart);
  const onTime = recent.filter((row) => row.paidOn <= row.dueDate).length;
  return {
    paymentTimeDays,
    onTimePct: recent.length ? Math.round((onTime / recent.length) * 100) : 0,
    paidCount: timed.length,
    recentPaidCount: recent.length,
  };
}

export function paymentBillingAddress(customer: Customer | undefined): string {
  if (!customer) return "—";
  const site = billingSite(customer.sites);
  if (!site) return "—";
  const address = siteAddress(site);
  return address === "No address" ? "—" : address;
}

export function defaultPaymentListFilters(
  today = todayIsoDate(),
): PaymentListFilters {
  return {
    status: "all",
    method: "all",
    date: "all",
    customStart: `${today.slice(0, 8)}01`,
    customEnd: today,
    query: "",
    customerId: "",
    customerIds: [],
    sortKey: "receivedOn",
    sortDir: "desc",
  };
}
