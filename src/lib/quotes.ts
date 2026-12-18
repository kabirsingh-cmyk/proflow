/** Quotes — denser than ProBase: line items, send channels, convert-to-job. */

import type { CustomFieldValues } from "@/lib/custom-fields";
import { migrateCustomFieldValues } from "@/lib/custom-fields";
import {
  displayName,
  getCustomersSnapshot,
  siteAddress,
  siteCoords,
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
import {
  pricedQuoteFeePackLines,
  type QuoteFeePackLine,
} from "@/lib/quote-fee-pack";
import type { JobBillingType } from "@/lib/price-book";


import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceDeleteQuote,
  workspaceUpsertQuote,
} from "@/lib/workspace/store";
import { createEntityId } from "@/lib/ids";
import {
  formatChangeOrderLabel,
  isChangeOrder,
  parseQuoteKind,
  type QuoteKind,
} from "@/lib/change-orders";
import {
  applyApprovalSelections as applyApprovalSelectionsCore,
  applyOfficeQuoteApproval as applyOfficeQuoteApprovalCore,
  parseQuoteApprovalMethod,
  parseQuoteApprovedVia,
  quoteApprovalActivityLabel,
  quoteApprovalTotalCents as quoteApprovalTotalCentsCore,
  quoteCanOfficeApprove as quoteCanOfficeApproveCore,
  type OfficeQuoteApprovalInput,
  type OfficeQuoteApprovalResult,
  type QuoteApprovalMethod,
  type QuoteApprovedVia,
} from "@/lib/quote-approval";

export {
  parseQuoteApprovalMethod,
  parseQuoteApprovedVia,
  quoteApprovalActivityLabel,
  type OfficeQuoteApprovalInput,
  type QuoteApprovalMethod,
  type QuoteApprovedVia,
};

export type QuoteStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "declined"
  | "expired"
  | "void";

export type QuoteSendChannel = "sms" | "email";

export const QUOTE_APPROVAL_METHODS: QuoteApprovalMethod[] = [
  "phone",
  "in_person",
  "email",
  "other",
];

export const QUOTE_APPROVAL_METHOD_LABELS: Record<QuoteApprovalMethod, string> = {
  phone: "Phone",
  in_person: "In person",
  email: "Email",
  other: "Other",
};

/** Good / better / best package on one quote (AI layer #4 / D6). */
export type QuoteTier = "good" | "better" | "best";

export const QUOTE_TIERS: QuoteTier[] = ["good", "better", "best"];

export const QUOTE_TIER_LABELS: Record<QuoteTier, string> = {
  good: "Good",
  better: "Better",
  best: "Best",
};

export type QuoteService = {
  id: string;
  name: string;
  description: string;
  quantity: number;
  /** Unit price in cents. */
  unitCents: number;
  /** Optional schedule / visit note (denser than ProBase empty services). */
  scheduleNote: string;
  /** When snapped from the price book. */
  priceBookItemId: string | null;
  /** labor | material | other — from book or default labor. */
  itemType: "labor" | "material" | "other";
  /**
   * Jobber-style optional / alternate line. Customer can include or exclude
   * on portal approve; required lines always stay.
   */
  optional: boolean;
  /**
   * Package tier when the quote is good/better/best. Shared / legacy lines
   * omit tier or use null (always included). Customer picks one on portal.
   */
  tier?: QuoteTier | null;
};

export type QuoteActivity = {
  id: string;
  at: string;
  label: string;
};

export type Quote = {
  id: string;
  number: number;
  /** Ordinary quote, or a change order on a job. Missing means quote. */
  kind?: QuoteKind;
  /** Job this change order belongs to. */
  jobId?: string | null;
  /** Original accepted quote. Null when the job never had a quote. */
  parentQuoteId?: string | null;
  /** Per-job sequence. 1 is CO-1. */
  changeOrderNumber?: number | null;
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
  /** Null when the quote is not accepted, or acceptance predates this record. */
  approvedVia: QuoteApprovedVia | null;
  /** Office user who recorded an on-behalf approval. */
  approvedByUserId: string | null;
  approvedMethod: QuoteApprovalMethod | null;
  /** Person who approved, as recorded by the office. */
  approvedByName: string | null;
  /** Office-only note. Never shown in the customer portal. */
  approvalNote: string | null;
  /** Office user who recorded the approval. Never shown in the customer portal. */
  recordedByName?: string | null;
  activity: QuoteActivity[];
  /** Shop-defined custom field values keyed by definition id. */
  customFieldValues?: CustomFieldValues;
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
  return createEntityId(prefix);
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
    priceBookItemId: null,
    itemType: "labor",
    optional: false,
    tier: null,
    ...partial,
  };
}

/**
 * Snapshot org fee pack lines onto a quote as normal editable services.
 * Skips $0-rate lines so a starter pack with blank rates cannot land on a customer quote.
 */
export function quoteServicesFromFeePack(
  lines: QuoteFeePackLine[],
): QuoteService[] {
  return pricedQuoteFeePackLines(lines).map((line) =>
    emptyService({
      id: createServiceId(),
      name: line.name,
      description: line.description,
      quantity: line.quantity,
      unitCents: line.unitCents,
      itemType: line.itemType,
      priceBookItemId: line.priceBookItemId,
    }),
  );
}

export function parseQuoteTier(raw: unknown): QuoteTier | null {
  return raw === "good" || raw === "better" || raw === "best" ? raw : null;
}

/** Signed dollars, so a change-order credit can be typed as -120. */
export function parseSignedMoneyInput(raw: string): number {
  const negative = /^\s*[-−]/.test(raw);
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return 0;
  const cents = Math.round(value * 100);
  return negative ? -cents : cents;
}

const EMPTY_APPROVAL = {
  approvedVia: null,
  approvedByUserId: null,
  approvedMethod: null,
  approvedByName: null,
  approvalNote: null,
} as const;

export function quoteHasTiers(quote: Pick<Quote, "services">): boolean {
  return quote.services.some((service) => service.tier != null);
}

/** Shared (null tier) + lines for the chosen package. */
export function servicesForTier(
  quote: Pick<Quote, "services">,
  tier: QuoteTier,
): QuoteService[] {
  return quote.services.filter(
    (service) => service.tier == null || service.tier === tier,
  );
}

export function quoteTierTotalCents(
  quote: Pick<Quote, "services" | "taxRateBps">,
  tier: QuoteTier,
): number {
  const scoped = { ...quote, services: servicesForTier(quote, tier) };
  return quoteTotalCents(scoped, "all");
}

/** Keep shared + selected tier lines (drops other packages). */
export function applyTierSelection(
  quote: Quote,
  tier: QuoteTier,
): Quote {
  const services = servicesForTier(quote, tier).map((service) => ({
    ...service,
    tier: null,
    optional: false,
  }));
  if (services.length === quote.services.length && !quoteHasTiers(quote)) {
    return quote;
  }
  return {
    ...quote,
    services,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Package + optional-line choices used by portal approve and office
 * "Approve for customer". Required lines always stay. Tier lines keep their
 * optional flag so an unchecked optional on the chosen package can drop.
 */
export function applyApprovalSelections(
  quote: Quote,
  opts: {
    selectedTier?: QuoteTier | null;
    selectedOptionalIds?: ReadonlySet<string>;
  },
): Quote {
  return applyApprovalSelectionsCore(quote, opts);
}

/** Total the customer (or office) is agreeing to for the current choices. */
export function quoteApprovalTotalCents(
  quote: Pick<Quote, "services" | "taxRateBps">,
  opts: {
    selectedTier?: QuoteTier | null;
    selectedOptionalIds: ReadonlySet<string>;
  },
): number {
  return quoteApprovalTotalCentsCore(quote, opts);
}

export function quoteCanOfficeApprove(quote: Quote): boolean {
  return quoteCanOfficeApproveCore(quote);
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

export function formatQuoteLabel(
  quote: Pick<Quote, "kind" | "number" | "changeOrderNumber" | "parentQuoteId">,
  parentNumber: number | null = null,
): string {
  if (!isChangeOrder(quote)) return formatQuoteNumber(quote.number);
  return formatChangeOrderLabel(quote, parentNumber);
}

export { isChangeOrder, parseQuoteKind };
export type { QuoteKind };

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

/** Required lines only (excludes Jobber-style optionals). */
export function quoteRequiredServices(
  quote: Pick<Quote, "services">,
): QuoteService[] {
  return quote.services.filter((service) => !service.optional);
}

export function quoteOptionalServices(
  quote: Pick<Quote, "services">,
): QuoteService[] {
  return quote.services.filter((service) => service.optional);
}

/**
 * The package a tiered quote is priced at before the customer picks: the
 * first tier present (Good, unless it was left out). Null when untiered.
 */
export function quoteBaseTier(
  quote: Pick<Quote, "services">,
): QuoteTier | null {
  return (
    QUOTE_TIERS.find((tier) =>
      quote.services.some((service) => service.tier === tier),
    ) ?? null
  );
}

/**
 * Lines that count toward a total.
 * - `all` (default): every line (office book total / “if all options”)
 * - `required`: base package only
 * - selectedIds: required + checked optionals (portal approve)
 * A tiered quote counts shared lines + its base tier only (“from $X”), never
 * every package added together.
 */
export function quoteActiveServices(
  quote: Pick<Quote, "services">,
  mode: "all" | "required" | ReadonlySet<string> = "all",
): QuoteService[] {
  const baseTier = quoteBaseTier(quote);
  const services = baseTier
    ? servicesForTier(quote, baseTier)
    : quote.services;
  if (mode === "all") return services;
  if (mode === "required") return services.filter((service) => !service.optional);
  return services.filter(
    (service) => !service.optional || mode.has(service.id),
  );
}

export function quoteSubtotalCents(
  quote: Pick<Quote, "services">,
  mode: "all" | "required" | ReadonlySet<string> = "all",
): number {
  return quoteActiveServices(quote, mode).reduce(
    (sum, service) => sum + serviceSubtotalCents(service),
    0,
  );
}

export function quoteTaxCents(
  quote: Pick<Quote, "services" | "taxRateBps">,
  mode: "all" | "required" | ReadonlySet<string> = "all",
): number {
  const subtotal = quoteSubtotalCents(quote, mode);
  const bps = Number.isFinite(quote.taxRateBps) ? quote.taxRateBps : 0;
  return Math.round((subtotal * bps) / 10000);
}

export function quoteTotalCents(
  quote: Pick<Quote, "services" | "taxRateBps">,
  mode: "all" | "required" | ReadonlySet<string> = "all",
): number {
  return quoteSubtotalCents(quote, mode) + quoteTaxCents(quote, mode);
}

/** Suggest deposit cents for a % of total (rounded to nearest dollar). */
export function depositCentsForPercent(
  totalCents: number,
  percent: number,
): number {
  if (!Number.isFinite(totalCents) || totalCents <= 0) return 0;
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round(((totalCents * percent) / 100) / 100) * 100;
}

/** Drop unselected optional lines when the customer approves. */
export function applyOptionalSelections(
  quote: Quote,
  selectedOptionalIds: ReadonlySet<string>,
): Quote {
  const services = quote.services.filter(
    (service) => !service.optional || selectedOptionalIds.has(service.id),
  );
  if (services.length === quote.services.length) return quote;
  return {
    ...quote,
    services,
    updatedAt: new Date().toISOString(),
  };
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
    privateNotes: "VAV rebalance — waiting on scope photos from assessment.",
    terms: seedTerms,
    validUntil: "2027-01-01",
    depositCents: 0,
    taxRateBps: 875,
    sentVia: null,
    convertedJobId: null,
    sentAt: null,
    acceptedAt: null,
    declinedAt: null,
    ...EMPTY_APPROVAL,
    activity: [activity("Created", seedAt)],
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "quo-chen-sent",
    number: 1043,
    customerId: "cus-chen",
    siteId: "site-chen-1",
    status: "sent",
    title: "RTU tune-up + belt / filter package",
    services: [
      emptyService({
        id: "svc-chen-sent-1",
        name: "Rooftop unit seasonal tune-up",
        description: "Filters, belts, electrical, refrigerant charge check, coil rinse.",
        quantity: 1,
        unitCents: 18500,
        scheduleNote: "Morning window before tenants open",
      }),
      emptyService({
        id: "svc-chen-sent-2",
        name: "RTU-2 belt + pulley replace",
        description: "Replace glazed belt + align pulley; verify amp draw.",
        quantity: 1,
        unitCents: 24000,
        scheduleNote: "Same visit if parts on truck",
      }),
    ],
    customerMessage:
      "Quote covers the seasonal tune-up plus the RTU-2 belt work we flagged on the last visit.",
    privateNotes: "Portal demo — approve then follow invoice next step.",
    terms: seedTerms,
    validUntil: "2027-01-15",
    depositCents: 0,
    taxRateBps: 875,
    sentVia: "email",
    convertedJobId: null,
    sentAt: "2026-12-05T17:00:00.000Z",
    acceptedAt: null,
    declinedAt: null,
    ...EMPTY_APPROVAL,
    activity: [
      activity("Created", "2026-12-05T16:20:00.000Z"),
      activity("Sent by email (stub)", "2026-12-05T17:00:00.000Z"),
    ],
    createdAt: "2026-12-05T16:20:00.000Z",
    updatedAt: "2026-12-05T17:00:00.000Z",
  },
  {
    id: "quo-chen-tiered",
    number: 1044,
    customerId: "cus-chen",
    siteId: "site-chen-1",
    status: "sent",
    title: "Harborview RTU Good / Better / Best",
    services: [
      emptyService({
        id: "svc-chen-tier-shared",
        name: "Rooftop diagnostic",
        description: "Confirm charge, amp draw, and economizer before the package work.",
        quantity: 1,
        unitCents: 9500,
      }),
      emptyService({
        id: "svc-chen-tier-good",
        name: "Good: filter and belt service",
        description: "Replace filters and the glazed RTU-2 belt.",
        quantity: 1,
        unitCents: 18500,
        tier: "good",
      }),
      emptyService({
        id: "svc-chen-tier-better",
        name: "Better: coil clean and belt package",
        description: "Good package plus condenser coil clean.",
        quantity: 1,
        unitCents: 28500,
        tier: "better",
      }),
      emptyService({
        id: "svc-chen-tier-better-opt",
        name: "Coil coat (optional)",
        description: "Protective coat after the Better coil clean.",
        quantity: 1,
        unitCents: 6500,
        tier: "better",
        optional: true,
      }),
      emptyService({
        id: "svc-chen-tier-best",
        name: "Best: coil, belt, and economizer rebuild",
        description: "Better package plus economizer actuator and linkage.",
        quantity: 1,
        unitCents: 42000,
        tier: "best",
      }),
    ],
    customerMessage:
      "Pick Good, Better, or Best. Coil coat is optional on Better.",
    privateNotes: "Office approval demo — phone yes, Better, drop coil coat.",
    terms: seedTerms,
    validUntil: "2027-01-20",
    depositCents: 0,
    taxRateBps: 0,
    sentVia: "email",
    convertedJobId: null,
    sentAt: "2026-12-08T17:00:00.000Z",
    acceptedAt: null,
    declinedAt: null,
    ...EMPTY_APPROVAL,
    activity: [
      activity("Created", "2026-12-08T16:20:00.000Z"),
      activity("Sent by email (stub)", "2026-12-08T17:00:00.000Z"),
    ],
    createdAt: "2026-12-08T16:20:00.000Z",
    updatedAt: "2026-12-08T17:00:00.000Z",
  },
  {
    id: "quo-nguyen-sent",
    number: 1041,
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    status: "sent",
    title: "VAV rebalance + OR pressurization review",
    services: [
      emptyService({
        id: "svc-nguyen-1",
        name: "Campus VAV rebalance",
        description: "TAB readings, box recalibration, and zone temperature verification.",
        quantity: 1,
        unitCents: 420000,
        scheduleNote: "3-day window · crew of 2 · after clinic hours",
      }),
      emptyService({
        id: "svc-nguyen-2",
        name: "OR suite pressurization review",
        description: "Differential pressure map, door sweeps, AHU setpoint audit.",
        quantity: 1,
        unitCents: 185000,
        scheduleNote: "Same trip as rebalance day 2",
      }),
      emptyService({
        id: "svc-nguyen-opt",
        name: "After-hours premium (optional)",
        description: "Weeknight starts after clinic close — skip if daytime access works.",
        quantity: 1,
        unitCents: 45000,
        scheduleNote: "Optional add-on",
        optional: true,
      }),
    ],
    customerMessage:
      "Happy to lock this in for the first clear week in January — deposit holds the crew. After-hours premium is optional.",
    privateNotes: "Linh wants after-hours starts only around OR wing.",
    terms: seedTerms,
    validUntil: "2026-12-31",
    depositCents: 75000,
    taxRateBps: 925,
    sentVia: "email",
    convertedJobId: null,
    sentAt: "2026-11-28T18:30:00.000Z",
    acceptedAt: null,
    declinedAt: null,
    ...EMPTY_APPROVAL,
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
    title: "Broadway RTU coil clean package",
    services: [
      emptyService({
        id: "svc-ortiz-1",
        name: "Packaged RTU coil clean + filter change",
        description: "Foam-clean condenser/evap coils, replace filters, verify economizer.",
        quantity: 1,
        unitCents: 96000,
        scheduleNote: "Before holiday open hours · roof access",
      }),
    ],
    customerMessage: "Thanks Diego — we can start the week of the 8th.",
    privateNotes: "Portal demo — accepted quote linked to billed job/invoice.",
    terms: seedTerms,
    validUntil: "2026-12-15",
    depositCents: 25000,
    taxRateBps: 1025,
    sentVia: "sms",
    convertedJobId: "job-muse-tue-a",
    sentAt: "2026-11-22T16:00:00.000Z",
    acceptedAt: "2026-11-24T14:10:00.000Z",
    declinedAt: null,
    ...EMPTY_APPROVAL,
    activity: [
      activity("Created", "2026-11-22T15:00:00.000Z"),
      activity("Sent by SMS (stub)", "2026-11-22T16:00:00.000Z"),
      activity("Accepted", "2026-11-24T14:10:00.000Z"),
      activity("Converted to job", "2026-11-25T15:00:00.000Z"),
    ],
    createdAt: "2026-11-22T15:00:00.000Z",
    updatedAt: "2026-11-25T15:00:00.000Z",
  },
];

const SERVER_SNAPSHOT: QuotesState = {
  quotes: DEFAULT_QUOTES,
  updatedAt: null,
};

function migrateService(raw: Record<string, unknown>): QuoteService {
  const itemType =
    raw.itemType === "material" || raw.itemType === "other"
      ? raw.itemType
      : "labor";
  return {
    id: typeof raw.id === "string" ? raw.id : createServiceId(),
    name: typeof raw.name === "string" ? raw.name : "",
    description: typeof raw.description === "string" ? raw.description : "",
    quantity: typeof raw.quantity === "number" ? raw.quantity : 1,
    unitCents: typeof raw.unitCents === "number" ? raw.unitCents : 0,
    scheduleNote:
      typeof raw.scheduleNote === "string" ? raw.scheduleNote : "",
    priceBookItemId:
      typeof raw.priceBookItemId === "string" ? raw.priceBookItemId : null,
    itemType,
    optional: raw.optional === true,
    tier: parseQuoteTier(raw.tier),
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
    kind: parseQuoteKind(raw.kind),
    jobId: typeof raw.jobId === "string" ? raw.jobId : null,
    parentQuoteId:
      typeof raw.parentQuoteId === "string" ? raw.parentQuoteId : null,
    changeOrderNumber:
      typeof raw.changeOrderNumber === "number" ? raw.changeOrderNumber : null,
    convertedJobId:
      typeof raw.convertedJobId === "string" ? raw.convertedJobId : null,
    sentAt: typeof raw.sentAt === "string" ? raw.sentAt : null,
    acceptedAt: typeof raw.acceptedAt === "string" ? raw.acceptedAt : null,
    declinedAt: typeof raw.declinedAt === "string" ? raw.declinedAt : null,
    approvedVia: parseQuoteApprovedVia(raw.approvedVia),
    approvedByUserId:
      typeof raw.approvedByUserId === "string" ? raw.approvedByUserId : null,
    approvedMethod: parseQuoteApprovalMethod(raw.approvedMethod),
    approvedByName:
      typeof raw.approvedByName === "string" ? raw.approvedByName : null,
    approvalNote: typeof raw.approvalNote === "string" ? raw.approvalNote : null,
    recordedByName:
      typeof raw.recordedByName === "string" ? raw.recordedByName : null,
    activity:
      activityRaw.length > 0
        ? activityRaw.map(migrateActivity)
        : [activity("Created")],
    customFieldValues: migrateCustomFieldValues(raw.customFieldValues),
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

let cachedQuotesSnapshot: QuotesState | null = null;
let cachedQuotesUpdatedAt: string | null = null;
let cachedQuotesRef: Quote[] | null = null;

export function getQuotesSnapshot(): QuotesState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const ws = getWorkspaceState();
  if (ws.ready) {
    if (
      cachedQuotesSnapshot &&
      cachedQuotesUpdatedAt === ws.updatedAt &&
      cachedQuotesRef === ws.quotes
    ) {
      return cachedQuotesSnapshot;
    }
    cachedQuotesUpdatedAt = ws.updatedAt;
    cachedQuotesRef = ws.quotes;
    cachedQuotesSnapshot = { quotes: ws.quotes, updatedAt: ws.updatedAt };
    return cachedQuotesSnapshot;
  }
  return SERVER_SNAPSHOT;
}

export function getServerQuotesSnapshot(): QuotesState {
  return SERVER_SNAPSHOT;
}

export function subscribeQuotes(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

function writeState(quotes: Quote[]): QuotesState {
  for (const quote of quotes) {
    workspaceUpsertQuote(quote);
  }
  return getQuotesSnapshot();
}

export function upsertQuote(quote: Quote): QuotesState {
  workspaceUpsertQuote(quote);
  return getQuotesSnapshot();
}

export function removeQuote(quoteId: string): QuotesState {
  workspaceDeleteQuote(quoteId);
  return getQuotesSnapshot();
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
    kind: "quote",
    jobId: null,
    parentQuoteId: null,
    changeOrderNumber: null,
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
    ...EMPTY_APPROVAL,
    activity: [activity("Created", now)],
    customFieldValues: {},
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
  void import("@/lib/flow").then(({ flowEmitQuoteCreated }) =>
    flowEmitQuoteCreated(quote),
  );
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
  opts?: { live?: boolean; to?: string | null },
): Quote {
  const now = new Date().toISOString();
  const target = opts?.to?.trim();
  const live = Boolean(opts?.live);
  const label =
    via === "sms"
      ? live
        ? target
          ? `Sent by SMS → ${target}`
          : "Sent by SMS"
        : target
          ? `SMS not sent → ${target}`
          : "SMS not sent"
      : live
        ? target
          ? `Sent by email → ${target}`
          : "Sent by email"
        : target
          ? `Email stub → ${target}`
          : "Sent by email (stub)";
  const next = appendActivity(
    {
      ...quote,
      status: "sent",
      sentAt: quote.sentAt ?? now,
      sentVia: via,
      declinedAt: null,
      acceptedAt: null,
      ...EMPTY_APPROVAL,
    },
    label,
  );
  void import("@/lib/flow").then(({ flowEmitQuoteStatus }) =>
    flowEmitQuoteStatus(next, "quote.sent"),
  );
  return next;
}

/**
 * Create a schedule job from an accepted quote and link it back.
 * A quote still holding good/better/best packages needs `tier`: only that
 * package's lines (plus shared lines) go to the job, and the quote keeps them.
 */
export function convertQuoteToJob(
  original: Quote,
  opts?: { billingType?: JobBillingType; tier?: QuoteTier },
): { quote: Quote; job: Job } {
  if (quoteHasTiers(original) && !opts?.tier) {
    throw new Error("Pick a package before converting a tiered quote");
  }
  const quote = opts?.tier ? applyTierSelection(original, opts.tier) : original;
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
  const coords = site
    ? siteCoords(site, SITE_COORDS)
    : quote.siteId
      ? SITE_COORDS[quote.siteId]
      : undefined;
  const lineNotes = quote.services
    .map((service) => {
      const amount = formatMoney(serviceSubtotalCents(service));
      const note = service.scheduleNote ? ` · ${service.scheduleNote}` : "";
      return `${service.name || "Service"}: ${amount}${note}`;
    })
    .join("\n");

  const fromBook = quote.services.filter((service) => service.priceBookItemId);
  const billingType =
    opts?.billingType ??
    (fromBook.length > 0 ? "flat_rate" : "time_and_materials");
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
    billingType,
    priceBookLines: quote.services
      .filter((service) => service.name.trim() || service.unitCents)
      .map((service) => ({
        id: `pbl-${service.id}`,
        priceBookItemId: service.priceBookItemId || "",
        name: service.name || "Service",
        description: service.description,
        quantity: service.quantity,
        unitCents: service.unitCents,
        itemType: service.itemType || "labor",
      })),
    notes: quote.customerMessage,
    internalNotes: [
      quote.privateNotes,
      `From ${formatQuoteNumber(quote.number)}`,
      `Billing: ${billingType === "flat_rate" ? "flat rate" : "time & materials"}`,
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
    `Converted to job (${opts?.tier && quoteHasTiers(original) ? `${QUOTE_TIER_LABELS[opts.tier]}, ` : ""}${billingType === "flat_rate" ? "flat rate" : "T&M"})`,
  );
  upsertQuote(next);
  return { quote: next, job };
}

export function markQuoteAccepted(
  quote: Quote,
  approval?: {
    approvedVia?: QuoteApprovedVia | null;
    approvedByUserId?: string | null;
    approvedMethod?: QuoteApprovalMethod | null;
    approvedByName?: string | null;
    approvalNote?: string | null;
    activityLabel?: string;
  },
): Quote {
  const now = new Date().toISOString();
  const next = appendActivity(
    {
      ...quote,
      status: "accepted",
      acceptedAt: now,
      declinedAt: null,
      approvedVia: approval?.approvedVia ?? quote.approvedVia ?? null,
      approvedByUserId:
        approval?.approvedByUserId ?? quote.approvedByUserId ?? null,
      approvedMethod: approval?.approvedMethod ?? quote.approvedMethod ?? null,
      approvedByName: approval?.approvedByName ?? quote.approvedByName ?? null,
      approvalNote: approval?.approvalNote ?? quote.approvalNote ?? null,
    },
    approval?.activityLabel ?? "Accepted",
  );
  void import("@/lib/flow").then(({ flowEmitQuoteStatus }) =>
    flowEmitQuoteStatus(next, "quote.accepted"),
  );
  return next;
}

/**
 * Apply an office "Approve for customer" decision. Used by the server route
 * and by local preview when no workspace is signed in.
 */
export function applyOfficeQuoteApproval(
  quote: Quote,
  input: OfficeQuoteApprovalInput,
): OfficeQuoteApprovalResult<Quote> {
  const result = applyOfficeQuoteApprovalCore(quote, input);
  if (result.ok) {
    void import("@/lib/flow").then(({ flowEmitQuoteStatus }) =>
      flowEmitQuoteStatus(result.quote, "quote.accepted"),
    );
  }
  return result;
}

export function markQuoteDeclined(quote: Quote): Quote {
  const now = new Date().toISOString();
  const next = appendActivity(
    {
      ...quote,
      status: "declined",
      declinedAt: now,
      acceptedAt: null,
      ...EMPTY_APPROVAL,
    },
    "Declined",
  );
  void import("@/lib/flow").then(({ flowEmitQuoteStatus }) =>
    flowEmitQuoteStatus(next, "quote.declined"),
  );
  return next;
}

export function markQuoteVoid(quote: Quote): Quote {
  const next = appendActivity(
    {
      ...quote,
      status: "void",
      acceptedAt: null,
      declinedAt: null,
      ...EMPTY_APPROVAL,
    },
    "Voided",
  );
  void import("@/lib/flow").then(({ flowEmitQuoteStatus }) =>
    flowEmitQuoteStatus(next, "quote.voided"),
  );
  return next;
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
      formatQuoteLabel(quote),
      formatQuoteNumber(quote.number),
      String(quote.number),
      quote.changeOrderNumber ? `CO-${quote.changeOrderNumber}` : "",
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
    if (isChangeOrder(quote)) continue;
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
