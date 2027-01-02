/**
 * Public customer record links. Tokens are made on the server and reused
 * when the same quote, invoice, or job is sent again.
 */

import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { siteAddress, type Site } from "@/lib/customers";
import { portalCreditMemoLine } from "@/lib/credit-memo-math";
import { invoiceWithCredits } from "@/lib/credit-memo-server";
import {
  invoiceBalanceCents,
  type Invoice,
} from "@/lib/invoices";
import { intuitEmailPayUrl } from "@/lib/notify/email-pay-url";
import { isChangeOrder } from "@/lib/change-orders";
import type { Quote } from "@/lib/quotes";
import type { Job } from "@/lib/schedule";
import {
  CUSTOMER_LINK_OPEN_RATE_LIMIT,
  CUSTOMER_LINK_RATE_LIMIT,
} from "@/lib/rate-limit";
import { consumeSharedRateLimit } from "@/lib/shared-rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  invoiceFromRow,
  jobFromRow,
  quoteFromRow,
  settingsFromJson,
  siteFromRow,
} from "@/lib/workspace/mappers";

type Row = Record<string, unknown>;

export const CUSTOMER_LINK_UNAVAILABLE =
  "This link isn't available. Please contact the business.";

export type CustomerLinkKind = "quote" | "invoice" | "job";

export type CustomerLinkShop = {
  name: string;
  logoDataUrl: string | null;
  phone: string;
  email: string;
  showOverdueToCustomers: boolean;
};

export type CustomerLinkQuote = {
  id: string;
  number: number;
  kind: "quote" | "change_order";
  changeOrderNumber: number | null;
  jobTitle: string | null;
  jobPriceCents: number | null;
  status: Quote["status"];
  title: string;
  services: Quote["services"];
  customerMessage: string;
  terms: string;
  validUntil: string | null;
  depositCents: number;
  taxRateBps: number;
  acceptedAt: string | null;
  declinedAt: string | null;
  version: number;
};

export type CustomerLinkInvoice = {
  id: string;
  number: number;
  status: Invoice["status"];
  issueDate: string;
  dueDate: string;
  lineItems: Invoice["lineItems"];
  taxRateBps: number;
  taxCents: number | null;
  memo: string;
  amountPaidCents: number;
  creditAppliedCents: number;
  balanceCents: number;
  paidAt: string | null;
  paymentMethod: Invoice["paymentMethod"];
  payUrl: string | null;
  siteAddress: string | null;
  credits: string[];
};

export type CustomerLinkPhoto = { id: string; label: string; url: string | null };

export type CustomerLinkReport = {
  visitNumber: number;
  date: string;
  startTime: string;
  notes: string;
  afterPhotos: CustomerLinkPhoto[];
};

export type CustomerLinkJob = {
  id: string;
  title: string;
  service: string;
  status: Job["status"];
  date: string;
  startTime: string;
  address: string;
  siteAddress: string | null;
  reports: CustomerLinkReport[];
};

export type CustomerLinkView =
  | { kind: "quote"; shop: CustomerLinkShop; quote: CustomerLinkQuote }
  | { kind: "invoice"; shop: CustomerLinkShop; invoice: CustomerLinkInvoice }
  | { kind: "job"; shop: CustomerLinkShop; job: CustomerLinkJob };

export type CustomerLinkLoad =
  | { ok: true; view: CustomerLinkView }
  | { ok: false; status: 404 | 503 };

export const CUSTOMER_LINK_HEADERS = {
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
} as const;

export function newCustomerLinkToken(): string {
  return randomBytes(32).toString("base64url");
}

export function customerLinkPath(token: string): string {
  return `/c/${token}`;
}

function quoteCanShow(status: string): boolean {
  return status === "sent" || status === "accepted" || status === "declined" || status === "expired";
}

function invoiceCanShow(status: string): boolean {
  return status === "sent" || status === "overdue" || status === "paid";
}

function reportHasContent(notes: string, photos: Array<{ path?: string }>): boolean {
  return Boolean(notes.trim() || photos.length > 0);
}

function photoPathAllowed(path: string, organizationId: string, jobId: string): boolean {
  const prefix = `${organizationId}/${jobId}/after/`;
  return path.startsWith(prefix) && !path.includes("..") && !path.includes("//");
}

function missingLink(): CustomerLinkLoad {
  return { ok: false, status: 404 };
}

function failedLoad(): CustomerLinkLoad {
  return { ok: false, status: 503 };
}

async function siteLine(
  admin: SupabaseClient,
  organizationId: string,
  siteId: string | null | undefined,
): Promise<string | null> {
  if (!siteId) return null;
  const { data } = await admin
    .from("sites")
    .select("id, name, kind, line1, line2, city, state, zip, country, is_primary, is_billing")
    .eq("id", siteId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!data) return null;
  const site: Site = siteFromRow(data as Row);
  const line = siteAddress(site);
  return line === "No address" ? null : line;
}

async function shopFor(
  admin: SupabaseClient,
  organizationId: string,
): Promise<CustomerLinkShop | null | "error"> {
  const { data, error } = await admin
    .from("organizations")
    .select("name, settings")
    .eq("id", organizationId)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const settings = settingsFromJson((data as Row).settings);
  return {
    name:
      settings.businessName?.trim() ||
      String((data as Row).name ?? "").trim() ||
      "your service team",
    logoDataUrl: settings.logoDataUrl,
    phone: settings.businessPhone?.trim() || "",
    email: settings.businessEmail?.trim() || "",
    showOverdueToCustomers: settings.showOverdueToCustomers !== false,
  };
}

async function signedAfterPhotos(
  admin: SupabaseClient,
  organizationId: string,
  jobId: string,
  source: Array<{ id: string; label: string; path?: string }>,
): Promise<CustomerLinkPhoto[]> {
  const photos: CustomerLinkPhoto[] = [];
  for (const photo of source) {
    const path = typeof photo.path === "string" ? photo.path : "";
    if (!path || !photoPathAllowed(path, organizationId, jobId)) {
      photos.push({ id: photo.id, label: photo.label, url: null });
      continue;
    }
    const { data } = await admin.storage.from("visit-photos").createSignedUrl(path, 60 * 60);
    photos.push({
      id: photo.id,
      label: photo.label,
      url: data?.signedUrl ?? null,
    });
  }
  return photos;
}

async function publicReports(
  admin: SupabaseClient,
  organizationId: string,
  job: Job,
): Promise<CustomerLinkReport[]> {
  const currentVisitIndex = job.currentVisitIndex || 1;
  const reports: CustomerLinkReport[] = [];
  for (const visit of job.visits || []) {
    if (visit.index >= currentVisitIndex) continue;
    const notes = visit.customerReportNotes?.trim() || "";
    const photos = visit.afterPhotos || [];
    if (!reportHasContent(notes, photos)) continue;
    reports.push({
      visitNumber: visit.index,
      date: visit.date,
      startTime: visit.startTime,
      notes,
      afterPhotos: await signedAfterPhotos(admin, organizationId, job.id, photos),
    });
  }
  if (job.status === "done") {
    const notes = job.customerReportNotes?.trim() || "";
    const earlierIds = new Set(
      (job.visits || [])
        .filter((visit) => visit.index < currentVisitIndex)
        .flatMap((visit) => (visit.afterPhotos || []).map((photo) => photo.id)),
    );
    const photos = (job.afterPhotos || []).filter((photo) => !earlierIds.has(photo.id));
    if (reportHasContent(notes, photos)) {
      reports.push({
        visitNumber: currentVisitIndex,
        date: job.date,
        startTime: job.startTime,
        notes,
        afterPhotos: await signedAfterPhotos(admin, organizationId, job.id, photos),
      });
    }
  }
  reports.sort((a, b) => b.visitNumber - a.visitNumber);
  return reports;
}

function publicQuote(quote: Quote, jobTitle: string | null, jobPriceCents: number | null): CustomerLinkQuote {
  return {
    id: quote.id,
    number: quote.number,
    kind: isChangeOrder(quote) ? "change_order" : "quote",
    changeOrderNumber: quote.changeOrderNumber ?? null,
    jobTitle,
    jobPriceCents,
    status: quote.status,
    title: quote.title,
    services: quote.services.map((service) => ({
      id: service.id,
      name: service.name,
      description: service.description,
      quantity: service.quantity,
      unitCents: service.unitCents,
      scheduleNote: service.scheduleNote,
      priceBookItemId: null,
      itemType: service.itemType,
      optional: service.optional,
      tier: service.tier ?? null,
    })),
    customerMessage: quote.customerMessage,
    terms: quote.terms,
    validUntil: quote.validUntil,
    depositCents: quote.depositCents,
    taxRateBps: quote.taxRateBps,
    acceptedAt: quote.acceptedAt,
    declinedAt: quote.declinedAt,
    version: quote.version ?? 1,
  };
}

export async function customerRecordUrl(input: {
  origin: string;
  organizationId: string;
  kind: CustomerLinkKind;
  recordId: string;
  admin?: SupabaseClient | null;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const admin = input.admin === undefined ? createAdminClient() : input.admin;
  if (!admin) {
    return { ok: false, error: "Could not make a customer link" };
  }
  const origin = input.origin.replace(/\/$/, "");
  const existing = await admin
    .from("customer_links")
    .select("token")
    .eq("kind", input.kind)
    .eq("record_id", input.recordId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  if (existing.error) {
    return { ok: false, error: "Could not make a customer link" };
  }
  const existingToken =
    existing.data && typeof (existing.data as Row).token === "string"
      ? String((existing.data as Row).token)
      : "";
  if (existingToken) {
    return { ok: true, url: `${origin}${customerLinkPath(existingToken)}` };
  }

  const token = newCustomerLinkToken();
  const inserted = await admin
    .from("customer_links")
    .insert({
      token,
      organization_id: input.organizationId,
      kind: input.kind,
      record_id: input.recordId,
    })
    .select("token")
    .maybeSingle();
  if (!inserted.error && inserted.data && typeof (inserted.data as Row).token === "string") {
    return {
      ok: true,
      url: `${origin}${customerLinkPath(String((inserted.data as Row).token))}`,
    };
  }

  const raced = await admin
    .from("customer_links")
    .select("token")
    .eq("kind", input.kind)
    .eq("record_id", input.recordId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  const racedToken =
    raced.data && typeof (raced.data as Row).token === "string"
      ? String((raced.data as Row).token)
      : "";
  if (racedToken) {
    return { ok: true, url: `${origin}${customerLinkPath(racedToken)}` };
  }
  return { ok: false, error: "Could not make a customer link" };
}

export async function rateLimitCustomerLink(
  request: Request,
  kind: "open" | "answer" = "open",
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  const limit = kind === "answer" ? CUSTOMER_LINK_RATE_LIMIT : CUSTOMER_LINK_OPEN_RATE_LIMIT;
  return consumeSharedRateLimit({
    key: `customer-link-${kind}:${ip}`,
    limit: limit.limit,
    windowMs: limit.windowMs,
    admin: createAdminClient(),
  });
}

export async function loadCustomerLinkView(
  token: string,
  adminClient?: SupabaseClient | null,
): Promise<CustomerLinkLoad> {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 200) return missingLink();
  const admin = adminClient === undefined ? createAdminClient() : adminClient;
  if (!admin) return failedLoad();

  const { data: link, error } = await admin
    .from("customer_links")
    .select("token, organization_id, kind, record_id")
    .eq("token", trimmed)
    .maybeSingle();
  if (error) return failedLoad();
  if (!link) return missingLink();
  const organizationId = String((link as Row).organization_id ?? "");
  const kind = String((link as Row).kind ?? "");
  const recordId = String((link as Row).record_id ?? "");
  if (!organizationId || !recordId) return missingLink();

  const shop = await shopFor(admin, organizationId);
  if (shop === "error") return failedLoad();
  if (!shop) return missingLink();

  if (kind === "quote") {
    const { data, error: quoteError } = await admin
      .from("quotes")
      .select(
        "id, organization_id, number, customer_id, site_id, status, title, services, customer_message, terms, valid_until, deposit_cents, tax_rate_bps, kind, job_id, parent_quote_id, change_order_number, accepted_at, declined_at, version",
      )
      .eq("id", recordId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (quoteError) return failedLoad();
    if (!data) return missingLink();
    const quote = quoteFromRow(data as Row);
    if (!quoteCanShow(quote.status)) return missingLink();
    let jobTitle: string | null = null;
    let jobPriceCents: number | null = null;
    if (isChangeOrder(quote) && quote.jobId) {
      const job = await admin
        .from("jobs")
        .select("id, title, service, price_cents")
        .eq("id", quote.jobId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (job.error) return failedLoad();
      if (job.data) {
        const row = job.data as Row;
        jobTitle = String(row.title ?? "").trim() || String(row.service ?? "").trim() || "job";
        jobPriceCents = typeof row.price_cents === "number" ? row.price_cents : 0;
      }
    }
    return { ok: true, view: { kind: "quote", shop, quote: publicQuote(quote, jobTitle, jobPriceCents) } };
  }

  if (kind === "invoice") {
    const { data, error: invoiceError } = await admin
      .from("invoices")
      .select(
        "id, organization_id, number, customer_id, site_id, job_id, status, issue_date, due_date, line_items, tax_rate_bps, tax_cents, memo, amount_paid_cents, paid_at, payment_method, qbo_invoice_link, retention_bps",
      )
      .eq("id", recordId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (invoiceError) return failedLoad();
    if (!data) return missingLink();
    let invoice;
    try {
      invoice = await invoiceWithCredits(admin, organizationId, invoiceFromRow(data as Row));
    } catch {
      return failedLoad();
    }
    if (!invoiceCanShow(invoice.status)) return missingLink();
    const { data: memoRows, error: memoError } = await admin
      .from("credit_memos")
      .select("id, number, invoice_id, status, line_items, tax_rate_bps, issued_at")
      .eq("invoice_id", invoice.id)
      .eq("organization_id", organizationId)
      .eq("status", "issued");
    if (memoError) return failedLoad();
    const credits = ((memoRows ?? []) as Row[]).map((row) =>
      portalCreditMemoLine({
        number: Number(row.number ?? 0),
        lineItems: Array.isArray(row.line_items)
          ? (row.line_items as Array<{ description: string; quantity: number; unitCents: number }>)
          : [],
        taxRateBps: Number(row.tax_rate_bps ?? 0),
        issuedAt: typeof row.issued_at === "string" ? row.issued_at : null,
      }),
    );
    return {
      ok: true,
      view: {
        kind: "invoice",
        shop,
        invoice: {
          id: invoice.id,
          number: invoice.number,
          status: invoice.status,
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          lineItems: invoice.lineItems.map((line) => ({
            id: line.id,
            description: line.description,
            quantity: line.quantity,
            unitCents: line.unitCents,
            heading: line.heading,
            isRetention: line.isRetention,
            isRetentionRelease: line.isRetentionRelease,
            isDeposit: line.isDeposit,
            isCredit: line.isCredit,
          })),
          taxRateBps: invoice.taxRateBps,
          taxCents: invoice.taxCents ?? null,
          memo: invoice.memo,
          amountPaidCents: invoice.amountPaidCents ?? 0,
          creditAppliedCents: invoice.creditAppliedCents ?? 0,
          balanceCents: invoiceBalanceCents(invoice),
          paidAt: invoice.paidAt,
          paymentMethod: invoice.paymentMethod,
          payUrl: intuitEmailPayUrl(invoice.qboInvoiceLink) ?? null,
          siteAddress: await siteLine(admin, organizationId, invoice.siteId),
          credits,
        },
      },
    };
  }

  if (kind === "job") {
    const { data, error: jobError } = await admin
      .from("jobs")
      .select(
        "id, organization_id, kind, title, service, customer_id, site_id, address, date, start_time, status, customer_report_notes, after_photos, visits, current_visit_index",
      )
      .eq("id", recordId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (jobError) return failedLoad();
    if (!data) return missingLink();
    const job = jobFromRow(data as Row);
    if (job.kind !== "job") return missingLink();
    const reports = await publicReports(admin, organizationId, job);
    if (reports.length === 0) return missingLink();
    return {
      ok: true,
      view: {
        kind: "job",
        shop,
        job: {
          id: job.id,
          title: job.title,
          service: job.service,
          status: job.status,
          date: job.date,
          startTime: job.startTime,
          address: job.address,
          siteAddress: await siteLine(admin, organizationId, job.siteId),
          reports,
        },
      },
    };
  }

  return missingLink();
}

export function quoteTitleForSend(title: string | null | undefined): string {
  const trimmed = title?.trim() ?? "";
  if (!trimmed || trimmed === "New quote") return "your project";
  return trimmed;
}
