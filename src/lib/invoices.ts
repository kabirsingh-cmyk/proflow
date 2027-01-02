import {
  displayName,
  getCustomersSnapshot,
  type Customer,
} from "@/lib/customers";
import {
  formatOnSiteClock,
  getJob,
  upsertJob,
  type Job,
  type JobVisit,
} from "@/lib/schedule";
import {
  getSettingsSnapshot,
  saveSettings,
  type PaymentTerms,
} from "@/lib/settings";

import { changeOrderSubtotalCents, changeOrderTotalCents, isChangeOrder } from "@/lib/change-orders";
import { balanceAfterCredits } from "@/lib/credit-memo-math";
import { customerInvoiceTerms } from "@/lib/customer-profile";
import { invoiceRevenueCents as revenueCentsFromLines } from "@/lib/retention";
import {
  billedJobItemsForJob,
  billedJobItemsOf,
  liveInvoiceForJob,
  partsInvoiceIdPrefix,
} from "@/lib/invoice-job-reuse";
import { loadUnbilledPartLines, missingPartsReason } from "@/lib/job-parts-billing";
import { quoteFromRow } from "@/lib/workspace/mappers";
import type { Quote } from "@/lib/quotes";
import {
  getWorkspaceState,
  subscribeWorkspace,
  loadCustomerInvoicesForBalance,
  loadInvoicesForJob,
  loadJobInvoicesIntoWorkspace,
  workspaceCreateInvoice,
  workspaceDeleteInvoice,
  workspaceSetCustomerUnpaidCents,
  workspaceShowInvoice,
  workspaceShowQuote,
  workspaceUpsertInvoice,
  workspaceClient,
  workspaceVoidInvoice,
  workspaceWritesSettled,
} from "@/lib/workspace/store";
import { createEntityId } from "@/lib/ids";
import {
  priceBookLineSubtotalCents,
  priceBookLinesTotalCents,
  type JobPriceBookLine,
} from "@/lib/price-book";

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "void";

export type InvoiceSendChannel = "sms" | "email";

export type InvoiceActivity = {
  id: string;
  at: string;
  label: string;
};

export type PaymentMethod =
  | "stripe"
  | "venmo"
  | "cashapp"
  | "paypal"
  | "zelle"
  | "cash"
  | "check"
  | "manual";

export type InvoiceLineItem = {
  id: string;
  description: string;
  quantity: number;
  /** Unit price in cents. */
  unitCents: number;
  /** When snapped from the price book. */
  priceBookItemId?: string | null;
  /** Set when this line came from an approved change order. */
  changeOrderId?: string | null;
  /** The job price book line, charge, or fixed price this line bills. */
  jobItemId?: string;
  /** The recorded use of a stock part that this line bills. */
  inventoryMovementId?: string | null;
  /** From a job charge added without a price, as techs do. */
  needsPrice?: boolean;
  /** Office marked this Needs price line as complimentary. Survives in line_items JSON. */
  noCharge?: boolean;
  /** Sub-heading such as "Change order CO-1". Not billed. */
  heading?: boolean;
  /** System line: percent of the job invoice withheld until completion. */
  isRetention?: boolean;
  /** System line on a retention release invoice. Not created in slice 3a. */
  isRetentionRelease?: boolean;
  /** Deposit lines are outside the retention base. */
  isDeposit?: boolean;
  /** Credit lines are outside the retention base. */
  isCredit?: boolean;
};

export type Invoice = {
  id: string;
  number: number;
  customerId: string;
  siteId: string | null;
  /** Linked visit/job when created from Complete visit. */
  jobId: string | null;
  /** Set when this invoice bills one change order after the job invoice was sent. */
  changeOrderId?: string | null;
  /** Set when this invoice bills a later visit on the job. Absent means the first. */
  visitIndex?: number;
  /** Job items and charges this invoice billed. Absent on older invoices. */
  billedJobItems?: string[];
  status: InvoiceStatus;
  /** ISO date YYYY-MM-DD */
  issueDate: string;
  /** ISO date YYYY-MM-DD */
  dueDate: string;
  lineItems: InvoiceLineItem[];
  /** Tax rate in basis points (875 = 8.75%). */
  taxRateBps: number;
  /**
   * QuickBooks-imported invoices only: QuickBooks' own tax in cents, used in
   * place of rate × subtotal (QuickBooks can tax some lines and not others,
   * which no single rate reproduces). Null/absent = tax from the rate.
   */
  taxCents?: number | null;
  notes: string;
  memo: string;
  /** Last office send channel (email live Resend; SMS live Twilio). */
  sentVia: InvoiceSendChannel | null;
  sentAt: string | null;
  paidAt: string | null;
  /** Mock / recorded rail when marked paid from portal or office. */
  paymentMethod: PaymentMethod | null;
  /** Local stub intent id — never a live processor id in this shell. */
  paymentIntentId: string | null;
  activity: InvoiceActivity[];
  createdAt: string;
  updatedAt: string;
  /**
   * Sum of payments recorded against this invoice (cents). Set by the
   * database from the payments table — the app never writes it.
   */
  amountPaidCents?: number;
  /**
   * Issued credit memos that reduce this invoice in JobsFlow (cents).
   * Zero when QuickBooks is connected — applying the credit happens there,
   * and the payment pull records it. The app never writes this field.
   */
  creditAppliedCents?: number;
  /**
   * Database row version (bumped on every update). Saves only apply if the
   * row is still at this version. Absent on invoices built in the browser.
   */
  version?: number;
  /**
   * QuickBooks copy of an invoice made here (set on the server by the push;
   * the app never writes these). Null/absent = not sent to QuickBooks.
   */
  qboInvoiceId?: string | null;
  qboSyncToken?: string | null;
  qboPushState?: QuickBooksPushState | null;
  /** Why the last push failed, or how the QuickBooks total differs. */
  qboPushError?: string | null;
  /** QuickBooks' pay page for the customer (InvoiceLink), when QuickBooks gives one. */
  qboInvoiceLink?: string | null;
  /**
   * When set, overdue chase sweeps skip this invoice until office resumes.
   * Never set automatically — Exception desk Confirm on reply triage (D9).
   */
  remindersPausedAt?: string | null;
  remindersPausedReason?: string | null;
  /** Snapshot of the job retention rate when this invoice was created. */
  retentionBps?: number;
  /** True once the snapshot rate has been written. Later job-rate changes do not rewrite it. */
  retentionSnapshotted?: boolean;
  /** Release invoices never carry a retention hold line. */
  isRetentionRelease?: boolean;
  /** percent or fixed. Set by the server on a release draft. */
  retentionReleaseBasis?: "percent" | "fixed" | null;
  /** Percent basis in basis points. 10000 = 100% of Still to bill. */
  retentionReleaseBps?: number | null;
  /** Fixed basis in cents, before the clamp to Still to bill. */
  retentionReleaseCents?: number | null;
  /** Release number on the job. Assigned when the draft is created. Never reused. */
  retentionReleaseNumber?: number | null;
};

export type QuickBooksPushState = "pushing" | "pending" | "synced" | "mismatch" | "failed";

/** Shown when a T&M invoice needs labor priced but no rate is set. */
export const LABOR_RATE_MISSING_REASON =
  "Set your labor rate in Business settings before invoicing time & materials work";

/**
 * Hourly labor rate for a customer: their override, else the shop rate,
 * else null (not set — callers must not invent one).
 */
export function laborRateCentsFor(
  customer: Pick<Customer, "laborRateCents"> | null | undefined,
): number | null {
  return customer?.laborRateCents ?? getSettingsSnapshot().laborRateCents ?? null;
}

export const INVOICES_STORAGE_KEY = "proflow.invoices.v1";

export type InvoicesState = {
  invoices: Invoice[];
  updatedAt: string | null;
};

function id(prefix: string): string {
  return createEntityId(prefix);
}

function activityEntry(label: string, at = new Date().toISOString()): InvoiceActivity {
  return { id: id("iact"), at, label };
}

export function createInvoiceId(prefix = "inv"): string {
  return id(prefix);
}

export function createLineId(): string {
  return id("line");
}

export function emptyLineItem(): InvoiceLineItem {
  return {
    id: createLineId(),
    description: "",
    quantity: 1,
    unitCents: 0,
    priceBookItemId: null,
  };
}

export function formatInvoiceNumber(number: number): string {
  return `#${String(number).padStart(5, "0")}`;
}

/** A recorded part or a job charge that nobody has priced yet. */
export function lineNeedsPrice(line: InvoiceLineItem): boolean {
  if (line.noCharge) return false;
  return (
    line.unitCents === 0 &&
    Boolean(line.inventoryMovementId || line.needsPrice)
  );
}

export function lineIsNoCharge(line: InvoiceLineItem): boolean {
  return Boolean(line.noCharge) && line.unitCents === 0;
}

/**
 * Mark a Needs price line as complimentary. Entering a price later clears this.
 * needsPrice stays, so clearing that price asks for one again.
 */
export function markLineNoCharge(line: InvoiceLineItem): InvoiceLineItem {
  return { ...line, unitCents: 0, noCharge: true };
}

/** Drop No charge once a real price is entered. */
export function clearNoChargeIfPriced(
  line: InvoiceLineItem,
  unitCents: number,
): InvoiceLineItem {
  if (unitCents === 0) return { ...line, unitCents };
  return { ...line, unitCents, noCharge: false };
}

export function lineSubtotalCents(line: InvoiceLineItem): number {
  if (line.heading) return 0;
  const qty = Number.isFinite(line.quantity) ? line.quantity : 0;
  const unit = Number.isFinite(line.unitCents) ? line.unitCents : 0;
  return Math.round(qty * unit);
}

export function invoiceSubtotalCents(invoice: Pick<Invoice, "lineItems">): number {
  return invoice.lineItems.reduce((sum, line) => sum + lineSubtotalCents(line), 0);
}

export function invoiceTaxCents(
  invoice: Pick<Invoice, "lineItems" | "taxRateBps" | "taxCents">,
): number {
  if (typeof invoice.taxCents === "number" && Number.isFinite(invoice.taxCents)) {
    return invoice.taxCents;
  }
  const subtotal = invoiceSubtotalCents(invoice);
  const bps = Number.isFinite(invoice.taxRateBps) ? invoice.taxRateBps : 0;
  return Math.round((subtotal * bps) / 10000);
}

export function invoiceTotalCents(
  invoice: Pick<Invoice, "lineItems" | "taxRateBps" | "taxCents">,
): number {
  return invoiceSubtotalCents(invoice) + invoiceTaxCents(invoice);
}

/**
 * Work billed on the invoice, pre-tax. Retention and release lines are not revenue.
 */
export function invoiceRevenueCents(invoice: Pick<Invoice, "lineItems">): number {
  return revenueCentsFromLines(invoice);
}

/** Payments recorded against the invoice so far (cents). */
export function invoicePaidCents(invoice: Pick<Invoice, "amountPaidCents">): number {
  return invoice.amountPaidCents ?? 0;
}

/**
 * What's still owed. Paid invoices owe nothing — including ones marked paid
 * without payment rows (QuickBooks imports, older mock pays) — and so do void.
 */
export function invoiceBalanceCents(invoice: Invoice): number {
  return balanceAfterCredits({
    status: invoice.status,
    totalCents: invoiceTotalCents(invoice),
    paidCents: invoicePaidCents(invoice),
    creditAppliedCents: invoice.creditAppliedCents ?? 0,
  });
}

/** Some, but not all, of the invoice has been paid. */
export function isPartiallyPaid(invoice: Invoice): boolean {
  return invoiceBalanceCents(invoice) > 0 && invoicePaidCents(invoice) > 0;
}

/** Status label with "Partially paid" for part-paid sent invoices. */
export function invoiceStatusText(invoice: Invoice, status: InvoiceStatus): string {
  if (status === "sent" && isPartiallyPaid(invoice)) return "Partially paid";
  return statusLabel(status);
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

export function formatTaxRate(bps: number): string {
  const pct = (bps / 100).toFixed(bps % 100 === 0 ? 0 : 2);
  return `${pct}%`;
}

export function formatInvoiceDate(isoDate: string): string {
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

export function dueDateFromTerms(
  issueDate: string,
  terms: PaymentTerms,
  customDueDays: number,
): string {
  switch (terms) {
    case "upon_receipt":
      return issueDate;
    case "net_7":
      return addDaysIso(issueDate, 7);
    case "net_15":
      return addDaysIso(issueDate, 15);
    case "net_30":
      return addDaysIso(issueDate, 30);
    case "custom":
      return addDaysIso(issueDate, Math.max(1, customDueDays || 1));
    default:
      return addDaysIso(issueDate, 7);
  }
}

export function termsLabel(terms: PaymentTerms, customDueDays: number): string {
  switch (terms) {
    case "upon_receipt":
      return "Upon receipt";
    case "net_7":
      return "Net 7";
    case "net_15":
      return "Net 15";
    case "net_30":
      return "Net 30";
    case "custom":
      return `Net ${customDueDays}`;
    default:
      return "Net 7";
  }
}

/** Resolve list status, promoting unpaid past-due invoices to overdue. */
export function effectiveStatus(
  invoice: Invoice,
  today = todayIsoDate(),
): InvoiceStatus {
  if (invoice.status === "paid" || invoice.status === "void" || invoice.status === "draft") {
    return invoice.status;
  }
  if (invoice.status === "sent" || invoice.status === "overdue") {
    if (invoice.dueDate < today) return "overdue";
    return "sent";
  }
  return invoice.status;
}

export function statusLabel(status: InvoiceStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "sent":
      return "Sent";
    case "paid":
      return "Paid";
    case "overdue":
      return "Overdue";
    case "void":
      return "Void";
    default:
      return status;
  }
}

const seedNow = "2026-12-02T18:00:00.000Z";

export const DEFAULT_INVOICES: Invoice[] = [
  {
    id: "inv-chen-318",
    number: 318,
    customerId: "cus-chen",
    siteId: "site-chen-1",
    jobId: null,
    status: "overdue",
    issueDate: "2026-11-20",
    dueDate: "2026-11-27",
    lineItems: [
      {
        id: "line-chen-1",
        description: "Bi-weekly RTU filter PM — Nov 10 & Nov 24",
        quantity: 2,
        unitCents: 4500,
      },
      {
        id: "line-chen-2",
        description: "Belt replacement add-on · RTU-2",
        quantity: 1,
        unitCents: 3500,
      },
    ],
    taxRateBps: 875,
    notes: "Maya prefers morning rooftop windows.",
    memo: "Thanks for being an Edwards Commercial HVAC customer.",
    sentAt: "2026-11-20T19:10:00.000Z",
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    sentVia: 'email',
    activity: [
      { id: "iact-seed-30", at: "2026-12-01T12:00:00.000Z", label: "Sent by email (seed)" },
    ],
    createdAt: "2026-11-20T18:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "inv-ortiz-317",
    number: 317,
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    jobId: null,
    status: "paid",
    issueDate: "2026-11-05",
    dueDate: "2026-11-12",
    lineItems: [
      {
        id: "line-ortiz-1",
        description: "Monthly chiller plant PM — Telegraph office",
        quantity: 1,
        unitCents: 185000,
      },
      {
        id: "line-ortiz-2",
        description: "Condenser coil clean + approach check",
        quantity: 1,
        unitCents: 42000,
      },
    ],
    taxRateBps: 1025,
    notes: "PO #OFG-4421",
    memo: "Net 7 per facilities HVAC agreement.",
    sentAt: "2026-11-05T17:30:00.000Z",
    paidAt: "2026-11-10T16:05:00.000Z",
    paymentMethod: null,
    paymentIntentId: null,
    amountPaidCents: 250268,
    sentVia: 'email',
    activity: [
      { id: "iact-seed-63", at: "2026-12-01T12:00:00.000Z", label: "Sent by email (seed)" },
    ],
    createdAt: "2026-11-05T16:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "inv-ortiz-319",
    number: 319,
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    jobId: "job-muse-tue-a",
    status: "sent",
    issueDate: "2026-12-01",
    dueDate: "2026-12-08",
    lineItems: [
      {
        id: "line-ortiz-3",
        description: "Broadway retail — packaged RTU coil clean",
        quantity: 1,
        unitCents: 96000,
      },
      {
        id: "line-ortiz-4",
        description: "Rooftop filter change · RTU bank",
        quantity: 3,
        unitCents: 7500,
      },
    ],
    taxRateBps: 1025,
    notes: "From accepted quote #1040 — portal quote→invoice demo.",
    memo: "",
    sentAt: "2026-12-01T20:30:00.000Z",
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    sentVia: 'email',
    activity: [
      { id: "iact-seed-96", at: "2026-12-01T12:00:00.000Z", label: "Sent by email (seed)" },
    ],
    createdAt: "2026-12-01T20:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "inv-chen-320",
    number: 320,
    customerId: "cus-chen",
    siteId: "site-chen-1",
    jobId: "job-chen-done",
    status: "draft",
    issueDate: "2026-12-01",
    dueDate: "2026-12-08",
    lineItems: [
      {
        id: "line-chen-labor-320",
        description: "Labor — HVAC diagnostic (0.75h @ $95.00/hr)",
        quantity: 0.75,
        unitCents: 9500,
      },
      {
        id: "line-chen-chg-320",
        description: "Dual run capacitor",
        quantity: 1,
        unitCents: 4500,
      },
    ],
    taxRateBps: 875,
    notes: "Order capacitor — Suite 200 short-cycle.",
    memo: "Split-system diagnostic completed Dec 1.",
    sentAt: null,
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    sentVia: null,
    activity: [],
    createdAt: "2026-12-01T19:25:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "inv-nguyen-316",
    number: 316,
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    jobId: null,
    status: "void",
    issueDate: "2026-11-28",
    dueDate: "2026-12-05",
    lineItems: [
      {
        id: "line-nguyen-1",
        description: "VAV rebalance estimate deposit",
        quantity: 1,
        unitCents: 25000,
      },
    ],
    taxRateBps: 925,
    notes: "Voided — quote not accepted yet.",
    memo: "",
    sentAt: null,
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    sentVia: null,
    activity: [],
    createdAt: "2026-11-28T22:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "inv-chen-321",
    number: 321,
    customerId: "cus-chen",
    siteId: "site-chen-1",
    jobId: "job-muse-mon-a",
    status: "sent",
    issueDate: "2026-12-07",
    dueDate: "2026-12-14",
    lineItems: [
      {
        id: "line-chen-321-labor",
        description: "Labor — chiller winterization (1.5h @ $95.00/hr)",
        quantity: 1.5,
        unitCents: 9500,
      },
      {
        id: "line-chen-321-flat",
        description: "Chiller winterization check",
        quantity: 1,
        unitCents: 21000,
      },
    ],
    taxRateBps: 875,
    notes: "Completed Mon Dec 7 — glycol + heaters ok.",
    memo: "",
    sentAt: "2026-12-07T22:00:00.000Z",
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    sentVia: 'email',
    activity: [
      { id: "iact-seed-189", at: "2026-12-01T12:00:00.000Z", label: "Sent by email (seed)" },
    ],
    createdAt: "2026-12-07T21:30:00.000Z",
    updatedAt: "2026-12-07T22:00:00.000Z",
  },
  {
    id: "inv-ortiz-322",
    number: 322,
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    jobId: "job-muse-mon-b",
    status: "paid",
    issueDate: "2026-12-07",
    dueDate: "2026-12-07",
    lineItems: [
      {
        id: "line-ortiz-322",
        description: "HVAC tune-up — Telegraph plant",
        quantity: 1,
        unitCents: 18500,
      },
    ],
    taxRateBps: 1025,
    notes: "Paid on-site — Venmo mock rail.",
    memo: "",
    sentAt: "2026-12-07T21:15:00.000Z",
    paidAt: "2026-12-07T21:20:00.000Z",
    paymentMethod: "venmo",
    paymentIntentId: "mock_venmo_ortiz_322",
    amountPaidCents: 20396,
    sentVia: 'email',
    activity: [
      { id: "iact-seed-216", at: "2026-12-01T12:00:00.000Z", label: "Sent by email (seed)" },
    ],
    createdAt: "2026-12-07T21:10:00.000Z",
    updatedAt: "2026-12-07T21:20:00.000Z",
  },
];

/** Empty until the workspace is ready. Demo rows stay on DEFAULT_INVOICES for deliberate seed paths. */
const SERVER_SNAPSHOT: InvoicesState = {
  invoices: [],
  updatedAt: null,
};

let cachedInvoicesSnapshot: InvoicesState | null = null;
let cachedInvoicesUpdatedAt: string | null = null;
let cachedInvoicesRef: Invoice[] | null = null;

export function getInvoicesSnapshot(): InvoicesState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const ws = getWorkspaceState();
  if (ws.ready) {
    if (
      cachedInvoicesSnapshot &&
      cachedInvoicesUpdatedAt === ws.updatedAt &&
      cachedInvoicesRef === ws.invoices
    ) {
      return cachedInvoicesSnapshot;
    }
    cachedInvoicesUpdatedAt = ws.updatedAt;
    cachedInvoicesRef = ws.invoices;
    cachedInvoicesSnapshot = {
      invoices: ws.invoices,
      updatedAt: ws.updatedAt,
    };
    return cachedInvoicesSnapshot;
  }
  return SERVER_SNAPSHOT;
}

export function getServerInvoicesSnapshot(): InvoicesState {
  return SERVER_SNAPSHOT;
}

export function subscribeInvoices(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

function unpaidCentsForCustomer(invoices: Invoice[], customerId: string): number {
  let total = 0;
  for (const invoice of invoices) {
    if (invoice.customerId !== customerId) continue;
    const status = effectiveStatus(invoice);
    if (status === "sent" || status === "overdue") {
      total += invoiceBalanceCents(invoice);
    }
  }
  return total;
}

async function syncCustomerUnpaid(customerId: string | null | undefined) {
  if (typeof window === "undefined" || !customerId) return;
  await workspaceWritesSettled();
  const invoices = await loadCustomerInvoicesForBalance(customerId);
  const nextUnpaid = unpaidCentsForCustomer(invoices, customerId);
  await workspaceSetCustomerUnpaidCents(customerId, nextUnpaid);
}

export function upsertInvoice(invoice: Invoice): InvoicesState {
  workspaceUpsertInvoice(invoice);
  const snap = getInvoicesSnapshot();
  if (typeof window !== "undefined") {
    void syncCustomerUnpaid(invoice.customerId);
  }
  return snap;
}

export function removeInvoice(invoiceId: string): InvoicesState {
  const customerId =
    getInvoicesSnapshot().invoices.find((invoice) => invoice.id === invoiceId)
      ?.customerId ?? null;
  workspaceDeleteInvoice(invoiceId);
  const snap = getInvoicesSnapshot();
  if (typeof window !== "undefined") {
    void syncCustomerUnpaid(customerId);
  }
  return snap;
}

export function emptyInvoice(partial?: Partial<Invoice>): Invoice {
  const settings = typeof window !== "undefined" ? getSettingsSnapshot() : null;
  const issueDate = todayIsoDate(settings?.timezone);
  const terms = settings?.paymentTerms ?? "net_7";
  const customDueDays = settings?.customDueDays ?? 45;
  const now = new Date().toISOString();

  return {
    id: createInvoiceId(),
    number: settings?.nextInvoiceNumber ?? 1,
    customerId: "",
    siteId: null,
    jobId: null,
    changeOrderId: null,
    status: "draft",
    issueDate,
    dueDate: dueDateFromTerms(issueDate, terms, customDueDays),
    lineItems: [emptyLineItem()],
    taxRateBps: 875,
    notes: "",
    memo: "",
    sentVia: null,
    sentAt: null,
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    activity: [activityEntry("Created", now)],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export function appendInvoiceActivity(
  invoice: Invoice,
  label: string,
): Invoice {
  const now = new Date().toISOString();
  return {
    ...invoice,
    activity: [...invoice.activity, activityEntry(label, now)],
    updatedAt: now,
  };
}

/** Round on-site ms to quarter-hours for labor lines (min 0.25h when any time). */
export function laborHoursFromMs(ms: number): number {
  if (!ms || ms <= 0) return 0;
  const hours = ms / 3_600_000;
  return Math.max(0.25, Math.round(hours * 4) / 4);
}

function isWorkInvoice(invoice: Invoice, jobId: string): boolean {
  return (
    invoice.jobId === jobId &&
    invoice.status !== "void" &&
    !invoice.changeOrderId &&
    !invoice.isRetentionRelease
  );
}

/** Earlier visits on this job whose work no live invoice bills yet. */
function unbilledEarlierVisits(job: Job, invoices: Invoice[]): JobVisit[] {
  const current = job.currentVisitIndex || 1;
  if (current <= 1) return [];
  const live = invoices.filter((invoice) => isWorkInvoice(invoice, job.id));
  return (job.visits || []).filter((visit) => {
    if (visit.index >= current) return false;
    if (visit.invoiceId && live.some((invoice) => invoice.id === visit.invoiceId)) return false;
    return !live.some((invoice) => (invoice.visitIndex ?? 1) >= visit.index);
  });
}

/** Hours a T&M job would bill as labor (0 for flat-rate jobs). */
export function billableLaborHours(job: Job): number {
  if (job.billingType === "flat_rate") return 0;
  const earlier = unbilledEarlierVisits(job, getWorkspaceState().invoices).reduce(
    (sum, visit) => sum + laborHoursFromMs(visit.onSiteMs || 0),
    0,
  );
  return earlier + laborHoursFromMs(job.onSiteAccumulatedMs || 0);
}

function invoiceLineFromBookLine(
  line: NonNullable<Job["priceBookLines"]>[number],
): InvoiceLineItem {
  return {
    id: createLineId(),
    description: line.description
      ? `${line.name} — ${line.description}`
      : line.name,
    quantity: line.quantity,
    unitCents: line.unitCents,
    priceBookItemId: line.priceBookItemId || null,
    changeOrderId: line.changeOrderId ?? null,
    jobItemId: `book:${line.id}`,
  };
}

function appendBookLines(
  lines: InvoiceLineItem[],
  bookLines: NonNullable<Job["priceBookLines"]>,
) {
  const original = bookLines.filter((line) => !line.changeOrderId);
  for (const line of original) lines.push(invoiceLineFromBookLine(line));

  const groups = new Map<string, typeof bookLines>();
  for (const line of bookLines) {
    if (!line.changeOrderId) continue;
    const list = groups.get(line.changeOrderId) ?? [];
    list.push(line);
    groups.set(line.changeOrderId, list);
  }
  for (const [changeOrderId, group] of groups) {
    const label = group[0]?.name.match(/^(CO-\d+)/)?.[1] ?? "change order";
    lines.push({
      id: createLineId(),
      description: `Change order ${label}`,
      quantity: 0,
      unitCents: 0,
      changeOrderId,
      heading: true,
    });
    for (const line of group) lines.push(invoiceLineFromBookLine(line));
  }
}

/** A return visit is on the board and not finished yet. */
function returnVisitWaiting(job: Job): boolean {
  return (job.currentVisitIndex || 1) > 1 && job.status !== "done" && job.status !== "cancelled";
}

const loadedChangeOrderTotals = new Map<string, number>();

function changeOrderIdsOn(job: Job): string[] {
  return [...new Set((job.priceBookLines || []).flatMap((line) => (line.changeOrderId ? [line.changeOrderId] : [])))];
}

function hasOriginalItems(job: Job): boolean {
  return (job.priceBookLines || []).some((line) => !line.changeOrderId);
}

/** The amount approving this change order added to the job's price. */
function addedByChangeOrder(job: Job, changeOrderId: string): number {
  const quote = getWorkspaceState().quotes.find((row) => row.id === changeOrderId);
  if (quote) return changeOrderTotalCents(quote);
  const loaded = loadedChangeOrderTotals.get(changeOrderId);
  if (loaded != null) return loaded;
  const label = (job.activity || []).find((entry) => entry.id === `jact_${changeOrderId}`)?.label;
  const amount = label?.match(/\(([+−]?)\$([\d,.]+)\)$/);
  if (amount) {
    const cents = Math.round(Number(amount[2].replace(/,/g, "")) * 100);
    return amount[1] === "−" ? -cents : cents;
  }
  return changeOrderSubtotalCents({
    services: (job.priceBookLines || []).filter((line) => line.changeOrderId === changeOrderId),
  });
}

/** The job's fixed price without the change orders added to it. */
export function fixedPriceCents(job: Job): number {
  const added = changeOrderIdsOn(job).reduce((sum, id) => sum + addedByChangeOrder(job, id), 0);
  return (job.priceCents ?? 0) - added;
}

const FIXED_PRICE_LINE_ID = "price";

function changeOrderAddedCents(job: Job): number {
  return (job.priceCents ?? 0) - fixedPriceCents(job);
}

function originalItemLines(lines: JobPriceBookLine[]): JobPriceBookLine[] {
  return lines.filter((line) => !line.changeOrderId);
}

function originalItemsTotal(lines: JobPriceBookLine[]): number {
  return priceBookLinesTotalCents(originalItemLines(lines));
}

function catalogLines(lines: JobPriceBookLine[]): JobPriceBookLine[] {
  return originalItemLines(lines).filter((line) => line.id !== FIXED_PRICE_LINE_ID);
}

function jobCameFromQuote(job: Job): boolean {
  return getWorkspaceState().quotes.some(
    (quote) =>
      quote.convertedJobId === job.id &&
      quote.id !== job.partsQuoteId &&
      !isChangeOrder(quote),
  );
}

function fixedPriceLine(job: Job, cents: number): JobPriceBookLine {
  return {
    id: FIXED_PRICE_LINE_ID,
    priceBookItemId: "",
    name: job.service.trim() || job.title.trim() || "Service",
    description: "",
    quantity: 1,
    unitCents: cents,
    itemType: "labor",
  };
}

function priceOrNull(cents: number): number | null {
  return cents || null;
}

/**
 * Lines and price after a job edit. Change-order amounts stay out of the
 * comparisons and are added back at the end.
 */
export function jobLinesAfterEdit(
  job: Job,
  nextLines: JobPriceBookLine[],
  billingType: Job["billingType"],
): { priceBookLines: JobPriceBookLine[]; priceCents: number | null } {
  const added = changeOrderAddedCents(job);
  const beforePrice = fixedPriceCents(job);
  const beforeItems = originalItemsTotal(job.priceBookLines || []);
  let lines = nextLines;

  if (
    billingType === "time_and_materials" &&
    job.billingType !== "time_and_materials"
  ) {
    const held = lines.find((line) => line.id === FIXED_PRICE_LINE_ID);
    if (held) {
      lines = lines.filter((line) => line.id !== FIXED_PRICE_LINE_ID);
      return {
        priceBookLines: lines,
        priceCents: priceOrNull(priceBookLineSubtotalCents(held) + added),
      };
    }
  }

  if (beforePrice === beforeItems || jobCameFromQuote(job)) {
    const total = originalItemsTotal(lines);
    return {
      priceBookLines: lines,
      priceCents: total ? priceOrNull(total + added) : priceOrNull(added),
    };
  }

  if (billingType === "time_and_materials" || catalogLines(lines).length === 0) {
    return {
      priceBookLines: lines,
      priceCents: priceOrNull(beforePrice + added),
    };
  }

  if (!lines.some((line) => line.id === FIXED_PRICE_LINE_ID)) {
    lines = [fixedPriceLine(job, beforePrice), ...lines];
  }
  return {
    priceBookLines: lines,
    priceCents: priceOrNull(originalItemsTotal(lines) + added),
  };
}

/** The quote this job was converted from, not a parts quote or a change order. */
export function sourceQuoteForJob(job: Job, quotes: Quote[]): Quote | undefined {
  return quotes.find(
    (quote) =>
      quote.convertedJobId === job.id &&
      quote.id !== job.partsQuoteId &&
      !isChangeOrder(quote),
  );
}

/** Deposit on the quote this job was converted from, not a parts quote or change order. */
export function depositRequestedCentsForJob(
  job: Job,
  quotes: Quote[],
): number {
  const quote = sourceQuoteForJob(job, quotes);
  const cents = quote?.depositCents ?? 0;
  return cents > 0 ? cents : 0;
}

function quoteForJob(job: Job, quotes: Quote[]): Quote | undefined {
  return (
    sourceQuoteForJob(job, quotes) ??
    (job.partsQuoteId
      ? quotes.find((quote) => quote.id === job.partsQuoteId)
      : undefined)
  );
}

/** Quote a job came from, loading it when this screen has not. */
export async function loadQuoteForJob(job: Job): Promise<Quote | undefined> {
  const loaded = getWorkspaceState().quotes;
  const source = sourceQuoteForJob(job, loaded);
  if (source) return source;
  const { orgId } = getWorkspaceState();
  if (!orgId) return quoteForJob(job, loaded);
  let query = workspaceClient()
    .from("quotes")
    .select("*")
    .eq("organization_id", orgId);
  query = job.partsQuoteId
    ? query.or(`converted_job_id.eq.${job.id},id.eq.${job.partsQuoteId}`)
    : query.eq("converted_job_id", job.id);
  const { data, error } = await query;
  if (error) throw error;
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const quotes = rows
    .filter((row) => row && typeof row === "object")
    .map((row) => quoteFromRow(row as Record<string, unknown>));
  for (const quote of quotes) workspaceShowQuote(quote);
  return quoteForJob(job, [...quotes, ...getWorkspaceState().quotes]);
}

function taxRateForJobQuote(quote: Quote | undefined, fallback: number): number {
  return quote && Number.isFinite(quote.taxRateBps) ? quote.taxRateBps : fallback;
}

async function loadChangeOrderTotals(job: Job): Promise<void> {
  const { orgId, quotes } = getWorkspaceState();
  if (!orgId || job.billingType !== "flat_rate" || hasOriginalItems(job)) return;
  const missing = changeOrderIdsOn(job).filter((id) => !quotes.some((row) => row.id === id));
  if (!missing.length) return;
  const { data, error } = await workspaceClient()
    .from("quotes")
    .select("id, services, tax_rate_bps")
    .eq("organization_id", orgId)
    .in("id", missing);
  if (error) throw error;
  for (const row of (data ?? []) as Array<{ id: string; services: unknown; tax_rate_bps: number | null }>) {
    loadedChangeOrderTotals.set(
      row.id,
      changeOrderTotalCents({
        services: Array.isArray(row.services) ? row.services : [],
        taxRateBps: Number(row.tax_rate_bps ?? 875),
      }),
    );
  }
}

/** A fixed-price flat-rate job whose first visit bills only the diagnostic. */
function fixedPriceWaitsForReturn(job: Job): boolean {
  return (
    job.billingType === "flat_rate" &&
    !hasOriginalItems(job) &&
    fixedPriceCents(job) > 0 &&
    (job.visits || []).some((visit) => visit.index === 1 && visit.diagnosticOnly)
  );
}

export function buildInvoiceLinesFromJob(
  job: Job,
  laborRateCents: number,
  invoices: Invoice[] = getWorkspaceState().invoices,
): InvoiceLineItem[] {
  const lines: InvoiceLineItem[] = [];
  const bookLines = job.priceBookLines || [];
  const isFlat = job.billingType === "flat_rate";

  if (isFlat) {
    const diagnosticFirst =
      fixedPriceWaitsForReturn(job) &&
      ((job.currentVisitIndex || 1) === 1 || returnVisitWaiting(job)) &&
      (job.charges || []).some((charge) => charge.kind === "charge");
    const fixedCents = hasOriginalItems(job) ? 0 : fixedPriceCents(job);
    if (fixedCents > 0 && !diagnosticFirst) {
      lines.push({
        id: createLineId(),
        description: job.service || job.title || "Flat-rate service",
        quantity: 1,
        unitCents: fixedCents,
        jobItemId: "price",
      });
    }
    appendBookLines(lines, bookLines);
  } else {
    const serviceLabel = job.service || job.title || "Service";
    const addLabor = (ms: number, label: string) => {
      const laborHours = laborHoursFromMs(ms);
      if (laborHours <= 0) return;
      lines.push({
        id: createLineId(),
        description: `Labor — ${label} (${laborHours}h @ ${formatMoney(laborRateCents)}/hr · ${formatOnSiteClock(ms)} on site)`,
        quantity: laborHours,
        unitCents: laborRateCents,
      });
    };
    for (const visit of unbilledEarlierVisits(job, invoices)) {
      addLabor(visit.onSiteMs || 0, `${serviceLabel} · Visit ${visit.index}`);
    }
    addLabor(job.onSiteAccumulatedMs || 0, serviceLabel);

    appendBookLines(lines, bookLines);
  }

  for (const charge of job.charges || []) {
    if (charge.kind === "discount") {
      lines.push({
        id: createLineId(),
        description: `Discount — ${charge.label}`,
        quantity: 1,
        unitCents: -Math.abs(charge.amountCents),
        priceBookItemId: charge.priceBookItemId || null,
        jobItemId: `charge:${charge.id}`,
      });
    } else {
      lines.push({
        id: createLineId(),
        description: charge.label,
        quantity: 1,
        unitCents: Math.abs(charge.amountCents),
        priceBookItemId: charge.priceBookItemId || null,
        jobItemId: `charge:${charge.id}`,
        ...(charge.amountCents === 0 ? { needsPrice: true } : {}),
      });
    }
  }

  const fallbackCents = isFlat ? fixedPriceCents(job) : (job.priceCents ?? 0);
  if (lines.length === 0 && fallbackCents > 0) {
    lines.push({
      id: createLineId(),
      description: job.service || job.title || "Service visit",
      quantity: 1,
      unitCents: fallbackCents,
      jobItemId: "price",
    });
  }

  if (lines.length === 0) {
    lines.push(emptyLineItem());
  }

  return lines;
}

function visitLinePrefix(index: number): string {
  return `visit-${index}-`;
}

/** The live invoice that already bills the job's current visit. */
export function invoiceForCurrentVisit(invoices: Invoice[], job: Job): Invoice | null {
  const current = job.currentVisitIndex || 1;
  const live = invoices.filter((invoice) => isWorkInvoice(invoice, job.id));
  const slot = (job.visits || []).find((visit) => visit.index === current);
  const prefix = visitLinePrefix(current);
  return (
    live.find((invoice) => invoice.id === job.invoiceId) ??
    live.find((invoice) => invoice.id === slot?.invoiceId) ??
    live.find((invoice) => (invoice.visitIndex ?? 1) === current) ??
    (current > 1
      ? live.find((invoice) => invoice.lineItems.some((line) => line.id?.startsWith(prefix)))
      : undefined) ??
    null
  );
}

/** The job with only the work no earlier invoice billed. */
function newWorkOnVisit(job: Job, invoices: Invoice[]): Job {
  const current = job.currentVisitIndex || 1;
  const live = invoices.filter((invoice) => invoice.jobId === job.id && invoice.status !== "void");
  const billedLines = live.flatMap((invoice) => invoice.lineItems);
  const billedChangeOrders = new Set(
    [...live.map((invoice) => invoice.changeOrderId), ...billedLines.map((line) => line.changeOrderId)].filter(Boolean),
  );
  const unbilled = new Set(unbilledEarlierVisits(job, invoices).map((visit) => visit.index));
  const billedVisits = (job.visits || []).filter(
    (visit) => visit.index < current && !unbilled.has(visit.index),
  );
  const work = live.filter((invoice) => isWorkInvoice(invoice, job.id));
  const recorded = billedJobItemsForJob(work, job.id);
  const unrecorded = work.filter((invoice) => !billedJobItemsOf(invoice));
  const legacyVisits = unrecorded.length
    ? billedVisits.filter(
        (visit) => !work.some((invoice) => invoice.id === visit.invoiceId && billedJobItemsOf(invoice)),
      )
    : [];
  const billedIds = new Set(legacyVisits.flatMap((visit) => visit.bookLineIds ?? []));
  // Visits left before book line ids were kept: match against the invoices.
  const legacy = legacyVisits.some((visit) => !visit.bookLineIds);
  const priceBookLines = (job.priceBookLines || []).filter((line) => {
    if (line.id === "price" && recorded.has("price")) return false;
    if (billedIds.has(line.id) || recorded.has(`book:${line.id}`)) return false;
    if (line.changeOrderId && billedChangeOrders.has(line.changeOrderId)) return false;
    if (!legacy) return true;
    const description = invoiceLineFromBookLine(line).description;
    return !billedLines.some(
      (billed) =>
        billed.description === description ||
        (Boolean(line.priceBookItemId) && billed.priceBookItemId === line.priceBookItemId),
    );
  });
  const charges = (job.charges || []).filter((charge) => !recorded.has(`charge:${charge.id}`));
  const priceDue =
    fixedPriceWaitsForReturn(job) && !unrecorded.length && !recorded.has("price");
  // buildInvoiceLinesFromJob takes off the change orders still on this copy.
  const kept = { ...job, priceBookLines };
  const keptAdded = (job.priceCents ?? 0) - fixedPriceCents(kept);
  return {
    ...kept,
    charges,
    priceCents: priceDue ? fixedPriceCents(job) + keptAdded : null,
  };
}

function newWorkLines(job: Job, invoices: Invoice[], laborRateCents: number): InvoiceLineItem[] {
  const prefix = visitLinePrefix(job.currentVisitIndex || 1);
  return buildInvoiceLinesFromJob(newWorkOnVisit(job, invoices), laborRateCents, invoices)
    .filter((line) => line.description.trim() || line.unitCents !== 0)
    .map((line) => ({ ...line, id: `${prefix}${line.id}` }));
}

/** A finished later visit with work that none of the job's invoices bills. */
export function laterVisitNeedsInvoice(job: Job, invoices: Invoice[]): boolean {
  if ((job.currentVisitIndex || 1) <= 1 || job.status !== "done") return false;
  if (!invoices.some((invoice) => isWorkInvoice(invoice, job.id))) return false;
  if (invoiceForCurrentVisit(invoices, job)) return false;
  return newWorkLines(job, invoices, 0).length > 0;
}

/** Link this invoice to the current visit and any earlier visit it bills. */
function linkInvoicedVisits(jobId: string, invoiceId: string, earlierOnly = false) {
  const job = getJob(jobId);
  if (!job) return;
  const current = job.currentVisitIndex || 1;
  const others = getWorkspaceState().invoices.filter((invoice) => invoice.id !== invoiceId);
  const earlier = new Set(unbilledEarlierVisits(job, others).map((visit) => visit.index));
  const visits = (job.visits || []).map((visit) =>
    (visit.index === current && !earlierOnly) || earlier.has(visit.index)
      ? { ...visit, invoiceId }
      : visit,
  );
  upsertJob({ ...job, visits, invoiceId: earlierOnly ? job.invoiceId : invoiceId });
}

function billedItemsOn(lines: InvoiceLineItem[]): string[] {
  return lines.flatMap((line) => (line.jobItemId ? [line.jobItemId] : []));
}

export type CreateOrOpenInvoiceResult = {
  invoice: Invoice;
  created: boolean;
  /** False when job cannot be invoiced (stop / assessment / missing customer). */
  ok: boolean;
  reason?: string;
};

function withPartLines(
  invoice: Invoice,
  partLines: InvoiceLineItem[],
): Invoice {
  if (!partLines.length) return invoice;
  return {
    ...invoice,
    lineItems: [...invoice.lineItems, ...partLines].filter(
      (line) => line.description.trim() || line.unitCents !== 0,
    ),
    updatedAt: new Date().toISOString(),
  };
}

/** The job whose parts this invoice bills, including a separate parts invoice. */
function jobIdForInvoiceParts(invoice: Invoice): string | null {
  if (invoice.jobId) return invoice.jobId;
  for (const { inventoryMovementId } of invoice.lineItems) {
    const end = inventoryMovementId ? invoice.id.lastIndexOf(`-${inventoryMovementId}`) : -1;
    const jobId = invoice.id.slice(partsInvoiceIdPrefix("").length - 1, end);
    if (end > 0 && invoice.id.startsWith(partsInvoiceIdPrefix(jobId))) return jobId;
  }
  return null;
}

/** Only an unpaid draft takes more parts. Anything later is left alone. */
export function canAddPartLines(invoice: Invoice): boolean {
  return invoice.status === "draft" && invoicePaidCents(invoice) === 0;
}

export async function addPartLinesToDraft(
  invoice: Invoice,
  partLines: InvoiceLineItem[],
): Promise<Invoice> {
  // It may have been edited or sent while the parts were loading.
  const current =
    getInvoicesSnapshot().invoices.find((row) => row.id === invoice.id) ?? invoice;
  const billed = new Set(current.lineItems.map((line) => line.inventoryMovementId));
  const lines = partLines.filter((line) => !billed.has(line.inventoryMovementId));
  if (!lines.length || !canAddPartLines(current)) return current;
  const updated = withPartLines(current, lines);
  upsertInvoice(updated);
  await workspaceWritesSettled();
  const jobId = jobIdForInvoiceParts(updated);
  if (!getWorkspaceState().orgId || !jobId) {
    return (
      getInvoicesSnapshot().invoices.find((row) => row.id === updated.id) ?? updated
    );
  }
  // A refused save leaves the parts on screen even though the database kept
  // the previous invoice. Read the saved row before calling the add done.
  let saved: Invoice | undefined;
  try {
    saved = (await loadInvoicesForJob(jobId)).find((row) => row.id === updated.id);
  } catch {
    workspaceShowInvoice(current);
    return current;
  }
  if (!saved) {
    workspaceShowInvoice(current);
    return current;
  }
  const landed = lines.every((line) =>
    saved.lineItems.some(
      (row) => row.inventoryMovementId === line.inventoryMovementId,
    ),
  );
  if (!landed) workspaceShowInvoice(saved);
  return saved;
}

/** An existing draft gets the parts just used on this visit, nothing older. */
async function withJustUsedParts(
  invoice: Invoice,
  jobId: string,
  movementIds: string[] | undefined,
): Promise<Invoice> {
  if (!movementIds?.length || !canAddPartLines(invoice)) return invoice;
  if (getJob(jobId)?.billingType === "flat_rate") return invoice;
  try {
    const lines = await loadUnbilledPartLines(jobId);
    return await addPartLinesToDraft(
      invoice,
      lines.filter((line) => movementIds.includes(line.inventoryMovementId ?? "")),
    );
  } catch {
    // The invoice page checks again and offers to add them.
    return invoice;
  }
}

export { liveInvoiceForJob } from "@/lib/invoice-job-reuse";

/** Due date from the terms of whoever pays the bill, else the shop's. */
export function customerDueDate(customerId: string, issueDate: string): string {
  const { customers } = getCustomersSnapshot();
  const customer = customers.find((item) => item.id === customerId);
  const settings = getSettingsSnapshot();
  const { terms, customDueDays } = customer
    ? customerInvoiceTerms(
        customer,
        customers,
        settings.paymentTerms,
        settings.customDueDays,
      )
    : { terms: settings.paymentTerms, customDueDays: settings.customDueDays };
  return dueDateFromTerms(issueDate, terms, customDueDays);
}

/**
 * After visit Complete (or reopen): find the linked invoice or draft one from
 * job billing mode (flat book/fixed vs T&M labor) + visit charges, linked to
 * job + customer/site. A new invoice also bills every part recorded on the job
 * that no invoice bills yet; if those can't be loaded, no invoice is created.
 * A job that already has a live invoice gets that invoice back.
 */
export async function createOrOpenInvoiceForJob(
  jobId: string,
  opts?: { justUsedMovementIds?: string[] },
): Promise<CreateOrOpenInvoiceResult> {
  const job = getJob(jobId);
  if (!job) {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Job not found",
    };
  }
  if (job.kind === "stop") {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Route stops are not billable",
    };
  }
  if (job.kind === "assessment") {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Assessments stay unbilled — convert to a job after quoting",
    };
  }
  if (!job.customerId) {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Add a customer before invoicing",
    };
  }

  const customerId = job.customerId;
  const laterVisit = (job.currentVisitIndex || 1) > 1;
  try {
    await loadQuoteForJob(job);
  } catch {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Couldn't load this job's quote. Try again.",
    };
  }
  try {
    await loadChangeOrderTotals(job);
  } catch {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Couldn't load this job's change orders. Try again.",
    };
  }
  if (laterVisit) {
    try {
      await loadJobInvoicesIntoWorkspace(jobId);
    } catch {
      return {
        invoice: emptyInvoice(),
        created: false,
        ok: false,
        reason: "Couldn't load this job's invoices. Try again.",
      };
    }
    const running = laterVisitBilling.get(jobId);
    if (running) return { ...(await running), created: false };
    const run = billLaterVisit(jobId, opts?.justUsedMovementIds).then(
      (billed) => billed ?? openOrCreateJobInvoice(job, customerId, opts),
    );
    laterVisitBilling.set(jobId, run);
    try {
      return await run;
    } finally {
      laterVisitBilling.delete(jobId);
    }
  }
  return openOrCreateJobInvoice(job, customerId, opts);
}

async function openOrCreateJobInvoice(
  job: Job,
  customerId: string,
  opts?: { justUsedMovementIds?: string[] },
): Promise<CreateOrOpenInvoiceResult> {
  const jobId = job.id;
  const laterVisit = (job.currentVisitIndex || 1) > 1;
  const { invoices } = getInvoicesSnapshot();

  const existing = liveInvoiceForJob(invoices, job);
  if (existing) {
    if (job.invoiceId !== existing.id && !returnVisitWaiting(job)) {
      upsertJob({ ...job, invoiceId: existing.id });
    }
    const invoice = await withJustUsedParts(
      existing,
      jobId,
      opts?.justUsedMovementIds,
    );
    return { invoice, created: false, ok: true };
  }

  const billingNote =
    job.billingType === "flat_rate"
      ? "Billed flat rate (price book / fixed) — visit labor hours not invoiced."
      : "Billed time & materials — visit labor + book materials / charges.";
  const visitBillingNote =
    (job.visitBillingMode || "per_visit") === "manual"
      ? "Visit billing: manual (office opened AR)."
      : job.seriesId
        ? "Visit billing: invoice after each visit (recurring series)."
        : "Visit billing: invoice after each visit.";
  const privateNotes = [
    billingNote,
    visitBillingNote,
    job.visitNotes,
    job.internalNotes,
  ]
    .map((value) => value.trim())
    .filter(Boolean)
    .filter((value, index, all) => all.indexOf(value) === index)
    .join("\n");
  const laborRateCents = laborRateCentsFor(
    getCustomersSnapshot().customers.find((item) => item.id === customerId),
  );
  // While the return visit waits, this first invoice bills the earlier visits.
  const billedJob = returnVisitWaiting(job) ? { ...job, onSiteAccumulatedMs: 0 } : job;
  if (laborRateCents == null && billableLaborHours(billedJob) > 0) {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: LABOR_RATE_MISSING_REASON,
    };
  }
  const jobLines = buildInvoiceLinesFromJob(billedJob, laborRateCents ?? 0);
  let partLines: InvoiceLineItem[];
  try {
    partLines =
      job.billingType === "flat_rate"
        ? []
        : await loadUnbilledPartLines(jobId, jobLines);
  } catch {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason:
        "Couldn't load the parts used on this job, so no invoice was created. Try again.",
    };
  }
  const sourceQuote = quoteForJob(job, getWorkspaceState().quotes);
  const base = emptyInvoice({
    customerId,
    siteId: job.siteId,
    jobId: job.id,
    lineItems: jobLines,
    billedJobItems: billedItemsOn(jobLines),
    notes: privateNotes,
    memo: job.customerReportNotes || "",
    taxRateBps: taxRateForJobQuote(sourceQuote, 875),
  });
  const draft = withPartLines(
    {
      ...base,
      dueDate: customerDueDate(customerId, base.issueDate),
    },
    partLines,
  );
  const result = await createInvoiceRecord(draft);
  if (!result.ok) return result;

  let invoice = result.invoice;
  // Someone else invoiced this job first: the server handed back theirs.
  if (!result.created) {
    invoice = await withJustUsedParts(
      invoice,
      jobId,
      opts?.justUsedMovementIds,
    );
  }
  const latestJob = getJob(jobId);
  const earlierOnly = returnVisitWaiting(job);
  if (laterVisit && (result.created || (earlierOnly && !invoiceForCurrentVisit([invoice], job)))) {
    linkInvoicedVisits(jobId, invoice.id, earlierOnly);
  } else if (latestJob && latestJob.invoiceId !== invoice.id) {
    upsertJob({ ...latestJob, invoiceId: invoice.id });
  }
  return { invoice, created: result.created, ok: true };
}

const laterVisitBilling = new Map<string, Promise<CreateOrOpenInvoiceResult>>();

async function addVisitToDraft(
  draft: Invoice,
  jobId: string,
  lines: InvoiceLineItem[],
): Promise<CreateOrOpenInvoiceResult> {
  const prefix = visitLinePrefix(getJob(jobId)?.currentVisitIndex || 1);
  const hasVisit = (invoice: Invoice) =>
    invoice.lineItems.some((line) => line.id?.startsWith(prefix));
  const current = getInvoicesSnapshot().invoices.find((row) => row.id === draft.id) ?? draft;
  if (!hasVisit(current)) {
    const work = current.lineItems.filter((line) => !line.isRetention);
    const held = current.lineItems.filter((line) => line.isRetention);
    const recorded = billedJobItemsOf(current);
    upsertInvoice({
      ...current,
      ...(recorded ? { billedJobItems: [...new Set([...recorded, ...billedItemsOn(lines)])] } : {}),
      lineItems: [
        ...work.filter((line) => line.description.trim() || line.unitCents !== 0),
        ...lines,
        ...held,
      ],
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
  }
  let saved = getInvoicesSnapshot().invoices.find((row) => row.id === current.id) ?? current;
  if (getWorkspaceState().orgId) {
    try {
      const stored = (await loadInvoicesForJob(jobId)).find((row) => row.id === current.id);
      if (stored) saved = { ...saved, ...stored, notes: saved.notes, activity: saved.activity };
    } catch {
      saved = current;
    }
  }
  if (!hasVisit(saved)) {
    return {
      invoice: saved,
      created: false,
      ok: false,
      reason: `This visit wasn't added to ${formatInvoiceNumber(saved.number)}. Try again.`,
    };
  }
  linkInvoicedVisits(jobId, saved.id);
  return { invoice: saved, created: false, ok: true };
}

/**
 * Bill a finished later visit when the job already has an invoice.
 * Null hands the job to the usual one-invoice path.
 */
async function billLaterVisit(
  jobId: string,
  justUsedMovementIds: string[] | undefined,
): Promise<CreateOrOpenInvoiceResult | null> {
  const job = getJob(jobId);
  if (!job?.customerId) return null;
  const { invoices } = getInvoicesSnapshot();
  const live = invoices
    .filter((invoice) => isWorkInvoice(invoice, jobId))
    .sort((a, b) => (b.visitIndex ?? 1) - (a.visitIndex ?? 1));
  if (!live.length) return null;

  const covering = invoiceForCurrentVisit(invoices, job);
  if (covering) {
    if (job.invoiceId !== covering.id) linkInvoicedVisits(jobId, covering.id);
    const invoice = await withJustUsedParts(covering, jobId, justUsedMovementIds);
    return { invoice, created: false, ok: true };
  }
  if (job.status !== "done") return { invoice: live[0], created: false, ok: true };

  const laborRateCents = laborRateCentsFor(
    getCustomersSnapshot().customers.find((item) => item.id === job.customerId),
  );
  if (laborRateCents == null && billableLaborHours(job) > 0) {
    return { invoice: emptyInvoice(), created: false, ok: false, reason: LABOR_RATE_MISSING_REASON };
  }
  const visitIndex = job.currentVisitIndex;
  const lines = newWorkLines(job, invoices, laborRateCents ?? 0);
  let partLines: InvoiceLineItem[];
  try {
    partLines =
      job.billingType === "flat_rate"
        ? []
        : (await loadUnbilledPartLines(jobId, lines)).map((line) => ({
            ...line,
            id: `${visitLinePrefix(visitIndex)}${line.id}`,
          }));
  } catch {
    return {
      invoice: emptyInvoice(),
      created: false,
      ok: false,
      reason: "Couldn't load the parts used on this job, so no invoice was created. Try again.",
    };
  }
  const work = [...lines, ...partLines];
  if (!work.length) {
    upsertJob({ ...(getJob(jobId) ?? job), invoiceId: live[0].id });
    return { invoice: live[0], created: false, ok: true };
  }

  const draft = live.find(canAddPartLines);
  if (draft) return addVisitToDraft(draft, jobId, work);

  const sourceQuote = quoteForJob(job, getWorkspaceState().quotes);
  const base = emptyInvoice({
    customerId: job.customerId,
    siteId: job.siteId,
    jobId,
    visitIndex,
    lineItems: work,
    billedJobItems: billedItemsOn(work),
    notes: [`Visit ${visitIndex} on this job.`, job.visitNotes, job.internalNotes]
      .map((value) => value.trim())
      .filter(Boolean)
      .join("\n"),
    memo: job.customerReportNotes || "",
    taxRateBps: taxRateForJobQuote(sourceQuote, 875),
  });
  const result = await createInvoiceRecord({
    ...base,
    dueDate: customerDueDate(job.customerId, base.issueDate),
  });
  if (!result.ok) return result;
  if (!result.created) {
    const theirs = result.invoice;
    if (!invoiceForCurrentVisit([theirs], job) && canAddPartLines(theirs)) {
      return addVisitToDraft(theirs, jobId, work);
    }
    linkInvoicedVisits(jobId, theirs.id);
    return { invoice: theirs, created: false, ok: true };
  }
  linkInvoicedVisits(jobId, result.invoice.id);
  return result;
}

/**
 * Create a new invoice. With a workspace org the database assigns the number
 * (create_invoice RPC) and the saved row is returned; a job that already has
 * a live invoice gets that one back with created=false. Local/demo mode
 * numbers in the browser as before.
 */
export async function createInvoiceRecord(
  invoice: Invoice,
): Promise<CreateOrOpenInvoiceResult> {
  const local = !getWorkspaceState().orgId;
  const toSave = local ? { ...invoice, number: allocateInvoiceNumber() } : invoice;
  const result = await workspaceCreateInvoice(toSave);
  if (!result.ok) {
    return {
      invoice,
      created: false,
      ok: false,
      reason: `Invoice didn't save: ${result.reason}`,
    };
  }
  const saved = result.invoice;
  if (!local && saved.number >= getSettingsSnapshot().nextInvoiceNumber) {
    // Keeps the "Next number" hint current; the server ignores it below max+1.
    saveSettings({ nextInvoiceNumber: saved.number + 1 });
  }
  if (typeof window !== "undefined") {
    void syncCustomerUnpaid(saved.customerId);
  }
  if (result.created) {
    void import("@/lib/flow").then(({ flowEmitInvoiceCreated }) =>
      flowEmitInvoiceCreated(saved),
    );
  }
  return { invoice: saved, created: result.created, ok: true };
}

export function findInvoiceForJob(jobId: string): Invoice | null {
  const { invoices } = getInvoicesSnapshot();
  const job = getJob(jobId);
  if (job?.invoiceId) {
    const linked = invoices.find((item) => item.id === job.invoiceId);
    if (linked) return linked;
  }
  return (
    invoices.find((item) => item.jobId === jobId && !item.changeOrderId) ?? null
  );
}

/**
 * Local/demo mode only: next invoice number from the browser's settings.
 * With a workspace org the create_invoice RPC assigns numbers instead.
 */
export function allocateInvoiceNumber(): number {
  const settings = getSettingsSnapshot();
  // The setting can lag behind existing rows (the demo seed starts it at 321
  // while seeding #321/#322), which makes the insert hit the per-org unique
  // number constraint. Never hand out a number at or below one in use.
  const highest = getInvoicesSnapshot().invoices.reduce(
    (max, invoice) => Math.max(max, invoice.number),
    0,
  );
  const number = Math.max(settings.nextInvoiceNumber || 1, highest + 1);
  saveSettings({ nextInvoiceNumber: number + 1 });
  return number;
}

/**
 * Highest invoice number already issued. Selects only `number` (limit 1)
 * so Settings can show the next number without loading every invoice.
 */
export async function loadHighestInvoiceNumber(): Promise<number> {
  const localHighest = getInvoicesSnapshot().invoices.reduce(
    (max, invoice) => Math.max(max, invoice.number),
    0,
  );
  const { orgId } = getWorkspaceState();
  if (!orgId) return localHighest;
  try {
    const { data, error } = await workspaceClient()
      .from("invoices")
      .select("number")
      .eq("organization_id", orgId)
      .order("number", { ascending: false })
      .limit(1);
    if (error) return localHighest;
    const row = Array.isArray(data) ? data[0] : data;
    const remote = Number(
      row && typeof row === "object" && "number" in row ? row.number : 0,
    );
    return Math.max(localHighest, Number.isFinite(remote) ? remote : 0);
  } catch {
    return localHighest;
  }
}

/** The number the next invoice will actually get, even if the setting lags. */
export function nextInvoiceNumberToShow(
  settingsNumber: number,
  invoices: Array<{ number: number }>,
): number {
  const highest = invoices.reduce((max, invoice) => Math.max(max, invoice.number), 0);
  return Math.max(settingsNumber || 1, highest + 1);
}

export function markInvoiceSent(
  invoice: Invoice,
  via: InvoiceSendChannel = "email",
  opts?: { live?: boolean; to?: string | null },
): Invoice {
  const next = invoiceAsSent(invoice, via, opts);
  void import("@/lib/flow").then(({ flowEmitInvoiceStatus }) =>
    flowEmitInvoiceStatus(next, "invoice.sent"),
  );
  return next;
}

/**
 * The invoice as it looks once sent: status, sent stamp and an activity line.
 * Pure (no state, no events) so the server send route can use it too.
 */
export function invoiceAsSent(
  invoice: Invoice,
  via: InvoiceSendChannel = "email",
  opts?: { live?: boolean; to?: string | null },
): Invoice {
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
  return appendInvoiceActivity(
    {
      ...invoice,
      status: "sent",
      sentAt: invoice.sentAt ?? now,
      sentVia: via,
      paidAt: null,
      updatedAt: now,
    },
    label,
  );
}

function markInvoiceVoid(invoice: Invoice): Invoice {
  return appendInvoiceActivity(
    {
      ...invoice,
      status: "void",
      paidAt: null,
      paymentMethod: null,
      paymentIntentId: null,
      updatedAt: new Date().toISOString(),
    },
    "Voided",
  );
}

/** Save the void first. The invoice on screen stays as it was until that save succeeds. */
export async function voidInvoice(
  invoice: Invoice,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const next = markInvoiceVoid(invoice);
  const result = await workspaceVoidInvoice(next);
  if (!result.ok) return result;
  void import("@/lib/flow").then(({ flowEmitInvoiceStatus }) =>
    flowEmitInvoiceStatus(next, "invoice.voided"),
  );
  if (typeof window !== "undefined") {
    void syncCustomerUnpaid(next.customerId);
  }
  return result;
}

/** Preferred delivery channel for an invoice (text / email), with contact fallback. */
export type InvoiceDeliveryInfo = {
  channel: "text" | "email";
  label: string;
  ready: boolean;
  recipient: string;
  reason: string | null;
};

export function invoiceDeliveryInfo(
  customer: Customer | null | undefined,
): InvoiceDeliveryInfo {
  if (!customer) {
    return {
      channel: "email",
      label: "by email",
      ready: false,
      recipient: "",
      reason: "Customer missing",
    };
  }

  const phone = customer.phone.trim();
  const email = customer.email.trim();
  const prefersText = customer.deliveryPreference === "text";

  if (prefersText) {
    if (phone) {
      return {
        channel: "text",
        label: "by text",
        ready: true,
        recipient: phone,
        reason: null,
      };
    }
    if (email) {
      return {
        channel: "email",
        label: "by email",
        ready: true,
        recipient: email,
        reason: null,
      };
    }
  } else {
    if (email) {
      return {
        channel: "email",
        label: "by email",
        ready: true,
        recipient: email,
        reason: null,
      };
    }
    if (phone) {
      return {
        channel: "text",
        label: "by text",
        ready: true,
        recipient: phone,
        reason: null,
      };
    }
  }

  return {
    channel: prefersText ? "text" : "email",
    label: prefersText ? "by text" : "by email",
    ready: false,
    recipient: "",
    reason: "Add a phone or email to send",
  };
}

/** Draft invoices for active (non-archived) customers — Ready to Invoice queue. */
/** Draft invoices only. Batch send does not create a new invoice from a job. */
export function readyToInvoiceList(
  invoices: Invoice[],
  customers: Customer[],
  today = todayIsoDate(),
): Invoice[] {
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  return invoices
    .filter((invoice) => {
      if (effectiveStatus(invoice, today) !== "draft") return false;
      const customer = customerById.get(invoice.customerId);
      if (!customer || customer.archived) return false;
      return true;
    })
    .sort((a, b) => {
      const aReady = invoiceDeliveryInfo(customerById.get(a.customerId)).ready
        ? 0
        : 1;
      const bReady = invoiceDeliveryInfo(customerById.get(b.customerId)).ready
        ? 0
        : 1;
      if (aReady !== bReady) return aReady - bReady;
      return a.issueDate.localeCompare(b.issueDate) || a.number - b.number;
    });
}

export function readyToInvoiceSummary(
  invoices: Invoice[],
  customers: Customer[],
  today = todayIsoDate(),
) {
  const ready = readyToInvoiceList(invoices, customers, today).filter(
    (invoice) => !invoice.lineItems.some(lineNeedsPrice),
  );
  const customerIds = new Set(ready.map((invoice) => invoice.customerId));
  const totalCents = ready.reduce(
    (sum, invoice) => sum + invoiceTotalCents(invoice),
    0,
  );
  return {
    invoices: ready,
    draftCount: ready.length,
    customerCount: customerIds.size,
    totalCents,
  };
}

export type BatchSendOutcome = {
  sent: Array<{
    invoiceId: string;
    number: number;
    channel: "text" | "email";
    recipient: string;
    totalCents: number;
    quickbooksMessage?: string;
  }>;
  skipped: Array<{
    invoiceId: string;
    number: number;
    reason: string;
  }>;
  totalCents: number;
  sentAt: string;
};

/**
 * Send selected draft invoices (email → live Resend; SMS → live Twilio).
 * Skips archived customers and drafts with no contact.
 */
export async function sendInvoiceBatch(
  invoiceIds: string[],
  customers: Customer[],
): Promise<BatchSendOutcome> {
  const { deliverInvoiceSend } = await import("@/lib/invoice-send");
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const { invoices } = getInvoicesSnapshot();
  const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const sent: BatchSendOutcome["sent"] = [];
  const skipped: BatchSendOutcome["skipped"] = [];
  const sentAt = new Date().toISOString();

  for (const id of invoiceIds) {
    const invoice = byId.get(id);
    if (!invoice) {
      skipped.push({ invoiceId: id, number: 0, reason: "Invoice not found" });
      continue;
    }
    if (effectiveStatus(invoice) !== "draft") {
      skipped.push({
        invoiceId: id,
        number: invoice.number,
        reason: "Already sent or closed",
      });
      continue;
    }
    const customer = customerById.get(invoice.customerId) ?? null;
    if (!customer || customer.archived) {
      skipped.push({
        invoiceId: id,
        number: invoice.number,
        reason: "Customer is archived",
      });
      continue;
    }
    const delivery = invoiceDeliveryInfo(customer);
    if (!delivery.ready) {
      skipped.push({
        invoiceId: id,
        number: invoice.number,
        reason: delivery.reason ?? "No phone or email on file — still a draft",
      });
      continue;
    }

    const missingParts = await missingPartsReason(invoice);
    if (missingParts) {
      skipped.push({
        invoiceId: id,
        number: invoice.number,
        reason: missingParts,
      });
      continue;
    }

    const channel = delivery.channel === "text" ? "sms" : "email";
    const result = await deliverInvoiceSend({
      invoice,
      customer,
      channel,
      draftOnly: true,
    });
    if (!result.ok || !result.invoice) {
      skipped.push({
        invoiceId: invoice.id,
        number: invoice.number,
        reason: result.message || "Send failed",
      });
      continue;
    }

    sent.push({
      invoiceId: result.invoice.id,
      number: result.invoice.number,
      channel: delivery.channel,
      recipient: delivery.recipient,
      totalCents: invoiceTotalCents(result.invoice),
      ...(result.quickbooks &&
      (result.quickbooks.outcome === "failed" || result.quickbooks.outcome === "pending")
        ? { quickbooksMessage: result.quickbooks.message }
        : {}),
    });
  }

  return {
    sent,
    skipped,
    totalCents: sent.reduce((sum, row) => sum + row.totalCents, 0),
    sentAt,
  };
}

export type InvoiceStatusFilter =
  | "draft"
  | "sent"
  | "paid"
  | "overdue"
  | "void"
  | "unpaid";

export type InvoiceSortKey =
  | "newest"
  | "oldest"
  | "due_soon"
  | "highest"
  | "lowest"
  | "number";

export function filterInvoices(
  invoices: Invoice[],
  query: string,
  filters: InvoiceStatusFilter[],
  sort: InvoiceSortKey,
  customers: Customer[],
  today = todayIsoDate(),
): Invoice[] {
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const q = query.trim().toLowerCase();

  let list = invoices.filter((invoice) => {
    const status = effectiveStatus(invoice, today);
    const statusOk =
      filters.length === 0
        ? status !== "void"
        : filters.some((filter) => {
            if (filter === "unpaid") return status === "sent" || status === "overdue";
            return status === filter;
          });
    if (!statusOk) return false;
    if (!q) return true;

    const customer = customerById.get(invoice.customerId);
    const site = customer?.sites.find((item) => item.id === invoice.siteId);
    const job = invoice.jobId ? getJob(invoice.jobId) : undefined;
    const haystack = [
      formatInvoiceNumber(invoice.number),
      String(invoice.number),
      customer ? displayName(customer) : "",
      customer?.companyName ?? "",
      customer?.email ?? "",
      site?.name ?? "",
      site?.line1 ?? "",
      invoice.memo,
      invoice.notes,
      job?.title ?? "",
      job?.service ?? "",
      invoice.jobId ?? "",
      ...invoice.lineItems.map((line) => line.description),
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });

  list = [...list].sort((a, b) => {
    switch (sort) {
      case "oldest":
        return a.issueDate.localeCompare(b.issueDate) || a.number - b.number;
      case "due_soon":
        return a.dueDate.localeCompare(b.dueDate) || a.number - b.number;
      case "highest":
        return invoiceTotalCents(b) - invoiceTotalCents(a);
      case "lowest":
        return invoiceTotalCents(a) - invoiceTotalCents(b);
      case "number":
        return b.number - a.number;
      case "newest":
      default:
        return b.issueDate.localeCompare(a.issueDate) || b.number - a.number;
    }
  });

  return list;
}

export function arSummary(invoices: Invoice[], today = todayIsoDate()) {
  let unpaidCents = 0;
  let overdueCents = 0;
  let paidCents = 0;
  let draftCount = 0;

  for (const invoice of invoices) {
    const status = effectiveStatus(invoice, today);
    const balance = invoiceBalanceCents(invoice);
    if (status === "draft") draftCount += 1;
    if (status === "sent") unpaidCents += balance;
    if (status === "overdue") {
      unpaidCents += balance;
      overdueCents += balance;
    }
    if (status === "paid") paidCents += invoiceTotalCents(invoice);
    else if (status !== "void") paidCents += invoicePaidCents(invoice);
  }

  return { unpaidCents, overdueCents, paidCents, draftCount };
}

/** Calendar-day delta between ISO dates (YYYY-MM-DD), positive when `later` is after `earlier`. */
export function isoDateDiffDays(earlier: string, later: string): number {
  const [ey, em, ed] = earlier.split("-").map(Number);
  const [ly, lm, ld] = later.split("-").map(Number);
  if (!ey || !em || !ed || !ly || !lm || !ld) return 0;
  const a = Date.UTC(ey, em - 1, ed);
  const b = Date.UTC(ly, lm - 1, ld);
  return Math.round((b - a) / 86_400_000);
}

export type ArAgingBucket = {
  id: "current" | "d1_30" | "d31_60" | "d61_plus";
  label: string;
  cents: number;
  count: number;
};

/** Unpaid/overdue AR aging by days past due — UI only, mock pay counts when paid. */
export function arAgingSummary(
  invoices: Invoice[],
  today = todayIsoDate(),
): ArAgingBucket[] {
  const buckets: Record<ArAgingBucket["id"], ArAgingBucket> = {
    current: { id: "current", label: "Current", cents: 0, count: 0 },
    d1_30: { id: "d1_30", label: "1–30", cents: 0, count: 0 },
    d31_60: { id: "d31_60", label: "31–60", cents: 0, count: 0 },
    d61_plus: { id: "d61_plus", label: "61+", cents: 0, count: 0 },
  };

  for (const invoice of invoices) {
    const status = effectiveStatus(invoice, today);
    if (status !== "sent" && status !== "overdue") continue;
    const total = invoiceBalanceCents(invoice);
    const daysPast = isoDateDiffDays(invoice.dueDate, today);
    let key: ArAgingBucket["id"] = "current";
    if (daysPast >= 61) key = "d61_plus";
    else if (daysPast >= 31) key = "d31_60";
    else if (daysPast >= 1) key = "d1_30";
    buckets[key].cents += total;
    buckets[key].count += 1;
  }

  return [buckets.current, buckets.d1_30, buckets.d31_60, buckets.d61_plus];
}

export function parseMoneyInput(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function moneyInputValue(cents: number): string {
  if (!Number.isFinite(cents) || cents === 0) return "";
  return (cents / 100).toFixed(2);
}

export function parseTaxPercentInput(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function taxPercentInputValue(bps: number): string {
  if (!Number.isFinite(bps) || bps === 0) return "0";
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(2);
}
