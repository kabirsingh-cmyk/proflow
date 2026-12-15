/**
 * Allowlisted structured fields for POST /api/notify/email.
 * Free-form subject/body are rejected — the server renders fixed templates.
 */

import { formatInvoiceDate } from "@/lib/invoices";
import type { NotifyEventKind } from "@/lib/notify/types";

/** Prefer US display dates; leave already-formatted strings alone. */
function displayDueDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatInvoiceDate(trimmed);
  }
  return trimmed;
}

export type RenderedEmail = { subject: string; body: string };

const MAX = {
  name: 120,
  service: 200,
  address: 300,
  url: 2000,
  memo: 2000,
  message: 2000,
  /** Office-confirmed AI chase copy (plain text). */
  chaseSubject: 180,
  chaseBody: 4000,
  invoiceNumber: 64,
  quoteNumber: 64,
  title: 200,
  date: 32,
  time: 32,
  business: 160,
} as const;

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

/** https (or http localhost) only — blocks javascript:/data: etc. */
export function isAllowedNotifyUrl(raw: string): boolean {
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

function asRequiredUrl(
  value: unknown,
  label: string,
): string | { error: string } {
  const s = asTrimmedString(value, MAX.url);
  if (!s) return { error: `Missing or invalid ${label}` };
  if (!isAllowedNotifyUrl(s)) return { error: `Invalid ${label}` };
  return s;
}

function asOptionalUrl(value: unknown, label: string): string | undefined | { error: string } {
  if (value === undefined || value === null || value === "") return undefined;
  const s = asTrimmedString(value, MAX.url);
  if (!s) return { error: `Invalid ${label}` };
  if (!isAllowedNotifyUrl(s)) return { error: `Invalid ${label}` };
  return s;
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

function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

function shopName(value: string | undefined, fallback = "Your service team"): string {
  return value?.trim() || fallback;
}

export type PortalInviteFields = {
  portalUrl: string;
  customerName?: string;
  businessName?: string;
};

export type TeamInviteFields = {
  inviteUrl: string;
  inviteeName?: string;
  orgName?: string;
};

export type VisitReminderFields = {
  customerFirstName?: string;
  businessName?: string;
  service: string;
  date: string;
  startTime?: string;
  address?: string;
};

export type EnRouteFields = {
  /** standard = on-my-way; late_update = ETA slipped past window */
  variant?: "standard" | "late_update";
  customerFirstName?: string;
  businessName?: string;
  service: string;
  address?: string;
  etaMinutes?: number | null;
  scheduledStart?: string;
  minutesLate?: number;
};

export type InvoiceDueFields = {
  customerFirstName?: string;
  businessName?: string;
  invoiceNumber: string;
  totalCents: number;
  balanceCents?: number;
  dueDate: string;
};

export type InvoiceSentFields = {
  customerFirstName?: string;
  businessName?: string;
  invoiceNumber: string;
  totalCents: number;
  balanceCents?: number;
  dueDate: string;
  memo?: string;
  portalUrl?: string;
  payUrl?: string;
};

export type InvoiceFollowupFields = {
  customerFirstName?: string;
  businessName?: string;
  invoiceNumber: string;
  totalCents: number;
  balanceCents?: number;
  dueDate: string;
  daysPastDue: number;
  /**
   * Optional office-confirmed chase copy (#14.1). When both are set, they
   * replace the fixed stage template. Plain text only.
   */
  customSubject?: string;
  customBody?: string;
};

export type QuoteSentFields = {
  customerFirstName?: string;
  businessName?: string;
  quoteNumber: string;
  title: string;
  totalCents: number;
  /** Good/better/best quote: totalCents is the base package ("from $X"). */
  totalIsFrom?: boolean;
  depositCents?: number;
  hasOptionals?: boolean;
  customerMessage?: string;
  validUntil?: string;
  portalUrl?: string;
};

export type QuoteFollowupFields = {
  customerFirstName?: string;
  businessName?: string;
  quoteNumber: string;
  title: string;
  totalCents: number;
  /** Good/better/best quote: totalCents is the base package ("from $X"). */
  totalIsFrom?: boolean;
  sentOn?: string;
  validUntilLapsed?: string;
  /** Settings Automations / Exception draft copy — both required to override. */
  customSubject?: string;
  customBody?: string;
};

export type TimesheetNudgeFields = {
  memberName: string;
  businessName?: string;
  periodStart: string;
  periodEnd: string;
  entryCount: number;
  hours: number;
};

export type ServiceReportFields = {
  customerFirstName?: string;
  businessName?: string;
  service: string;
  reportNotes: string;
  date?: string;
  afterPhotoCount?: number;
  includeBeforePhotos?: boolean;
  beforePhotoCount?: number;
  portalUrl?: string;
};

export type NotifyTemplateFields =
  | PortalInviteFields
  | TeamInviteFields
  | VisitReminderFields
  | EnRouteFields
  | InvoiceDueFields
  | InvoiceSentFields
  | InvoiceFollowupFields
  | QuoteSentFields
  | QuoteFollowupFields
  | TimesheetNudgeFields
  | ServiceReportFields;

export function renderPortalInviteEmail(
  fields: PortalInviteFields,
  toEmail: string,
): RenderedEmail {
  const business = shopName(fields.businessName, "your service provider");
  const first =
    fields.customerName?.trim().split(/\s+/)[0] ||
    toEmail.split("@")[0] ||
    "there";
  return {
    subject: `Your customer portal — ${business}`,
    body: [
      `Hi ${first},`,
      "",
      `${business} invited you to your customer portal — jobs, quotes, and invoices in one place.`,
      "",
      "Sign in here:",
      fields.portalUrl,
      "",
      "Use this email address when you create your account so we can match your records.",
      "",
      `— ${business}`,
    ].join("\n"),
  };
}

export function renderTeamInviteEmail(
  fields: TeamInviteFields,
  toEmail: string,
): RenderedEmail {
  const org = shopName(fields.orgName, "Jobsflow");
  const first =
    fields.inviteeName?.trim().split(/\s+/)[0] ||
    toEmail.split("@")[0] ||
    "there";
  return {
    subject: `You're invited to join ${org} on Jobsflow`,
    body: [
      `Hi ${first},`,
      "",
      `You're invited to join ${org} on Jobsflow.`,
      "",
      "Accept your invite here:",
      fields.inviteUrl,
      "",
      "Sign up with this same email address. The link expires in 14 days.",
      "",
      `— ${org}`,
    ].join("\n"),
  };
}

function renderVisitReminderEmail(fields: VisitReminderFields): RenderedEmail {
  const who = shopName(fields.businessName);
  const when = fields.startTime?.trim()
    ? `${fields.date} at ${fields.startTime.trim()}`
    : fields.date;
  const first = fields.customerFirstName?.trim() || "there";
  const service = fields.service;
  return {
    subject: `Reminder: ${service} on ${fields.date}`,
    body: [
      `Hi ${first},`,
      "",
      `This is a reminder that ${who} has ${service} scheduled for ${when}.`,
      fields.address ? `Location: ${fields.address}` : null,
      "",
      "If you need to reschedule, reply to this email or call us.",
      "",
      `— ${who}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

function renderEnRouteEmail(fields: EnRouteFields): RenderedEmail {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const service = fields.service;
  const variant = fields.variant === "late_update" ? "late_update" : "standard";

  if (variant === "late_update") {
    const eta = Math.max(1, Math.round(fields.etaMinutes ?? 1));
    const late = Math.max(1, Math.round(fields.minutesLate ?? 1));
    const scheduledStart = fields.scheduledStart?.trim() || "scheduled time";
    return {
      subject: `${who} — updated ETA`,
      body: [
        `Hi ${first},`,
        "",
        `${who} is still en route for ${service}.`,
        `Updated ETA ~${eta} min (about ${late} min past the ${scheduledStart} window start).`,
        "",
        `— ${who}`,
      ].join("\n"),
    };
  }

  const eta =
    typeof fields.etaMinutes === "number" && Number.isFinite(fields.etaMinutes)
      ? ` ETA ~${Math.max(1, Math.round(fields.etaMinutes))} min.`
      : "";
  return {
    subject: `${who} is on the way`,
    body: [
      `Hi ${first},`,
      "",
      `${who} is on the way for ${service}.${eta}`,
      fields.address ? `We're headed to: ${fields.address}` : null,
      "",
      `— ${who}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

function renderInvoiceDueEmail(fields: InvoiceDueFields): RenderedEmail {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const total = amountText(fields.totalCents, fields.balanceCents);
  const number = fields.invoiceNumber;
  const due = displayDueDate(fields.dueDate);
  return {
    subject: `Invoice ${number} is due ${due}`,
    body: [
      `Hi ${first},`,
      "",
      `Friendly reminder: invoice ${number} for ${total} is due on ${due}.`,
      "",
      `— ${who}`,
    ].join("\n"),
  };
}

function renderInvoiceSentEmail(fields: InvoiceSentFields): RenderedEmail {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const total = amountText(fields.totalCents, fields.balanceCents);
  const number = fields.invoiceNumber;
  const due = displayDueDate(fields.dueDate);
  const portalUrl = fields.portalUrl?.trim();
  const payUrl = fields.payUrl?.trim();
  const memo = fields.memo?.trim();
  return {
    subject: `Invoice ${number} from ${who}`,
    body: [
      `Hi ${first},`,
      "",
      `Here's your invoice ${number} from ${who} for ${total}, due ${due}.`,
      memo ? "" : null,
      memo || null,
      payUrl ? "" : null,
      payUrl ? "Pay online:" : null,
      payUrl || null,
      "",
      portalUrl
        ? payUrl
          ? "Or view it in your customer portal:"
          : "View and pay in your customer portal:"
        : "Reply to this email or call us if you have questions.",
      portalUrl || null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

function renderInvoiceFollowupEmail(fields: InvoiceFollowupFields): RenderedEmail {
  const customSubject = fields.customSubject?.trim();
  const customBody = fields.customBody?.trim();
  if (customSubject && customBody) {
    return { subject: customSubject, body: customBody };
  }
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const total = amountText(fields.totalCents, fields.balanceCents);
  const number = fields.invoiceNumber;
  const due = displayDueDate(fields.dueDate);
  const days = Math.max(1, Math.round(fields.daysPastDue));
  return {
    subject: `Reminder: invoice ${number} is past due`,
    body: [
      `Hi ${first},`,
      "",
      `This is a reminder that invoice ${number} from ${who} for ${total} was due on ${due} and is now ${days} day${days === 1 ? "" : "s"} past due.`,
      "",
      "If you've already sent payment, thank you — please disregard this note. If you have any questions about the invoice, please give us a call.",
      "",
      `— ${who}`,
    ].join("\n"),
  };
}

function renderQuoteSentEmail(fields: QuoteSentFields): RenderedEmail {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const number = fields.quoteNumber;
  const title = fields.title.trim() || "your project";
  const total = `${fields.totalIsFrom ? "from " : ""}${formatMoney(fields.totalCents)}`;
  const deposit =
    typeof fields.depositCents === "number" && fields.depositCents > 0
      ? ` A deposit of ${formatMoney(fields.depositCents)} is requested to hold the schedule.`
      : "";
  const portalUrl = fields.portalUrl?.trim();
  const customerMessage = fields.customerMessage?.trim();
  return {
    subject: `Your quote ${number} from ${who}`,
    body: [
      `Hi ${first},`,
      "",
      `Here's your quote from ${who} for ${title} — ${total}.${deposit}`,
      fields.hasOptionals
        ? "Optional add-ons are listed separately; you can choose them when you review."
        : null,
      customerMessage ? "" : null,
      customerMessage || null,
      fields.validUntil ? "" : null,
      fields.validUntil ? `Valid through ${fields.validUntil}.` : null,
      "",
      portalUrl
        ? "Review and approve in your customer portal:"
        : "Reply to this email or call us when you're ready to move forward.",
      portalUrl || null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

function renderQuoteFollowupEmail(fields: QuoteFollowupFields): RenderedEmail {
  const customSubject = fields.customSubject?.trim();
  const customBody = fields.customBody?.trim();
  if (customSubject && customBody) {
    return { subject: customSubject, body: customBody };
  }
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const number = fields.quoteNumber;
  const title = fields.title.trim() || "your project";
  const total = `${fields.totalIsFrom ? "from " : ""}${formatMoney(fields.totalCents)}`;
  const sentOn = fields.sentOn?.trim();
  const lapsed = fields.validUntilLapsed?.trim();
  return {
    subject: `Following up on your quote ${number} — ${title}`,
    body: [
      `Hi ${first},`,
      "",
      `We're following up on the quote we sent${sentOn ? ` on ${sentOn}` : ""} for ${title} (${total}).`,
      "",
      "Do you have any questions, or would you like to go ahead and get the work scheduled? Give us a call and we'll take it from there.",
      lapsed ? "" : null,
      lapsed
        ? `Note: this quote's pricing was valid through ${lapsed} — we're happy to confirm whether it still stands.`
        : null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

function renderTimesheetNudgeEmail(fields: TimesheetNudgeFields): RenderedEmail {
  const who = shopName(fields.businessName);
  const entries = `${fields.entryCount} draft timesheet entr${fields.entryCount === 1 ? "y" : "ies"}`;
  return {
    subject: `Please submit your timesheet — week of ${fields.periodStart}`,
    body: [
      `Hi ${firstNameOf(fields.memberName)},`,
      "",
      `You have ${entries} (${fields.hours}h) for ${fields.periodStart} – ${fields.periodEnd} that haven't been submitted yet.`,
      "",
      "Please review and submit them in JobsFlow so the office can approve payroll.",
      "",
      `— ${who} office`,
    ].join("\n"),
  };
}

export function renderServiceReportEmail(
  fields: ServiceReportFields,
): RenderedEmail {
  const who = shopName(fields.businessName);
  const first = fields.customerFirstName?.trim() || "there";
  const service = fields.service.trim() || "your visit";
  const when = fields.date?.trim();
  const notes = fields.reportNotes.trim();
  const afterCount = Math.max(0, Math.round(fields.afterPhotoCount ?? 0));
  const beforeCount = Math.max(0, Math.round(fields.beforePhotoCount ?? 0));
  const includeBefore = fields.includeBeforePhotos === true && beforeCount > 0;
  const portalUrl = fields.portalUrl?.trim();
  const photoLines: (string | null)[] = [];
  if (afterCount > 0) {
    photoLines.push(
      `After photos (${afterCount}) are ready for you in the customer portal.`,
    );
  }
  if (includeBefore) {
    photoLines.push(
      `Before photos (${beforeCount}) are included too.`,
    );
  }
  return {
    subject: `Your service report from ${who}`,
    body: [
      `Hi ${first},`,
      "",
      when
        ? `Here's your service report from ${who} for ${service} on ${when}.`
        : `Here's your service report from ${who} for ${service}.`,
      notes ? "" : null,
      notes || null,
      photoLines.length ? "" : null,
      ...photoLines,
      "",
      portalUrl
        ? "View the full report and photos in your customer portal:"
        : "Reply to this email or call us if you have questions.",
      portalUrl || null,
      "",
      `— ${who}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}

function isError(value: unknown): value is { error: string } {
  return Boolean(value && typeof value === "object" && "error" in value);
}

function parsePortalInvite(raw: Record<string, unknown>): PortalInviteFields | { error: string } {
  const portalUrl = asRequiredUrl(raw.portalUrl, "portalUrl");
  if (isError(portalUrl)) return portalUrl;
  const customerName = asOptionalString(raw.customerName, MAX.name);
  const businessName = asOptionalString(raw.businessName, MAX.business);
  if (raw.customerName !== undefined && raw.customerName !== null && raw.customerName !== "" && !customerName) {
    return { error: "Invalid customerName" };
  }
  if (raw.businessName !== undefined && raw.businessName !== null && raw.businessName !== "" && !businessName) {
    return { error: "Invalid businessName" };
  }
  return { portalUrl, customerName, businessName };
}

function parseTeamInvite(raw: Record<string, unknown>): TeamInviteFields | { error: string } {
  const inviteUrl = asRequiredUrl(raw.inviteUrl, "inviteUrl");
  if (isError(inviteUrl)) return inviteUrl;
  const inviteeName = asOptionalString(raw.inviteeName, MAX.name);
  const orgName = asOptionalString(raw.orgName, MAX.business);
  if (raw.inviteeName !== undefined && raw.inviteeName !== null && raw.inviteeName !== "" && !inviteeName) {
    return { error: "Invalid inviteeName" };
  }
  if (raw.orgName !== undefined && raw.orgName !== null && raw.orgName !== "" && !orgName) {
    return { error: "Invalid orgName" };
  }
  return { inviteUrl, inviteeName, orgName };
}

function parseVisitReminder(raw: Record<string, unknown>): VisitReminderFields | { error: string } {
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
    const n = asFiniteNumber(raw.etaMinutes, "etaMinutes", { min: 0, max: 24 * 60 });
    if (isError(n)) return n;
    etaMinutes = n;
  }
  let minutesLate: number | undefined;
  if (raw.minutesLate !== undefined && raw.minutesLate !== null) {
    const n = asFiniteNumber(raw.minutesLate, "minutesLate", { min: 0, max: 24 * 60 });
    if (isError(n)) return n;
    minutesLate = n;
  }
  if (variant === "late_update") {
    if (etaMinutes == null) return { error: "late_update requires etaMinutes" };
    if (minutesLate == null) return { error: "late_update requires minutesLate" };
  }
  return {
    variant,
    service,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
    address: asOptionalString(raw.address, MAX.address),
    etaMinutes,
    scheduledStart: asOptionalString(raw.scheduledStart, MAX.time),
    minutesLate,
  };
}

function parseMoneyPair(
  raw: Record<string, unknown>,
): { totalCents: number; balanceCents?: number } | { error: string } {
  const totalCents = asFiniteNumber(raw.totalCents, "totalCents", {
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  if (isError(totalCents)) return totalCents;
  let balanceCents: number | undefined;
  if (raw.balanceCents !== undefined && raw.balanceCents !== null) {
    const b = asFiniteNumber(raw.balanceCents, "balanceCents", {
      min: 0,
      max: 1_000_000_000,
      integer: true,
    });
    if (isError(b)) return b;
    balanceCents = b;
  }
  return { totalCents, balanceCents };
}

function parseInvoiceDue(raw: Record<string, unknown>): InvoiceDueFields | { error: string } {
  const invoiceNumber = asRequiredString(raw.invoiceNumber, MAX.invoiceNumber, "invoiceNumber");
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

function parseInvoiceSent(raw: Record<string, unknown>): InvoiceSentFields | { error: string } {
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

function parseInvoiceFollowup(
  raw: Record<string, unknown>,
): InvoiceFollowupFields | { error: string } {
  const base = parseInvoiceDue(raw);
  if (isError(base)) return base;
  const daysPastDue = asFiniteNumber(raw.daysPastDue, "daysPastDue", {
    min: 1,
    max: 3650,
    integer: true,
  });
  if (isError(daysPastDue)) return daysPastDue;
  const customSubject = asOptionalString(raw.customSubject, MAX.chaseSubject);
  const customBody = asOptionalString(raw.customBody, MAX.chaseBody);
  if (
    (customSubject && !customBody) ||
    (!customSubject && customBody)
  ) {
    return { error: "customSubject and customBody must both be set" };
  }
  if (customBody && /<\/?[a-z][\s\S]*>/i.test(customBody)) {
    return { error: "customBody must be plain text" };
  }
  return {
    ...base,
    daysPastDue,
    ...(customSubject && customBody ? { customSubject, customBody } : {}),
  };
}

function parseQuoteSent(raw: Record<string, unknown>): QuoteSentFields | { error: string } {
  const quoteNumber = asRequiredString(raw.quoteNumber, MAX.quoteNumber, "quoteNumber");
  if (isError(quoteNumber)) return quoteNumber;
  const title = asRequiredString(raw.title, MAX.title, "title");
  if (isError(title)) return title;
  const totalCents = asFiniteNumber(raw.totalCents, "totalCents", {
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  if (isError(totalCents)) return totalCents;
  let depositCents: number | undefined;
  if (raw.depositCents !== undefined && raw.depositCents !== null) {
    const d = asFiniteNumber(raw.depositCents, "depositCents", {
      min: 0,
      max: 1_000_000_000,
      integer: true,
    });
    if (isError(d)) return d;
    depositCents = d;
  }
  const portalUrl = asOptionalUrl(raw.portalUrl, "portalUrl");
  if (isError(portalUrl)) return portalUrl;
  const customerMessage = asOptionalString(raw.customerMessage, MAX.message);
  if (
    raw.customerMessage !== undefined &&
    raw.customerMessage !== null &&
    raw.customerMessage !== "" &&
    !customerMessage
  ) {
    return { error: "Invalid customerMessage" };
  }
  if (raw.hasOptionals !== undefined && typeof raw.hasOptionals !== "boolean") {
    return { error: "Invalid hasOptionals" };
  }
  if (raw.totalIsFrom !== undefined && typeof raw.totalIsFrom !== "boolean") {
    return { error: "Invalid totalIsFrom" };
  }
  return {
    quoteNumber,
    title,
    totalCents,
    totalIsFrom: raw.totalIsFrom === true,
    depositCents,
    hasOptionals: raw.hasOptionals === true,
    customerMessage,
    validUntil: asOptionalString(raw.validUntil, MAX.date),
    portalUrl,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
  };
}

function parseQuoteFollowup(
  raw: Record<string, unknown>,
): QuoteFollowupFields | { error: string } {
  const quoteNumber = asRequiredString(raw.quoteNumber, MAX.quoteNumber, "quoteNumber");
  if (isError(quoteNumber)) return quoteNumber;
  const title = asRequiredString(raw.title, MAX.title, "title");
  if (isError(title)) return title;
  const totalCents = asFiniteNumber(raw.totalCents, "totalCents", {
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  if (isError(totalCents)) return totalCents;
  if (raw.totalIsFrom !== undefined && typeof raw.totalIsFrom !== "boolean") {
    return { error: "Invalid totalIsFrom" };
  }
  const customSubject = asOptionalString(raw.customSubject, MAX.chaseSubject);
  const customBody = asOptionalString(raw.customBody, MAX.chaseBody);
  if (
    (customSubject && !customBody) ||
    (!customSubject && customBody)
  ) {
    return { error: "customSubject and customBody must both be set" };
  }
  if (customBody && /<\/?[a-z][\s\S]*>/i.test(customBody)) {
    return { error: "customBody must be plain text" };
  }
  return {
    quoteNumber,
    title,
    totalCents,
    totalIsFrom: raw.totalIsFrom === true,
    sentOn: asOptionalString(raw.sentOn, MAX.date),
    validUntilLapsed: asOptionalString(raw.validUntilLapsed, MAX.date),
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
    ...(customSubject && customBody ? { customSubject, customBody } : {}),
  };
}

function parseTimesheetNudge(
  raw: Record<string, unknown>,
): TimesheetNudgeFields | { error: string } {
  const memberName = asRequiredString(raw.memberName, MAX.name, "memberName");
  if (isError(memberName)) return memberName;
  const periodStart = asRequiredString(raw.periodStart, MAX.date, "periodStart");
  if (isError(periodStart)) return periodStart;
  const periodEnd = asRequiredString(raw.periodEnd, MAX.date, "periodEnd");
  if (isError(periodEnd)) return periodEnd;
  const entryCount = asFiniteNumber(raw.entryCount, "entryCount", {
    min: 1,
    max: 10_000,
    integer: true,
  });
  if (isError(entryCount)) return entryCount;
  const hours = asFiniteNumber(raw.hours, "hours", { min: 0, max: 10_000 });
  if (isError(hours)) return hours;
  return {
    memberName,
    periodStart,
    periodEnd,
    entryCount,
    hours,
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
  if (
    raw.includeBeforePhotos !== undefined &&
    typeof raw.includeBeforePhotos !== "boolean"
  ) {
    return { error: "Invalid includeBeforePhotos" };
  }
  let afterPhotoCount: number | undefined;
  if (raw.afterPhotoCount !== undefined && raw.afterPhotoCount !== null) {
    const n = asFiniteNumber(raw.afterPhotoCount, "afterPhotoCount", {
      min: 0,
      max: 200,
      integer: true,
    });
    if (isError(n)) return n;
    afterPhotoCount = n;
  }
  let beforePhotoCount: number | undefined;
  if (raw.beforePhotoCount !== undefined && raw.beforePhotoCount !== null) {
    const n = asFiniteNumber(raw.beforePhotoCount, "beforePhotoCount", {
      min: 0,
      max: 200,
      integer: true,
    });
    if (isError(n)) return n;
    beforePhotoCount = n;
  }
  return {
    service,
    reportNotes,
    date: asOptionalString(raw.date, MAX.date),
    afterPhotoCount,
    beforePhotoCount,
    includeBeforePhotos: raw.includeBeforePhotos === true,
    portalUrl,
    customerFirstName: asOptionalString(raw.customerFirstName, MAX.name),
    businessName: asOptionalString(raw.businessName, MAX.business),
  };
}

/**
 * Validate allowlisted fields for a kind and render the fixed template.
 * Callers must not send free-form subject/body to the email API.
 */
export function parseAndRenderNotifyEmail(input: {
  kind: NotifyEventKind;
  to: string;
  fields: unknown;
}): RenderedEmail | { error: string } {
  if (!input.fields || typeof input.fields !== "object" || Array.isArray(input.fields)) {
    return { error: "Missing template fields" };
  }
  const raw = input.fields as Record<string, unknown>;

  switch (input.kind) {
    case "portal_invite": {
      const fields = parsePortalInvite(raw);
      if (isError(fields)) return fields;
      return renderPortalInviteEmail(fields, input.to);
    }
    case "team_invite": {
      const fields = parseTeamInvite(raw);
      if (isError(fields)) return fields;
      return renderTeamInviteEmail(fields, input.to);
    }
    case "visit_reminder": {
      const fields = parseVisitReminder(raw);
      if (isError(fields)) return fields;
      return renderVisitReminderEmail(fields);
    }
    case "en_route": {
      const fields = parseEnRoute(raw);
      if (isError(fields)) return fields;
      return renderEnRouteEmail(fields);
    }
    case "invoice_due": {
      const fields = parseInvoiceDue(raw);
      if (isError(fields)) return fields;
      return renderInvoiceDueEmail(fields);
    }
    case "invoice_sent": {
      const fields = parseInvoiceSent(raw);
      if (isError(fields)) return fields;
      return renderInvoiceSentEmail(fields);
    }
    case "invoice_followup": {
      const fields = parseInvoiceFollowup(raw);
      if (isError(fields)) return fields;
      return renderInvoiceFollowupEmail(fields);
    }
    case "quote_sent": {
      const fields = parseQuoteSent(raw);
      if (isError(fields)) return fields;
      return renderQuoteSentEmail(fields);
    }
    case "quote_followup": {
      const fields = parseQuoteFollowup(raw);
      if (isError(fields)) return fields;
      return renderQuoteFollowupEmail(fields);
    }
    case "timesheet_nudge": {
      const fields = parseTimesheetNudge(raw);
      if (isError(fields)) return fields;
      return renderTimesheetNudgeEmail(fields);
    }
    case "service_report": {
      const fields = parseServiceReport(raw);
      if (isError(fields)) return fields;
      return renderServiceReportEmail(fields);
    }
    default:
      return { error: "Invalid notify kind" };
  }
}
