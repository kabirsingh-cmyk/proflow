import {
  getCustomersSnapshot,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";
import {
  effectiveStatus,
  findInvoiceForJob,
  formatMoney,
  getInvoicesSnapshot,
  type Invoice,
  type PaymentMethod,
} from "@/lib/invoices";
import {
  applyApprovalSelections,
  effectiveStatus as quoteEffectiveStatus,
  getQuotesSnapshot,
  isChangeOrder,
  markQuoteAccepted,
  markQuoteDeclined,
  quoteHasTiers,
  upsertQuote,
  type Quote,
  type QuoteTier,
} from "@/lib/quotes";
import {
  getJob,
  getScheduleSnapshot,
  type Job,
} from "@/lib/schedule";
import {
  UNREADY_SETTINGS,
  getSettingsSnapshot,
  type WorkspaceSettings,
} from "@/lib/settings";
import { isOfficeOrAbove } from "@/lib/permissions";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceReloadQuote,
  workspaceShowQuote,
} from "@/lib/workspace/store";
import { quoteFromRow } from "@/lib/workspace/mappers";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const PORTAL_CUSTOMER_KEY = "proflow.portal.customerId";
export const PORTAL_CHANGE_EVENT = "proflow-portal-change";

export type PortalContext = {
  customer: Customer | null;
  customers: Customer[];
  jobs: Job[];
  quotes: Quote[];
  invoices: Invoice[];
  settings: WorkspaceSettings;
  businessName: string;
  canPickCustomer: boolean;
  portalOnly: boolean;
  owedCents: number;
};

function emitPortalChange() {
  cachedPortalContext = null;
  cachedPortalKey = "";
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PORTAL_CHANGE_EVENT));
}

export function subscribePortal(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(PORTAL_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  const unsubWs = subscribeWorkspace(handler);
  return () => {
    window.removeEventListener(PORTAL_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
    unsubWs();
  };
}

export function readPortalCustomerId(): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(PORTAL_CUSTOMER_KEY);
  return raw && raw.trim() ? raw.trim() : null;
}

export function setPortalCustomerId(customerId: string | null) {
  if (typeof window === "undefined") return;
  if (customerId) {
    window.localStorage.setItem(PORTAL_CUSTOMER_KEY, customerId);
  } else {
    window.localStorage.removeItem(PORTAL_CUSTOMER_KEY);
  }
  emitPortalChange();
}

function customerVisibleInvoices(customerId: string): Invoice[] {
  return getInvoicesSnapshot().invoices.filter(
    (invoice) =>
      invoice.customerId === customerId &&
      effectiveStatus(invoice) !== "draft" &&
      effectiveStatus(invoice) !== "void",
  );
}

function customerVisibleQuotes(customerId: string): Quote[] {
  return getQuotesSnapshot().quotes.filter(
    (quote) =>
      quote.customerId === customerId &&
      quoteEffectiveStatus(quote) !== "draft" &&
      quoteEffectiveStatus(quote) !== "void",
  );
}

function customerJobs(customerId: string): Job[] {
  return getScheduleSnapshot().jobs.filter(
    (job) => job.customerId === customerId && job.kind !== "stop",
  );
}

export function resolvePortalCustomer(
  preferCustomerId?: string | null,
): Customer | null {
  const { customers } = getCustomersSnapshot();
  const workspace = getWorkspaceState();
  const active = customers.filter((customer) => !customer.archived);

  if (preferCustomerId) {
    const match = active.find((customer) => customer.id === preferCustomerId);
    if (match) return match;
  }

  if (workspace.userId) {
    const linked = active.find(
      (customer) => customer.authUserId === workspace.userId,
    );
    if (linked) return linked;
  }

  const stored = readPortalCustomerId();
  if (stored) {
    const match = active.find((customer) => customer.id === stored);
    if (match) return match;
  }

  // Local preview / staff walkthrough: default to Harborview (cus-chen) demo.
  if (!workspace.orgId || workspace.portalOnly) {
    return active.find((customer) => customer.id === "cus-chen") ?? active[0] ?? null;
  }

  // Staff with membership but no pick yet — still default for shell demos.
  if (isOfficeOrAbove(workspace.membershipRole)) {
    return active.find((customer) => customer.id === "cus-chen") ?? active[0] ?? null;
  }

  return null;
}

let cachedPortalContext: PortalContext | null = null;
let cachedPortalKey = "";

function portalCacheKey(preferCustomerId?: string | null): string {
  const workspace = getWorkspaceState();
  return [
    preferCustomerId ?? "",
    readPortalCustomerId() ?? "",
    workspace.updatedAt ?? "",
    workspace.userId ?? "",
    workspace.portalOnly ? "1" : "0",
    workspace.membershipRole ?? "",
  ].join("|");
}

export function getPortalContext(
  preferCustomerId?: string | null,
): PortalContext {
  const key = portalCacheKey(preferCustomerId);
  if (cachedPortalContext && cachedPortalKey === key) {
    return cachedPortalContext;
  }

  const workspace = getWorkspaceState();
  const settings = getSettingsSnapshot();
  const { customers } = getCustomersSnapshot();
  const customer = resolvePortalCustomer(preferCustomerId);
  const customerId = customer?.id ?? "";
  const invoices = customerId ? customerVisibleInvoices(customerId) : [];
  const owedCents = invoices
    .filter((invoice) => {
      const status = effectiveStatus(invoice);
      return status === "sent" || status === "overdue";
    })
    .reduce((sum, invoice) => {
      const subtotal = invoice.lineItems.reduce(
        (lineSum, line) =>
          lineSum + Math.round(line.quantity * line.unitCents),
        0,
      );
      return sum + subtotal + Math.round((subtotal * invoice.taxRateBps) / 10000);
    }, 0);

  cachedPortalContext = {
    customer,
    customers: customers.filter((item) => !item.archived),
    jobs: customerId ? customerJobs(customerId) : [],
    quotes: customerId ? customerVisibleQuotes(customerId) : [],
    invoices,
    settings,
    businessName:
      settings.businessName || workspace.orgName || "Your service provider",
    canPickCustomer:
      Boolean(workspace.portalOnly) === false &&
      (isOfficeOrAbove(workspace.membershipRole) || !workspace.orgId),
    portalOnly: Boolean(workspace.portalOnly),
    owedCents,
  };
  cachedPortalKey = key;
  return cachedPortalContext;
}

const SERVER_PORTAL_CONTEXT: PortalContext = {
  customer: null,
  customers: [],
  jobs: [],
  quotes: [],
  invoices: [],
  settings: UNREADY_SETTINGS,
  businessName: "Jobsflow",
  canPickCustomer: false,
  portalOnly: false,
  owedCents: 0,
};

export function getServerPortalContext(): PortalContext {
  return SERVER_PORTAL_CONTEXT;
}

export function paymentMethodLabel(method: PaymentMethod | null): string {
  switch (method) {
    case "stripe":
      return "Card";
    case "venmo":
      return "Venmo";
    case "cashapp":
      return "Cash App";
    case "paypal":
      return "PayPal";
    case "zelle":
      return "Zelle";
    case "cash":
      return "Cash";
    case "check":
      return "Check";
    case "manual":
      return "Manual";
    default:
      return "Payment";
  }
}

export type PortalQuoteReply =
  | { ok: true; quote: Quote }
  | { ok: false; reason: "quote_changed" | "failed"; quote: Quote };

async function reloadPortalQuote(quoteId: string): Promise<Quote | null> {
  try {
    return await workspaceReloadQuote(quoteId);
  } catch {
    return null;
  }
}

export async function portalRespondToQuote(
  quote: Quote,
  accept: boolean,
  opts?: {
    selectedOptionalIds?: ReadonlySet<string>;
    selectedTier?: QuoteTier;
  },
): Promise<PortalQuoteReply> {
  const withSelections = accept
    ? applyApprovalSelections(quote, {
        selectedTier:
          opts?.selectedTier && quoteHasTiers(quote)
            ? opts.selectedTier
            : undefined,
        selectedOptionalIds: opts?.selectedOptionalIds,
      })
    : quote;

  const workspace = getWorkspaceState();
  if (
    workspace.orgId &&
    workspace.userId &&
    workspace.portalOnly &&
    isSupabaseConfigured()
  ) {
    let saved: Quote | null = null;
    let changed = false;
    try {
      const selectedIds = accept
        ? withSelections.services.map((service) => service.id)
        : null;
      const expectedVersion = quote.version ?? null;
      if (isChangeOrder(quote)) {
        const res = await fetch(
          `/api/quotes/${encodeURIComponent(quote.id)}/portal-respond`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accept,
              selectedServiceIds: selectedIds,
              expectedVersion,
            }),
          },
        );
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          reason?: string;
          quote?: Quote;
        } | null;
        if (res.ok && json?.ok && json.quote) saved = json.quote;
        else changed = json?.reason === "quote_changed";
      } else {
        const supabase = createClient();
        const { data, error } = await supabase.rpc("portal_respond_to_quote", {
          p_quote_id: quote.id,
          p_accept: accept,
          p_selected_service_ids: selectedIds,
          p_expected_version: expectedVersion,
        });
        if (!error) {
          const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
          saved = row ? quoteFromRow(row) : quote;
        } else {
          changed = /quote changed/i.test(error.message ?? "");
        }
      }
    } catch {
      saved = null;
    }
    if (saved) {
      const fresh = await reloadPortalQuote(quote.id);
      if (fresh) return { ok: true, quote: fresh };
      workspaceShowQuote(saved);
      return { ok: true, quote: saved };
    }
    if (changed) {
      const fresh = await reloadPortalQuote(quote.id);
      if (fresh) return { ok: false, reason: "quote_changed", quote: fresh };
    }
    return { ok: false, reason: "failed", quote };
  }

  const next = accept
    ? markQuoteAccepted(withSelections, { approvedVia: "customer_portal" })
    : markQuoteDeclined(quote);
  upsertQuote(next);
  if (accept && isChangeOrder(next)) {
    const { applyChangeOrderLocally } = await import("@/lib/change-order-local");
    applyChangeOrderLocally(next);
  }
  return { ok: true, quote: next };
}

/** Staff / local preview: bind the demo portal customer to the signed-in user. */
export function linkPortalCustomerLocally(
  customerId: string,
  authUserId: string | null,
): Customer | null {
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === customerId,
  );
  if (!customer) return null;
  const next: Customer = {
    ...customer,
    authUserId,
    updatedAt: new Date().toISOString(),
  };
  upsertCustomer(next);
  setPortalCustomerId(customerId);
  return next;
}

export function portalJobTitle(job: Job): string {
  return job.title?.trim() || job.service?.trim() || "Visit";
}

export function portalOwedLabel(cents: number): string {
  return cents > 0 ? `You owe ${formatMoney(cents)}` : "You're all set";
}

export type PortalAttention = {
  openInvoiceCount: number;
  awaitingQuoteCount: number;
  nextJob: Job | null;
  usualPaymentMethod: PaymentMethod | null;
};

/** Compact home / nav attention counts for the linked customer. */
export function portalAttention(portal: PortalContext): PortalAttention {
  const openInvoiceCount = portal.invoices.filter((invoice) => {
    const status = effectiveStatus(invoice);
    return status === "sent" || status === "overdue";
  }).length;
  const awaitingQuoteCount = portal.quotes.filter((quote) => {
    const status = quoteEffectiveStatus(quote);
    return status === "sent" || status === "expired";
  }).length;
  const nextJob =
    portal.jobs
      .filter((job) => job.status !== "done" && job.status !== "cancelled")
      .sort((a, b) =>
        `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`),
      )[0] ?? null;

  const paidWithMethod = portal.invoices
    .filter(
      (invoice) =>
        effectiveStatus(invoice) === "paid" && invoice.paymentMethod,
    )
    .sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? ""));

  return {
    openInvoiceCount,
    awaitingQuoteCount,
    nextJob,
    usualPaymentMethod: paidWithMethod[0]?.paymentMethod ?? null,
  };
}

export function findPortalInvoice(invoiceId: string): Invoice | null {
  return (
    getInvoicesSnapshot().invoices.find((invoice) => invoice.id === invoiceId) ??
    null
  );
}

export function findPortalQuote(quoteId: string): Quote | null {
  return getQuotesSnapshot().quotes.find((quote) => quote.id === quoteId) ?? null;
}

export function findPortalJob(jobId: string): Job | null {
  return getJob(jobId) ?? null;
}

/** Invoice tied to an accepted quote via converted job, when office has billed. */
export function findPortalInvoiceForQuote(quote: Quote): Invoice | null {
  if (!quote.convertedJobId) return null;
  const job = getJob(quote.convertedJobId);
  if (job?.invoiceId) {
    const byJobLink = findPortalInvoice(job.invoiceId);
    if (byJobLink) return byJobLink;
  }
  return findInvoiceForJob(quote.convertedJobId);
}

export type QuoteNextStep = {
  kind: "pay_invoice" | "open_invoices" | "waiting_invoice" | "declined" | "review";
  title: string;
  body: string;
  invoice: Invoice | null;
  openInvoiceCount: number;
};

/** Coherent post-quote next step toward invoice / pay — no billing rebuild. */
export function portalQuoteNextStep(
  quote: Quote,
  invoices: Invoice[],
): QuoteNextStep {
  const status = quoteEffectiveStatus(quote);
  const related = findPortalInvoiceForQuote(quote);
  const open = invoices.filter((invoice) => {
    const invoiceStatus = effectiveStatus(invoice);
    return invoiceStatus === "sent" || invoiceStatus === "overdue";
  });

  if (status === "declined") {
    return {
      kind: "declined",
      title: "Quote declined",
      body: "No invoice will be created from this quote. Contact your provider if that was a mistake.",
      invoice: null,
      openInvoiceCount: open.length,
    };
  }

  if (status === "accepted") {
    if (related && effectiveStatus(related) !== "void") {
      const payable =
        effectiveStatus(related) === "sent" ||
        effectiveStatus(related) === "overdue";
      return {
        kind: "pay_invoice",
        title: payable ? "Invoice ready to pay" : "Invoice on this quote",
        body: payable
          ? "Your provider billed from this approved quote. Review and pay when ready."
          : "An invoice is linked to the job from this quote.",
        invoice: related,
        openInvoiceCount: open.length,
      };
    }
    if (open.length > 0) {
      return {
        kind: "open_invoices",
        title: "Next: check invoices",
        body: "Quote approved. You have open invoices on this account — pay those, or wait if a new invoice is still coming.",
        invoice: open[0] ?? null,
        openInvoiceCount: open.length,
      };
    }
    return {
      kind: "waiting_invoice",
      title: "Approved — invoice coming",
      body: "Thanks. Your provider will send an invoice when work is billed. It will show up under Invoices — nothing else to do here yet.",
      invoice: null,
      openInvoiceCount: 0,
    };
  }

  if (status === "sent" || status === "expired") {
    return {
      kind: "review",
      title: "Review this quote",
      body: "Approve to accept the work. After approval, invoices and pay options appear here when your provider bills.",
      invoice: null,
      openInvoiceCount: open.length,
    };
  }

  return {
    kind: "review",
    title: statusLabelSafe(status),
    body: "Quotes move to invoices after your provider bills the work.",
    invoice: null,
    openInvoiceCount: open.length,
  };
}

function statusLabelSafe(status: string): string {
  return status.replaceAll("_", " ");
}
