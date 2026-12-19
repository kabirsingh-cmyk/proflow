/**
 * Change orders — a Quote with kind "change_order" on a job.
 * Pure helpers so the server approval path and unit tests share the math.
 */

import type { JobPriceBookLine } from "@/lib/price-book";

export type QuoteKind = "quote" | "change_order";

export type ChangeOrderQuote = {
  id: string;
  kind?: QuoteKind | null;
  number: number;
  status: string;
  title: string;
  services: ChangeOrderService[];
  taxRateBps: number;
  jobId?: string | null;
  parentQuoteId?: string | null;
  changeOrderNumber?: number | null;
  customerId: string;
  siteId: string;
};

export type ChangeOrderService = {
  id: string;
  name: string;
  description: string;
  quantity: number;
  unitCents: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  optional?: boolean;
  tier?: string | null;
};

export type ChangeOrderJob = {
  id: string;
  title: string;
  service: string;
  priceCents: number | null;
  priceBookLines: JobPriceBookLine[];
  activity?: JobActivityEntry[];
  invoiceId: string | null;
  customerId: string | null;
  siteId: string | null;
};

export type JobActivityEntry = {
  id: string;
  at: string;
  label: string;
};

export type ChangeOrderInvoiceLine = {
  id: string;
  description: string;
  quantity: number;
  unitCents: number;
  priceBookItemId?: string | null;
  changeOrderId?: string | null;
  heading?: boolean;
};

export type ChangeOrderInvoice = {
  id: string;
  number: number;
  customerId: string;
  siteId: string | null;
  jobId: string | null;
  changeOrderId?: string | null;
  status: string;
  lineItems: ChangeOrderInvoiceLine[];
  taxRateBps: number;
  notes: string;
  memo: string;
  activity: { id: string; at: string; label: string }[];
  version?: number;
  updatedAt: string;
  qboSyncToken?: string | null;
};

export function parseQuoteKind(raw: unknown): QuoteKind {
  return raw === "change_order" ? "change_order" : "quote";
}

export function isChangeOrder(
  quote: Pick<ChangeOrderQuote, "kind"> | null | undefined,
): boolean {
  return quote?.kind === "change_order";
}

export function formatChangeOrderNumber(n: number): string {
  return `CO-${n}`;
}

/** "Q-1042 · CO-1" when the job has an original quote, otherwise "CO-1". */
export function formatChangeOrderLabel(
  changeOrder: Pick<ChangeOrderQuote, "changeOrderNumber" | "parentQuoteId">,
  parentNumber: number | null,
): string {
  const co = formatChangeOrderNumber(changeOrder.changeOrderNumber ?? 0);
  if (parentNumber != null && changeOrder.parentQuoteId) {
    return `Q-${String(parentNumber).padStart(4, "0")} · ${co}`;
  }
  return co;
}

export function formatSignedMoney(cents: number): string {
  const dollars = Math.abs(cents) / 100;
  const abs = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(dollars);
  if (cents > 0) return `+${abs}`;
  if (cents < 0) return `−${abs}`;
  return abs;
}

function serviceSubtotal(service: ChangeOrderService): number {
  const qty = Number.isFinite(service.quantity) ? service.quantity : 0;
  const unit = Number.isFinite(service.unitCents) ? service.unitCents : 0;
  return Math.round(qty * unit);
}

export function changeOrderSubtotalCents(
  quote: Pick<ChangeOrderQuote, "services">,
): number {
  return quote.services.reduce((sum, service) => sum + serviceSubtotal(service), 0);
}

export function changeOrderTaxCents(
  quote: Pick<ChangeOrderQuote, "services" | "taxRateBps">,
): number {
  const subtotal = changeOrderSubtotalCents(quote);
  const bps = Number.isFinite(quote.taxRateBps) ? quote.taxRateBps : 0;
  return Math.round((subtotal * bps) / 10000);
}

/** Net the customer is agreeing to, including tax. Credits are negative. */
export function changeOrderTotalCents(
  quote: Pick<ChangeOrderQuote, "services" | "taxRateBps">,
): number {
  return changeOrderSubtotalCents(quote) + changeOrderTaxCents(quote);
}

export function nextChangeOrderNumber(
  quotes: Pick<ChangeOrderQuote, "kind" | "jobId" | "changeOrderNumber">[],
  jobId: string,
): number {
  let max = 0;
  for (const quote of quotes) {
    if (quote.kind !== "change_order" || quote.jobId !== jobId) continue;
    const n = quote.changeOrderNumber ?? 0;
    if (n > max) max = n;
  }
  return max + 1;
}

export function approvedChangeOrdersForJob<T extends ChangeOrderQuote>(
  quotes: T[],
  jobId: string,
): T[] {
  return quotes
    .filter(
      (quote) =>
        quote.kind === "change_order" &&
        quote.jobId === jobId &&
        quote.status === "accepted",
    )
    .sort(
      (a, b) => (a.changeOrderNumber ?? 0) - (b.changeOrderNumber ?? 0),
    );
}

export function changeOrdersForJob<T extends ChangeOrderQuote>(
  quotes: T[],
  jobId: string,
): T[] {
  return quotes
    .filter((quote) => quote.kind === "change_order" && quote.jobId === jobId)
    .sort(
      (a, b) => (a.changeOrderNumber ?? 0) - (b.changeOrderNumber ?? 0),
    );
}

/**
 * Original, approved changes, and job total.
 * Pending, declined, and void change orders are left out of the change sum.
 */
export function jobChangeOrderTotals(
  job: Pick<ChangeOrderJob, "id" | "priceCents">,
  quotes: ChangeOrderQuote[],
  parentQuote: Pick<ChangeOrderQuote, "services" | "taxRateBps"> | null,
): { originalCents: number; approvedChangesCents: number; jobTotalCents: number } {
  const approved = approvedChangeOrdersForJob(quotes, job.id);
  const approvedChangesCents = approved.reduce(
    (sum, quote) => sum + changeOrderTotalCents(quote),
    0,
  );
  const originalCents = parentQuote
    ? changeOrderTotalCents({
        services: parentQuote.services,
        taxRateBps: parentQuote.taxRateBps,
      })
    : (job.priceCents ?? 0) - approvedChangesCents;
  return {
    originalCents,
    approvedChangesCents,
    jobTotalCents: originalCents + approvedChangesCents,
  };
}

export function changeOrderLineLabel(
  changeOrderNumber: number,
  lineName: string,
): string {
  return `${formatChangeOrderNumber(changeOrderNumber)}: ${lineName}`;
}

export function jobAlreadyHasChangeOrder(
  job: Pick<ChangeOrderJob, "priceBookLines">,
  changeOrderId: string,
): boolean {
  return (job.priceBookLines || []).some(
    (line) => line.changeOrderId === changeOrderId,
  );
}

export function changeOrderActivityLabel(
  changeOrderNumber: number,
  totalCents: number,
): string {
  return `Change order ${formatChangeOrderNumber(changeOrderNumber)} approved (${formatSignedMoney(totalCents)})`;
}

/** Lines copied onto the job. Idempotent callers skip when already present. */
export function changeOrderJobLines(
  quote: ChangeOrderQuote,
): JobPriceBookLine[] {
  const n = quote.changeOrderNumber ?? 0;
  return quote.services
    .filter((service) => service.name.trim() || service.unitCents)
    .map((service) => ({
      id: `pbl-co-${quote.id}-${service.id}`,
      priceBookItemId: service.priceBookItemId || "",
      name: changeOrderLineLabel(n, service.name.trim() || "Line"),
      description: service.description,
      quantity: service.quantity,
      unitCents: service.unitCents,
      itemType: service.itemType || "labor",
      changeOrderId: quote.id,
    }));
}

export function applyChangeOrderToJob(
  job: ChangeOrderJob,
  quote: ChangeOrderQuote,
  at = new Date().toISOString(),
): { job: ChangeOrderJob; applied: boolean } {
  if (jobAlreadyHasChangeOrder(job, quote.id)) {
    return { job, applied: false };
  }
  const lines = changeOrderJobLines(quote);
  const total = changeOrderTotalCents(quote);
  const label = changeOrderActivityLabel(quote.changeOrderNumber ?? 0, total);
  const activity = [...(job.activity ?? [])];
  if (!activity.some((entry) => entry.label === label)) {
    activity.push({
      id: `jact_${quote.id}`,
      at,
      label,
    });
  }
  return {
    applied: true,
    job: {
      ...job,
      priceBookLines: [...(job.priceBookLines || []), ...lines],
      priceCents: (job.priceCents ?? 0) + total,
      activity,
    },
  };
}

export function invoiceHasChangeOrder(
  invoice: Pick<ChangeOrderInvoice, "lineItems" | "changeOrderId">,
  changeOrderId: string,
): boolean {
  if (invoice.changeOrderId === changeOrderId) return true;
  return invoice.lineItems.some((line) => line.changeOrderId === changeOrderId);
}

export function changeOrderInvoiceLines(
  quote: ChangeOrderQuote,
): ChangeOrderInvoiceLine[] {
  const n = quote.changeOrderNumber ?? 0;
  const heading: ChangeOrderInvoiceLine = {
    id: `line-co-${quote.id}-head`,
    description: `Change order ${formatChangeOrderNumber(n)}`,
    quantity: 0,
    unitCents: 0,
    changeOrderId: quote.id,
    heading: true,
  };
  const lines = quote.services
    .filter((service) => service.name.trim() || service.unitCents)
    .map((service) => ({
      id: `line-co-${quote.id}-${service.id}`,
      description: service.description
        ? `${changeOrderLineLabel(n, service.name.trim() || "Line")} — ${service.description}`
        : changeOrderLineLabel(n, service.name.trim() || "Line"),
      quantity: service.quantity,
      unitCents: service.unitCents,
      priceBookItemId: service.priceBookItemId,
      changeOrderId: quote.id,
    }));
  return [heading, ...lines];
}

export function appendChangeOrderToDraftInvoice(
  invoice: ChangeOrderInvoice,
  quote: ChangeOrderQuote,
  at = new Date().toISOString(),
): { invoice: ChangeOrderInvoice; applied: boolean } {
  if (invoiceHasChangeOrder(invoice, quote.id)) {
    return { invoice, applied: false };
  }
  const total = changeOrderTotalCents(quote);
  const label = `Added change order ${formatChangeOrderNumber(quote.changeOrderNumber ?? 0)} (${formatSignedMoney(total)})`;
  return {
    applied: true,
    invoice: {
      ...invoice,
      lineItems: [...invoice.lineItems, ...changeOrderInvoiceLines(quote)],
      activity: [
        ...invoice.activity,
        { id: `iact_${quote.id}`, at, label },
      ],
      updatedAt: at,
    },
  };
}

export const CREDIT_ON_SENT_INVOICE_MESSAGE =
  "This job's invoice is already sent. Issue a credit or refund instead.";

export type ChangeOrderInvoicePlan =
  | { action: "none" }
  | { action: "update_draft"; invoiceId: string }
  | { action: "create_separate" }
  | { action: "create_credit_memo"; invoiceId: string }
  | { action: "blocked"; message: string };

export function planInvoiceForApprovedChangeOrder(
  invoices: ChangeOrderInvoice[],
  job: Pick<ChangeOrderJob, "id" | "invoiceId">,
  quote: ChangeOrderQuote,
): ChangeOrderInvoicePlan {
  const existingSeparate = invoices.find(
    (invoice) =>
      invoice.changeOrderId === quote.id && invoice.status !== "void",
  );
  if (existingSeparate) return { action: "none" };

  const primary =
    (job.invoiceId
      ? invoices.find(
          (invoice) =>
            invoice.id === job.invoiceId &&
            invoice.status !== "void" &&
            !invoice.changeOrderId,
        )
      : undefined) ??
    invoices.find(
      (invoice) =>
        invoice.jobId === job.id &&
        invoice.status !== "void" &&
        !invoice.changeOrderId,
    ) ??
    null;

  if (!primary) return { action: "none" };
  if (primary.status === "draft") {
    if (invoiceHasChangeOrder(primary, quote.id)) return { action: "none" };
    return { action: "update_draft", invoiceId: primary.id };
  }
  // sent, paid, overdue: leave that invoice alone. A credit becomes a draft
  // credit memo for the office to review. Never a negative invoice.
  if (changeOrderTotalCents(quote) < 0) {
    return { action: "create_credit_memo", invoiceId: primary.id };
  }
  return { action: "create_separate" };
}

export type ChangeOrderCreditMemoLine = {
  id: string;
  description: string;
  quantity: number;
  unitCents: number;
  priceBookItemId: string | null;
};

function taxedCreditTotal(subtotalCents: number, taxRateBps: number): number {
  return subtotalCents + Math.round((subtotalCents * taxRateBps) / 10000);
}

/**
 * One credit line for the change order's net credit.
 * Added lines are netted against removed lines, so +$200 and -$500 credits $300
 * before tax, not $700. The memo total, with the tax rate from
 * `changeOrderCreditMemoTaxRateBps`, equals `|changeOrderTotalCents(quote)|`.
 */
export function changeOrderCreditMemoLines(
  quote: ChangeOrderQuote,
): ChangeOrderCreditMemoLine[] {
  const total = changeOrderTotalCents(quote);
  if (total >= 0) return [];
  const creditTotal = -total;
  const taxRateBps = changeOrderCreditMemoTaxRateBps(quote);
  const unitCents =
    taxRateBps > 0 ? Math.abs(changeOrderSubtotalCents(quote)) : creditTotal;
  if (unitCents <= 0) return [];
  const n = quote.changeOrderNumber ?? 0;
  return [
    {
      id: `cml-co-${quote.id}-net`,
      description: `Credit for change order ${formatChangeOrderNumber(n)}`,
      quantity: 1,
      unitCents,
      priceBookItemId: null,
    },
  ];
}

/**
 * Tax rate stored on the credit memo. Uses the change order's rate when that
 * rate on the net subtotal reproduces the change order's net credit. Negative
 * half-cent tax rounds the other way, so those memos store the tax-inclusive
 * credit with a zero rate and still match the net credit exactly.
 */
export function changeOrderCreditMemoTaxRateBps(
  quote: Pick<ChangeOrderQuote, "services" | "taxRateBps">,
): number {
  const total = changeOrderTotalCents(quote);
  if (total >= 0) return 0;
  const bps = Number.isFinite(quote.taxRateBps) ? quote.taxRateBps : 0;
  if (bps <= 0) return 0;
  const subtotal = Math.abs(changeOrderSubtotalCents(quote));
  if (subtotal > 0 && taxedCreditTotal(subtotal, bps) === -total) return bps;
  return 0;
}

export function primaryInvoiceForJob<
  T extends { id: string; jobId: string | null; status: string; changeOrderId?: string | null },
>(invoices: T[], job: { id: string; invoiceId: string | null }): T | null {
  if (job.invoiceId) {
    const linked = invoices.find((item) => item.id === job.invoiceId);
    if (linked && linked.status !== "void" && !linked.changeOrderId) return linked;
  }
  return (
    invoices.find(
      (item) =>
        item.jobId === job.id && item.status !== "void" && !item.changeOrderId,
    ) ?? null
  );
}
