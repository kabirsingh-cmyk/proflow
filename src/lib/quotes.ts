/** Quotes — denser than ProBase: line items, send channels, convert-to-job. */

import {
  displayName,
  getCustomersSnapshot,
  siteAddress,
  type Customer,
} from "@/lib/customers";
import {
  formatMoney,
  formatTaxRate,
  moneyInputValue,
  parseMoneyInput,
  parseTaxPercentInput,
  taxPercentInputValue,
} from "@/lib/invoices";
import {
  SITE_COORDS,
  emptyJob,
  sortOrderForStartTime,
  upsertJob,
  type Job,
} from "@/lib/schedule";
import { getSettingsSnapshot } from "@/lib/settings";

export type QuoteStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "declined"
  | "expired"
  | "void";

export type QuoteSendChannel = "sms" | "email";

export type QuoteService = {
  id: string;
  name: string;
  description: string;
  quantity: number;
  /** Unit price in cents. */
  unitCents: number;
  /** Optional schedule / visit note (denser than ProBase empty services). */
  scheduleNote: string;
};

export type QuoteActivity = {
  id: string;
  at: string;
  label: string;
};

export type Quote = {
  id: string;
  number: number;
  customerId: string;
  siteId: string;
  status: QuoteStatus;
  title: string;
  services: QuoteService[];
  /** Message shown to the customer on the quote. */
  customerMessage: string;
  /** Internal notes — not sent. */
  privateNotes: string;
  /** Snapshot of workspace quote terms at create (editable per quote). */
  terms: string;
  /** ISO date YYYY-MM-DD — validity window (denser than ProBase). */
  validUntil: string | null;
  /** Optional deposit request in cents. */
  depositCents: number;
  /** Tax rate in basis points (875 = 8.75%). */
  taxRateBps: number;
  /** Last send channel stub (SMS vs email). */
  sentVia: QuoteSendChannel | null;
  /** Job created from Convert to job (when set). */
  convertedJobId: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  activity: QuoteActivity[];
  createdAt: string;
  updatedAt: string;
};

export type QuotesState = {
  quotes: Quote[];
  updatedAt: string | null;
};

export const QUOTES_STORAGE_KEY = "proflow.quotes.v1";
export const QUOTES_CHANGE_EVENT = "proflow-quotes-change";

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
  void: "Void",
};

export const QUOTE_SEND_LABELS: Record<QuoteSendChannel, string> = {
  sms: "SMS",
  email: "Email",
};

function id(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createQuoteId(): string {
  return id("quo");
}

export function createServiceId(): string {
  return id("svc");
}

export function createActivityId(): string {
  return id("act");
}

export function emptyService(partial?: Partial<QuoteService>): QuoteService {
  return {
    id: createServiceId(),
    name: "",
    description: "",
    quantity: 1,
    unitCents: 0,
    scheduleNote: "",
    ...partial,
  };
}

export function todayIsoDate(timeZone = "America/Los_Angeles"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatQuoteNumber(number: number): string {
  return `Q-${String(number).padStart(4, "0")}`;
}

export function formatQuoteDate(isoDate: string): string {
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

export function formatActivityAt(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function serviceSubtotalCents(service: QuoteService): number {
  const qty = Number.isFinite(service.quantity) ? service.quantity : 0;
  const unit = Number.isFinite(service.unitCents) ? service.unitCents : 0;
  return Math.round(qty * unit);
}

export function quoteSubtotalCents(quote: Pick<Quote, "services">): number {
  return quote.services.reduce(
    (sum, service) => sum + serviceSubtotalCents(service),
    0,
  );
}

export function quoteTaxCents(
  quote: Pick<Quote, "services" | "taxRateBps">,
): number {
  const subtotal = quoteSubtotalCents(quote);
  const bps = Number.isFinite(quote.taxRateBps) ? quote.taxRateBps : 0;
  return Math.round((subtotal * bps) / 10000);
}

export function quoteTotalCents(
  quote: Pick<Quote, "services" | "taxRateBps">,
): number {
  return quoteSubtotalCents(quote) + quoteTaxCents(quote);
}

export function statusLabel(status: QuoteStatus): string {
  return QUOTE_STATUS_LABELS[status] ?? status;
}

/** Promote past-valid unpaid quotes to expired for list/detail. */
export function effectiveStatus(
  quote: Quote,
  today = todayIsoDate(),
): QuoteStatus {
  if (
    quote.status === "draft" ||
    quote.status === "accepted" ||
    quote.status === "declined" ||
    quote.status === "void" ||
    quote.status === "expired"
  ) {
    return quote.status;
  }
  if (quote.status === "sent" && quote.validUntil && quote.validUntil < today) {
    return "expired";
  }
  return quote.status;
}

function activity(
  label: string,
  at = new Date().toISOString(),
): QuoteActivity {
  return { id: createActivityId(), at, label };
}

const seedAt = "2026-12-02T19:20:00.000Z";
const seedTerms =
  "This quote is valid for 30 days. Work begins after written acceptance. Customer is responsible for site access and any required permits unless otherwise noted.";

export const DEFAULT_QUOTES: Quote[] = [
  {
    id: "quo-chen-draft",
    number: 1042,
    customerId: "cus-chen",
    siteId: "site-chen-1",
    status: "draft",
    title: "New quote",
    services: [],
    customerMessage: "",
    privateNotes: "Exterior refresh — waiting on scope photos from assessment.",
    terms: seedTerms,
    validUntil: "2027-01-01",
    depositCents: 0,
    taxRateBps: 875,
    sentVia: null,
    convertedJobId: null,
    sentAt: null,
    acceptedAt: null,
    declinedAt: null,
    activity: [activity("Created", seedAt)],
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "quo-nguyen-sent",
    number: 1041,
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    status: "sent",
    title: "Facade & roof edge refresh",
    services: [
      emptyService({
        id: "svc-nguyen-1",
        name: "Exterior facade prep & paint",
        description: "Prep, prime, and two coats — street-facing walls.",
        quantity: 1,
        unitCents: 420000,
        scheduleNote: "3-day window · crew of 2",
      }),
      emptyService({
        id: "svc-nguyen-2",
        name: "Roof edge seal & gutter touch-up",
        description: "Seal flashing, clean gutters, touch-up paint.",
        quantity: 1,
        unitCents: 185000,
        scheduleNote: "Same trip as facade day 2",
      }),
    ],
    customerMessage:
      "Happy to lock this in for the first clear week in January — deposit holds the crew.",
    privateNotes: "Maya wants morning starts only.",
    terms: seedTerms,
    validUntil: "2026-12-31",
    depositCents: 75000,
    taxRateBps: 925,
    sentVia: "email",
    convertedJobId: null,
    sentAt: "2026-11-28T18:30:00.000Z",
    acceptedAt: null,
    declinedAt: null,
    activity: [
      activity("Created", "2026-11-28T17:00:00.000Z"),
      activity("Sent by email (stub)", "2026-11-28T18:30:00.000Z"),
    ],
    createdAt: "2026-11-28T17:00:00.000Z",
    updatedAt: "2026-11-28T18:30:00.000Z",
  },
  {
    id: "quo-ortiz-accepted",
    number: 1040,
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    status: "accepted",
    title: "Broadway frontage refresh",
    services: [
      emptyService({
        id: "svc-ortiz-1",
        name: "Frontage deep clean + plant refresh",
        description: "Pressure wash storefront, replace seasonal planters.",
        quantity: 1,
        unitCents: 96000,
        scheduleNote: "Before holiday open hours",
      }),
    ],
    customerMessage: "Thanks Diego — we can start the week of the 8th.",
    privateNotes: "Convert to job once PO lands.",
    terms: seedTerms,
    validUntil: "2026-12-15",
    depositCents: 25000,
    taxRateBps: 1025,
    sentVia: "sms",
    convertedJobId: null,
    sentAt: "2026-11-22T16:00:00.000Z",
    acceptedAt: "2026-11-24T14:10:00.000Z",
    declinedAt: null,
    activity: [
      activity("Created", "2026-11-22T15:00:00.000Z"),
      activity("Sent by SMS (stub)", "2026-11-22T16:00:00.000Z"),
      activity("Accepted", "2026-11-24T14:10:00.000Z"),
    ],
    createdAt: "2026-11-22T15:00:00.000Z",
    updatedAt: "2026-11-24T14:10:00.000Z",
  },
];

const SERVER_SNAPSHOT: QuotesState = {
  quotes: DEFAULT_QUOTES,
  updatedAt: null,
};

let cachedRaw: string | null | undefined;
let cachedState: QuotesState = SERVER_SNAPSHOT;

function migrateService(raw: Record<string, unknown>): QuoteService {
  return {
    id: typeof raw.id === "string" ? raw.id : createServiceId(),
    name: typeof raw.name === "string" ? raw.name : "",
    description: typeof raw.description === "string" ? raw.description : "",
    quantity: typeof raw.quantity === "number" ? raw.quantity : 1,
    unitCents: typeof raw.unitCents === "number" ? raw.unitCents : 0,
    scheduleNote:
      typeof raw.scheduleNote === "string" ? raw.scheduleNote : "",
  };
}

function migrateActivity(raw: Record<string, unknown>): QuoteActivity {
  return {
    id: typeof raw.id === "string" ? raw.id : createActivityId(),
    at: typeof raw.at === "string" ? raw.at : new Date().toISOString(),
    label: typeof raw.label === "string" ? raw.label : "Updated",
  };
}

function migrateQuote(raw: Record<string, unknown>): Quote {
  const statusRaw = raw.status;
  const status: QuoteStatus =
    statusRaw === "draft" ||
    statusRaw === "sent" ||
    statusRaw === "accepted" ||
    statusRaw === "declined" ||
    statusRaw === "expired" ||
    statusRaw === "void"
      ? statusRaw
      : "draft";

  const servicesRaw = (raw.services ?? []) as Record<string, unknown>[];
  const activityRaw = (raw.activity ?? []) as Record<string, unknown>[];

  return {
    id: typeof raw.id === "string" ? raw.id : createQuoteId(),
    number: typeof raw.number === "number" ? raw.number : 1,
    customerId: typeof raw.customerId === "string" ? raw.customerId : "",
    siteId: typeof raw.siteId === "string" ? raw.siteId : "",
    status,
    title: typeof raw.title === "string" ? raw.title : "New quote",
    services: servicesRaw.map(migrateService),
    customerMessage:
      typeof raw.customerMessage === "string" ? raw.customerMessage : "",
    privateNotes:
      typeof raw.privateNotes === "string" ? raw.privateNotes : "",
    terms: typeof raw.terms === "string" ? raw.terms : seedTerms,
    validUntil: typeof raw.validUntil === "string" ? raw.validUntil : null,
    depositCents: typeof raw.depositCents === "number" ? raw.depositCents : 0,
    taxRateBps: typeof raw.taxRateBps === "number" ? raw.taxRateBps : 875,
    sentVia:
      raw.sentVia === "sms" || raw.sentVia === "email" ? raw.sentVia : null,
    convertedJobId:
      typeof raw.convertedJobId === "string" ? raw.convertedJobId : null,
    sentAt: typeof raw.sentAt === "string" ? raw.sentAt : null,
    acceptedAt: typeof raw.acceptedAt === "string" ? raw.acceptedAt : null,
    declinedAt: typeof raw.declinedAt === "string" ? raw.declinedAt : null,
    activity:
      activityRaw.length > 0
        ? activityRaw.map(migrateActivity)
        : [activity("Created")],
    createdAt:
      typeof raw.createdAt === "string"
        ? raw.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : new Date().toISOString(),
  };
}

function parseState(raw: string | null): QuotesState {
  if (!raw) {
    return { quotes: DEFAULT_QUOTES, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<QuotesState> & {
      quotes?: Record<string, unknown>[];
    };
    return {
      quotes: parsed.quotes?.map(migrateQuote) ?? DEFAULT_QUOTES,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return { quotes: DEFAULT_QUOTES, updatedAt: null };
  }
}

export function getQuotesSnapshot(): QuotesState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const raw = window.localStorage.getItem(QUOTES_STORAGE_KEY);
  if (raw === cachedRaw) return cachedState;
  cachedRaw = raw;
  cachedState = parseState(raw);
  return cachedState;
}

export function getServerQuotesSnapshot(): QuotesState {
  return SERVER_SNAPSHOT;
}

export function subscribeQuotes(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handle = () => onStoreChange();
  window.addEventListener("storage", handle);
  window.addEventListener(QUOTES_CHANGE_EVENT, handle);
  return () => {
    window.removeEventListener("storage", handle);
    window.removeEventListener(QUOTES_CHANGE_EVENT, handle);
  };
}

function writeState(quotes: Quote[]): QuotesState {
  const next: QuotesState = {
    quotes,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(QUOTES_STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedState = next;
    window.dispatchEvent(new Event(QUOTES_CHANGE_EVENT));
  }
  return next;
}

export function upsertQuote(quote: Quote): QuotesState {
  const { quotes } = getQuotesSnapshot();
  const index = quotes.findIndex((item) => item.id === quote.id);
  const next = [...quotes];
  if (index >= 0) next[index] = quote;
  else next.unshift(quote);
  return writeState(next);
}

export function removeQuote(quoteId: string): QuotesState {
  const { quotes } = getQuotesSnapshot();
  return writeState(quotes.filter((quote) => quote.id !== quoteId));
}

export function nextQuoteNumber(): number {
  const { quotes } = getQuotesSnapshot();
  const max = quotes.reduce((highest, quote) => Math.max(highest, quote.number), 1039);
  return max + 1;
}

export function emptyQuote(partial?: Partial<Quote>): Quote {
  const settings =
    typeof window !== "undefined" ? getSettingsSnapshot() : null;
  const now = new Date().toISOString();
  const today = todayIsoDate(settings?.timezone);

  return {
    id: createQuoteId(),
    number: nextQuoteNumber(),
    customerId: "",
    siteId: "",
    status: "draft",
    title: "New quote",
    services: [],
    customerMessage: "",
    privateNotes: "",
    terms: settings?.quoteTerms ?? seedTerms,
    validUntil: addDaysIso(today, 30),
    depositCents: 0,
    taxRateBps: 875,
    sentVia: null,
    convertedJobId: null,
    sentAt: null,
    acceptedAt: null,
    declinedAt: null,
    activity: [activity("Created", now)],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/** Create a draft quote for customer + site (chooser → editor handoff). */
export function createDraftQuote(input: {
  customerId: string;
  siteId: string;
}): Quote {
  const quote = emptyQuote({
    customerId: input.customerId,
    siteId: input.siteId,
  });
  upsertQuote(quote);
  return quote;
}

export function appendActivity(quote: Quote, label: string): Quote {
  const now = new Date().toISOString();
  return {
    ...quote,
    activity: [...quote.activity, activity(label, now)],
    updatedAt: now,
  };
}

export function markQuoteSent(
  quote: Quote,
  via: QuoteSendChannel = "email",
): Quote {
  const now = new Date().toISOString();
  return appendActivity(
    {
      ...quote,
      status: "sent",
      sentAt: quote.sentAt ?? now,
      sentVia: via,
      declinedAt: null,
      acceptedAt: null,
    },
    via === "sms" ? "Sent by SMS (stub)" : "Sent by email (stub)",
  );
}

/** Create a schedule job from an accepted quote and link it back. */
export function convertQuoteToJob(quote: Quote): { quote: Quote; job: Job } {
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === quote.customerId,
  );
  const site = customer?.sites.find((item) => item.id === quote.siteId);
  const serviceNames = quote.services
    .map((service) => service.name.trim())
    .filter(Boolean);
  const title =
    quote.title && quote.title !== "New quote"
      ? quote.title
      : serviceNames[0] || "Quoted work";
  const date = todayIsoDate();
  const startTime = "09:00";
  const coords = quote.siteId ? SITE_COORDS[quote.siteId] : undefined;
  const lineNotes = quote.services
    .map((service) => {
      const amount = formatMoney(serviceSubtotalCents(service));
      const note = service.scheduleNote ? ` · ${service.scheduleNote}` : "";
      return `${service.name || "Service"}: ${amount}${note}`;
    })
    .join("\n");

  const job = emptyJob({
    kind: "job",
    title,
    service: serviceNames[0] || "Quoted service",
    customerId: quote.customerId || null,
    siteId: quote.siteId || null,
    address: site ? siteAddress(site) : "",
    accessNotes: site?.accessNotes || "",
    date,
    startTime,
    durationMinutes: Math.max(60, quote.services.length * 60),
    priceCents: quoteTotalCents(quote),
    notes: quote.customerMessage,
    internalNotes: [
      quote.privateNotes,
      `From ${formatQuoteNumber(quote.number)}`,
      lineNotes,
    ]
      .filter(Boolean)
      .join("\n"),
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    sortOrder: sortOrderForStartTime(date, startTime),
  });
  upsertJob(job);

  const next = appendActivity(
    {
      ...quote,
      convertedJobId: job.id,
    },
    `Converted to job`,
  );
  upsertQuote(next);
  return { quote: next, job };
}

export function markQuoteAccepted(quote: Quote): Quote {
  const now = new Date().toISOString();
  return appendActivity(
    {
      ...quote,
      status: "accepted",
      acceptedAt: now,
      declinedAt: null,
    },
    "Accepted",
  );
}

export function markQuoteDeclined(quote: Quote): Quote {
  const now = new Date().toISOString();
  return appendActivity(
    {
      ...quote,
      status: "declined",
      declinedAt: now,
      acceptedAt: null,
    },
    "Declined",
  );
}

export function markQuoteVoid(quote: Quote): Quote {
  return appendActivity(
    {
      ...quote,
      status: "void",
      acceptedAt: null,
      declinedAt: null,
    },
    "Voided",
  );
}

export type QuoteStatusFilter =
  | "draft"
  | "sent"
  | "accepted"
  | "declined"
  | "expired"
  | "void"
  | "open";

export type QuoteSortKey = "newest" | "oldest" | "highest" | "lowest" | "number";

export function filterQuotes(
  quotes: Quote[],
  query: string,
  filters: QuoteStatusFilter[],
  sort: QuoteSortKey,
  customers: Customer[],
  today = todayIsoDate(),
): Quote[] {
  const customerById = new Map(
    customers.map((customer) => [customer.id, customer]),
  );
  const q = query.trim().toLowerCase();

  let list = quotes.filter((quote) => {
    const status = effectiveStatus(quote, today);
    const statusOk =
      filters.length === 0
        ? status !== "void"
        : filters.some((filter) => {
            if (filter === "open") {
              return status === "draft" || status === "sent";
            }
            return status === filter;
          });
    if (!statusOk) return false;
    if (!q) return true;

    const customer = customerById.get(quote.customerId);
    const site = customer?.sites.find((item) => item.id === quote.siteId);
    const haystack = [
      formatQuoteNumber(quote.number),
      String(quote.number),
      quote.title,
      customer ? displayName(customer) : "",
      customer?.companyName ?? "",
      customer?.email ?? "",
      site?.name ?? "",
      site?.line1 ?? "",
      quote.customerMessage,
      quote.privateNotes,
      ...quote.services.map((service) => `${service.name} ${service.description}`),
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });

  list = [...list].sort((a, b) => {
    switch (sort) {
      case "oldest":
        return a.createdAt.localeCompare(b.createdAt) || a.number - b.number;
      case "highest":
        return quoteTotalCents(b) - quoteTotalCents(a);
      case "lowest":
        return quoteTotalCents(a) - quoteTotalCents(b);
      case "number":
        return b.number - a.number;
      case "newest":
      default:
        return b.createdAt.localeCompare(a.createdAt) || b.number - a.number;
    }
  });

  return list;
}

export function quotePipelineSummary(quotes: Quote[], today = todayIsoDate()) {
  let openCents = 0;
  let draftCount = 0;
  let sentCount = 0;
  let acceptedCents = 0;

  for (const quote of quotes) {
    const status = effectiveStatus(quote, today);
    const total = quoteTotalCents(quote);
    if (status === "draft") {
      draftCount += 1;
      openCents += total;
    }
    if (status === "sent") {
      sentCount += 1;
      openCents += total;
    }
    if (status === "accepted") acceptedCents += total;
  }

  return { openCents, draftCount, sentCount, acceptedCents };
}

export {
  formatMoney,
  formatTaxRate,
  moneyInputValue,
  parseMoneyInput,
  parseTaxPercentInput,
  taxPercentInputValue,
};

/** First name helper for “Add a message for {name}”. */
export function customerFirstName(customer: Customer | null | undefined): string {
  if (!customer) return "customer";
  const name = displayName(customer).split("·")[0]?.trim() || "customer";
  return name.split(/\s+/)[0] || name;
}
