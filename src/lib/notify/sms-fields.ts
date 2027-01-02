/**
 * Allowlisted structured fields for POST /api/notify/sms.
 * Free-form subject/body are rejected — the server renders the existing SMS templates.
 */

import type {
  EnRouteFields,
  InvoiceDueFields,
  InvoiceSentFields,
  QuoteSentFields,
  ServiceReportFields,
  VisitReminderFields,
} from "./email-fields";
import type { NotifyEventKind } from "./types";

export type RenderedSms = { subject: string; body: string };

const MAX = {
  name: 120,
  service: 200,
  address: 300,
  url: 2000,
  memo: 2000,
  message: 2000,
  invoiceNumber: 64,
  quoteNumber: 64,
  title: 200,
  date: 32,
  time: 32,
  business: 160,
} as const;

function formatInvoiceDate(isoDate: string): string {
  if (!isoDate) return "—";
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    if (!y || !m || !d) return isoDate;
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

function displayDueDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatInvoiceDate(trimmed);
  }
  return trimmed;
}

/** https (or http localhost) only — blocks javascript:/data: etc. */
function isAllowedNotifyUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  if (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    return true;
  }
  return false;
}

function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function amountText(totalCents: number, balanceCents?: number): string {
  const total = formatMoney(totalCents);
  if (
    typeof balanceCents === "number" &&
    Number.isFinite(balanceCents) &&
    balanceCents > 0 &&
    balanceCents < totalCents
  ) {
    return `${total} (${formatMoney(balanceCents)} still owed)`;
  }
  return total;
}

function shopName(value: string | undefined, fallback = "Your service team"): string {
  return value?.trim() || fallback;
}

function asTrimmedString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) return null;
  return trimmed;
}

function asOptionalString(value: unknown, max: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return asTrimmedString(value, max) ?? undefined;
}

function asRequiredString(
  value: unknown,
  max: number,
  label: string,
): string | { error: string } {
  const s = asTrimmedString(value, max);
  if (!s) return { error: `Missing or invalid ${label}` };
  return s;
}

function asFiniteNumber(
  value: unknown,
  label: string,
  opts?: { min?: number; max?: number; integer?: boolean },
): number | { error: string } {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { error: `Missing or invalid ${label}` };
  }
  if (opts?.integer && !Number.isInteger(value)) {
    return { error: `Invalid ${label}` };
  }
  if (opts?.min !== undefined && value < opts.min) {
    return { error: `Invalid ${label}` };
  }
  if (opts?.max !== undefined && value > opts.max) {
    return { error: `Invalid ${label}` };
  }
  return value;
}

function asOptionalUrl(
  value: unknown,
  label: string,
): string | undefined | { error: string } {
  if (value === undefined || value === null || value === "") return undefined;
  const s = asTrimmedString(value, MAX.url);
  if (!s) return { error: `Invalid ${label}` };
  if (!isAllowedNotifyUrl(s)) return { error: `Invalid ${label}` };
  return s;
}

function isError(value: unknown): value is { error: string } {
  return Boolean(value && typeof value === "object" && "error" in value);
}

const SMS_KINDS = new Set<NotifyEventKind>([
  "visit_reminder",
  "en_route",
  "invoice_due",
  "invoice_sent",
  "quote_sent",
  "service_report",
]);

export function isSmsNotifyKind(kind: NotifyEventKind): boolean {
  return SMS_KINDS.has(kind);
}

/** Existing visit-reminder SMS copy from templates.ts. */
export function renderVisitReminderSms(fields: VisitReminderFields): RenderedSms {
  const who = shopName(fields.businessName);
  const when = fields.startTime?.trim()
    ? `${fields.date} at ${fields.startTime.trim()}`
    : fields.date;
  const first = fields.customerFirstName?.trim() || "there";
  const service = fields.service;
  return {
    subject: `Reminder: ${service} on ${fields.date}`,
    body: `Hi ${first} — reminder from ${who}: ${service} is scheduled for ${when}. Reply STOP to opt out.`,
  };
}

/** Existing en-route SMS copy from templates.ts. Late updates stay email-only. */
export function renderEnRouteSms(fields: EnRouteFields): RenderedSms {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const service = fields.service;
  if (fields.variant === "late_update") {
    return {
      subject: `${who} — updated ETA`,
      body: "",
    };
  }
  const eta =
    typeof fields.etaMinutes === "number" && Number.isFinite(fields.etaMinutes)
      ? ` ETA ~${Math.max(1, Math.round(fields.etaMinutes))} min.`
      : "";
  return {
    subject: `${who} is on the way`,
    body: `Hi ${first} — ${who} is en route for ${service}.${eta} Reply STOP to opt out.`,
  };
}

/** Existing invoice-due SMS copy from templates.ts. */
export function renderInvoiceDueSms(fields: InvoiceDueFields): RenderedSms {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const number = fields.invoiceNumber;
  const total = amountText(fields.totalCents, fields.balanceCents);
  const due = displayDueDate(fields.dueDate);
  return {
    subject: `Invoice ${number} is due ${due}`,
    body: `Hi ${first} — invoice ${number} from ${who} for ${total} is due ${due}. Reply STOP to opt out.`,
  };
}

export function renderInvoiceSentSms(fields: InvoiceSentFields): RenderedSms {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const number = fields.invoiceNumber;
  const total = amountText(fields.totalCents, fields.balanceCents);
  const due = displayDueDate(fields.dueDate);
  const link = fields.payUrl?.trim() || fields.portalUrl?.trim();
  return {
    subject: `Invoice ${number} from ${who}`,
    body: `Hi ${first} — invoice ${number} from ${who} for ${total} is due ${due}.${link ? ` ${link}` : ""} Reply STOP to opt out.`,
  };
}

export function renderQuoteSentSms(fields: QuoteSentFields): RenderedSms {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const number = fields.quoteNumber;
  const title =
    fields.title.trim() && fields.title.trim() !== "New quote"
      ? fields.title.trim()
      : "your project";
  const total = `${fields.totalIsFrom ? "from " : ""}${formatMoney(fields.totalCents)}`;
  const portalUrl = fields.portalUrl?.trim();
  return {
    subject: `Your quote ${number} from ${who}`,
    body: `Hi ${first} — quote ${number} from ${who} for ${title} (${total}).${portalUrl ? ` ${portalUrl}` : ""} Reply STOP to opt out.`,
  };
}

export function renderServiceReportSms(fields: ServiceReportFields): RenderedSms {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const service = fields.service.trim() || "your visit";
  const portalUrl = fields.portalUrl?.trim();
  return {
    subject: `Your service report from ${who}`,
    body: `Hi ${first} — your service report from ${who} for ${service} is ready.${portalUrl ? ` ${portalUrl}` : ""} Reply STOP to opt out.`,
  };
}

function parseVisitReminder(
  raw: Record<string, unknown>,
): VisitReminderFields | { error: string } {
  const service = asRequiredString(raw.service, MAX.service, "service");
  if (isError(service)) return service;
  const date = asRequiredString(raw.date, MAX.date, "date");
  if (isError(date)) return date;
  return {
    service,
    date,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
    startTime: asOptionalString(raw.startTime, MAX.time),
    address: asOptionalString(raw.address, MAX.address),
  };
}

function parseEnRoute(raw: Record<string, unknown>): EnRouteFields | { error: string } {
  const service = asRequiredString(raw.service, MAX.service, "service");
  if (isError(service)) return service;
  let variant: "standard" | "late_update" | undefined;
  if (raw.variant !== undefined && raw.variant !== null && raw.variant !== "") {
    if (raw.variant !== "standard" && raw.variant !== "late_update") {
      return { error: "Invalid en_route variant" };
    }
    variant = raw.variant;
  }
  let etaMinutes: number | null | undefined;
  if (raw.etaMinutes === null) {
    etaMinutes = null;
  } else if (raw.etaMinutes !== undefined) {
    const n = asFiniteNumber(raw.etaMinutes, "etaMinutes", {
      min: 0,
      max: 24 * 60,
    });
    if (isError(n)) return n;
    etaMinutes = n;
  }
  return {
    variant,
    service,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
    address: asOptionalString(raw.address, MAX.address),
    etaMinutes,
  };
}

function parseMoneyPair(
  raw: Record<string, unknown>,
): { totalCents: number; balanceCents?: number } | { error: string } {
  const totalCents = asFiniteNumber(raw.totalCents, "totalCents", {
    min: -1_000_000_000,
    max: 1_000_000_000,
    integer: true,
  });
  if (isError(totalCents)) return totalCents;
  let balanceCents: number | undefined;
  if (raw.balanceCents !== undefined && raw.balanceCents !== null) {
    const b = asFiniteNumber(raw.balanceCents, "balanceCents", {
      min: -1_000_000_000,
      max: 1_000_000_000,
      integer: true,
    });
    if (isError(b)) return b;
    balanceCents = b;
  }
  return { totalCents, balanceCents };
}

function parseInvoiceDue(
  raw: Record<string, unknown>,
): InvoiceDueFields | { error: string } {
  const invoiceNumber = asRequiredString(
    raw.invoiceNumber,
    MAX.invoiceNumber,
    "invoiceNumber",
  );
  if (isError(invoiceNumber)) return invoiceNumber;
  const dueDate = asRequiredString(raw.dueDate, MAX.date, "dueDate");
  if (isError(dueDate)) return dueDate;
  const money = parseMoneyPair(raw);
  if (isError(money)) return money;
  return {
    invoiceNumber,
    dueDate,
    ...money,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
  };
}

function parseInvoiceSent(
  raw: Record<string, unknown>,
): InvoiceSentFields | { error: string } {
  const base = parseInvoiceDue(raw);
  if (isError(base)) return base;
  const portalUrl = asOptionalUrl(raw.portalUrl, "portalUrl");
  if (isError(portalUrl)) return portalUrl;
  const payUrl = asOptionalUrl(raw.payUrl, "payUrl");
  if (isError(payUrl)) return payUrl;
  const memo = asOptionalString(raw.memo, MAX.memo);
  if (raw.memo !== undefined && raw.memo !== null && raw.memo !== "" && !memo) {
    return { error: "Invalid memo" };
  }
  return { ...base, portalUrl, payUrl, memo };
}

function parseQuoteSent(
  raw: Record<string, unknown>,
): QuoteSentFields | { error: string } {
  const quoteNumber = asRequiredString(
    raw.quoteNumber,
    MAX.quoteNumber,
    "quoteNumber",
  );
  if (isError(quoteNumber)) return quoteNumber;
  const title = asRequiredString(raw.title, MAX.title, "title");
  if (isError(title)) return title;
  const totalCents = asFiniteNumber(raw.totalCents, "totalCents", {
    min: -1_000_000_000,
    max: 1_000_000_000,
    integer: true,
  });
  if (isError(totalCents)) return totalCents;
  const portalUrl = asOptionalUrl(raw.portalUrl, "portalUrl");
  if (isError(portalUrl)) return portalUrl;
  if (raw.totalIsFrom !== undefined && typeof raw.totalIsFrom !== "boolean") {
    return { error: "Invalid totalIsFrom" };
  }
  return {
    quoteNumber,
    title,
    totalCents,
    totalIsFrom: raw.totalIsFrom === true,
    portalUrl,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
  };
}

function parseServiceReport(
  raw: Record<string, unknown>,
): ServiceReportFields | { error: string } {
  const service = asRequiredString(raw.service, MAX.service, "service");
  if (isError(service)) return service;
  const reportNotes = asRequiredString(raw.reportNotes, MAX.message, "reportNotes");
  if (isError(reportNotes)) return reportNotes;
  const portalUrl = asOptionalUrl(raw.portalUrl, "portalUrl");
  if (isError(portalUrl)) return portalUrl;
  return {
    service,
    reportNotes,
    date: asOptionalString(raw.date, MAX.date),
    portalUrl,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
  };
}

/**
 * Validate allowlisted fields for a kind and render the SMS template.
 * Callers must not send free-form subject/body to the SMS API.
 */
export function parseAndRenderNotifySms(input: {
  kind: NotifyEventKind;
  fields: unknown;
}): RenderedSms | { error: string } {
  if (!isSmsNotifyKind(input.kind)) {
    return { error: "This kind is not sent by SMS" };
  }
  if (!input.fields || typeof input.fields !== "object" || Array.isArray(input.fields)) {
    return { error: "Missing template fields" };
  }
  const raw = input.fields as Record<string, unknown>;

  switch (input.kind) {
    case "visit_reminder": {
      const fields = parseVisitReminder(raw);
      if (isError(fields)) return fields;
      return renderVisitReminderSms(fields);
    }
    case "en_route": {
      const fields = parseEnRoute(raw);
      if (isError(fields)) return fields;
      if (fields.variant === "late_update") {
        return { error: "Late ETA updates are email-only" };
      }
      return renderEnRouteSms(fields);
    }
    case "invoice_due": {
      const fields = parseInvoiceDue(raw);
      if (isError(fields)) return fields;
      return renderInvoiceDueSms(fields);
    }
    case "invoice_sent": {
      const fields = parseInvoiceSent(raw);
      if (isError(fields)) return fields;
      return renderInvoiceSentSms(fields);
    }
    case "quote_sent": {
      const fields = parseQuoteSent(raw);
      if (isError(fields)) return fields;
      return renderQuoteSentSms(fields);
    }
    case "service_report": {
      const fields = parseServiceReport(raw);
      if (isError(fields)) return fields;
      return renderServiceReportSms(fields);
    }
    default:
      return { error: "Invalid notify kind" };
  }
}
