/**
 * F4 inbound pipeline: store message → thread via reply token → optional #14.2 triage.
 * No auto-replies. No auto-pause (D9).
 */

import {
  classifyInvoiceReply,
  type ReplyTriageClass,
  type ReplyTriageProposedAction,
} from "@/lib/ai/invoice-reply-triage";
import { isFeatureFlagEnabled } from "@/lib/ai/feature-flags";
import { createEntityId } from "@/lib/ids";
import {
  extractTokenFromAddress,
  lookupReplyToken,
} from "@/lib/inbound/tokens";
import { getResendApiKey } from "@/lib/resend/env";
import type { SupabaseClient } from "@supabase/supabase-js";

export type ReceivedEmailMeta = {
  emailId: string;
  from: string;
  to: string[];
  subject: string;
  createdAt?: string;
};

type ReceivedEmailBody = {
  text?: string | null;
  html?: string | null;
  from?: string | null;
  to?: string[] | null;
  subject?: string | null;
  created_at?: string | null;
};

function parseFrom(raw: string): { email: string; name: string } {
  const trimmed = raw.trim();
  const angled = trimmed.match(/^(.*)<([^>]+)>$/);
  if (angled) {
    return {
      name: angled[1]!.replace(/^["']|["']$/g, "").trim(),
      email: angled[2]!.trim().toLowerCase(),
    };
  }
  return { email: trimmed.toLowerCase(), name: "" };
}

function money(cents: number): string {
  return `$${(Math.max(0, cents) / 100).toFixed(2)}`;
}

function invoiceNumberLabel(number: unknown): string {
  const n = typeof number === "number" ? number : Number(number);
  if (!Number.isFinite(n)) return "Invoice";
  return `INV-${n}`;
}

function quoteNumberLabel(number: unknown): string {
  const n = typeof number === "number" ? number : Number(number);
  if (!Number.isFinite(n)) return "Quote";
  return `Q-${n}`;
}

function bodyPreview(text: string, max = 280): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1)}…`;
}

/** Consumer inboxes — domain match is too ambiguous to route on. */
const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
]);

async function fetchReceivedEmail(
  emailId: string,
): Promise<ReceivedEmailBody | null> {
  const apiKey = getResendApiKey();
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
      {
        headers: { Authorization: `Bearer ${apiKey}` },
      },
    );
    if (!res.ok) {
      console.error(
        "[inbound] fetch received email failed",
        res.status,
        await res.text().catch(() => ""),
      );
      return null;
    }
    return (await res.json()) as ReceivedEmailBody;
  } catch (error) {
    console.error("[inbound] fetch received email", error);
    return null;
  }
}

function findToken(addresses: string[]): string | null {
  for (const addr of addresses) {
    const token = extractTokenFromAddress(addr);
    if (token) return token;
  }
  return null;
}

function titleFor(
  classification: ReplyTriageClass,
  invoiceLabel: string,
  customer: string,
): string {
  switch (classification) {
    case "paid_already":
      return `Customer says paid — ${invoiceLabel} (${customer})`;
    case "dispute_amount":
      return `Amount dispute — ${invoiceLabel} (${customer})`;
    case "dispute_work":
      return `Work dispute — ${invoiceLabel} (${customer})`;
    case "asks_for_copy":
      return `Wants invoice copy — ${invoiceLabel} (${customer})`;
    case "promise_to_pay":
      return `Promise to pay — ${invoiceLabel} (${customer})`;
    default:
      return `Invoice reply — ${invoiceLabel} (${customer})`;
  }
}

function reasonFor(
  classification: ReplyTriageClass,
  summary: string,
  action: ReplyTriageProposedAction,
): string {
  const d9 =
    classification === "paid_already"
      ? " Reminders keep running until you Confirm pause (D9)."
      : "";
  const actionHint =
    action === "pause_reminders"
      ? " Confirm pauses chase reminders."
      : action === "send_copy"
        ? " Confirm acknowledges — attach/send the copy yourself."
        : action === "flag_call"
          ? " Confirm acknowledges — call the customer; pause reminders yourself if needed."
          : " Confirm acknowledges only — nothing is sent.";
  return `${summary}${d9}${actionHint}`;
}

function customerDisplayName(customer: {
  first_name?: unknown;
  last_name?: unknown;
  company_name?: unknown;
} | null): string {
  if (!customer) return "Customer";
  const company =
    typeof customer.company_name === "string" ? customer.company_name.trim() : "";
  const person = [customer.first_name, customer.last_name]
    .filter((p) => typeof p === "string" && String(p).trim())
    .map((p) => String(p).trim())
    .join(" ");
  if (company && person) return `${company} · ${person}`;
  return company || person || "Customer";
}

async function insertReplyTriageProposal(
  sb: SupabaseClient,
  opts: {
    organizationId: string;
    invoiceId: string;
    invoiceNumber: number;
    customerId: string;
    customerName: string;
    inboundMessageId: string;
    classification: ReplyTriageClass;
    summary: string;
    claimedPaidDate: string | null;
    claimedMethod: string | null;
    promiseDate: string | null;
    amountNote: string | null;
    proposedAction: ReplyTriageProposedAction;
    priority: number;
    aiRunId: string | null;
    subject: string;
    fromEmail: string;
  },
): Promise<string | null> {
  const fingerprint = `invoice.reply_triage:${opts.invoiceId}:${opts.inboundMessageId}`;
  const { data: existing } = await sb
    .from("backoffice_proposals")
    .select("id, status")
    .eq("organization_id", opts.organizationId)
    .eq("fingerprint", fingerprint)
    .in("status", ["pending", "confirmed", "rejected"])
    .maybeSingle();
  if (existing) return typeof existing.id === "string" ? existing.id : null;

  const id = createEntityId("boprop");
  const invoiceLabel = invoiceNumberLabel(opts.invoiceNumber);
  const payload = {
    title: titleFor(opts.classification, invoiceLabel, opts.customerName),
    invoiceId: opts.invoiceId,
    invoiceNumber: opts.invoiceNumber,
    customerId: opts.customerId,
    customerName: opts.customerName,
    inboundMessageId: opts.inboundMessageId,
    classification: opts.classification,
    summary: opts.summary,
    claimedPaidDate: opts.claimedPaidDate,
    claimedMethod: opts.claimedMethod,
    promiseDate: opts.promiseDate,
    amountNote: opts.amountNote,
    proposedAction: opts.proposedAction,
    triagePriority: opts.priority,
    subject: opts.subject,
    fromEmail: opts.fromEmail,
  };
  const row: Record<string, unknown> = {
    id,
    organization_id: opts.organizationId,
    skill: "invoice",
    type: "invoice.reply_triage",
    status: "pending",
    fingerprint,
    payload,
    reason: reasonFor(
      opts.classification,
      opts.summary,
      opts.proposedAction,
    ),
    confidence: 0.8,
    source: "system",
    source_flow_event_id: null,
    entity_type: "invoice",
    entity_id: opts.invoiceId,
    created_at: new Date().toISOString(),
    decided_at: null,
    decided_by: null,
    decision_note: null,
  };
  if (opts.aiRunId) row.ai_run_id = opts.aiRunId;

  const { error } = await sb.from("backoffice_proposals").insert(row);
  if (error) {
    if (error.code === "23505") return id;
    console.error("[inbound] proposal insert", error.message);
    return null;
  }
  return id;
}

async function insertQuoteReplyProposal(
  sb: SupabaseClient,
  opts: {
    organizationId: string;
    quoteId: string;
    quoteNumber: number;
    customerId: string | null;
    customerName: string;
    inboundMessageId: string;
    subject: string;
    fromEmail: string;
    bodyText: string;
  },
): Promise<string | null> {
  const fingerprint = `quote.reply_received:${opts.quoteId}:${opts.inboundMessageId}`;
  const { data: existing } = await sb
    .from("backoffice_proposals")
    .select("id")
    .eq("organization_id", opts.organizationId)
    .eq("fingerprint", fingerprint)
    .in("status", ["pending", "confirmed", "rejected"])
    .maybeSingle();
  if (existing) return typeof existing.id === "string" ? existing.id : null;

  const id = createEntityId("boprop");
  const quoteLabel = quoteNumberLabel(opts.quoteNumber);
  const preview = bodyPreview(opts.bodyText || opts.subject);
  const title = `Quote reply — ${quoteLabel} (${opts.customerName})`;
  const summary = preview
    ? `Customer replied to ${quoteLabel}. ${preview}`
    : `Customer replied to ${quoteLabel}. Open the quote to read the full message.`;
  const payload = {
    title,
    quoteId: opts.quoteId,
    quoteNumber: opts.quoteNumber,
    customerId: opts.customerId,
    customerName: opts.customerName,
    inboundMessageId: opts.inboundMessageId,
    summary,
    subject: opts.subject,
    fromEmail: opts.fromEmail,
    bodyPreview: preview || null,
  };
  const { error } = await sb.from("backoffice_proposals").insert({
    id,
    organization_id: opts.organizationId,
    skill: "quote",
    type: "quote.reply_received",
    status: "pending",
    fingerprint,
    payload,
    reason: `${summary} Confirm acknowledges only — nothing is sent.`,
    confidence: 0.9,
    source: "system",
    source_flow_event_id: null,
    entity_type: "quote",
    entity_id: opts.quoteId,
    created_at: new Date().toISOString(),
    decided_at: null,
    decided_by: null,
    decision_note: null,
  });
  if (error) {
    if (error.code === "23505") return id;
    console.error("[inbound] quote reply proposal", error.message);
    return null;
  }
  return id;
}

async function insertUnroutableProposal(
  sb: SupabaseClient,
  opts: {
    organizationId: string;
    inboundMessageId: string;
    customerId: string | null;
    customerName: string | null;
    subject: string;
    fromEmail: string;
    bodyText: string;
    reason: "unknown_sender" | "no_open_invoice" | "customer_only" | "ambiguous";
  },
): Promise<string | null> {
  const fingerprint = `inbound.unroutable:${opts.inboundMessageId}`;
  const { data: existing } = await sb
    .from("backoffice_proposals")
    .select("id")
    .eq("organization_id", opts.organizationId)
    .eq("fingerprint", fingerprint)
    .in("status", ["pending", "confirmed", "rejected"])
    .maybeSingle();
  if (existing) return typeof existing.id === "string" ? existing.id : null;

  const id = createEntityId("boprop");
  const preview = bodyPreview(opts.bodyText || opts.subject);
  const who = opts.fromEmail || "unknown sender";
  const title =
    opts.reason === "unknown_sender"
      ? `Unroutable reply from ${who}`
      : opts.customerName
        ? `Customer reply — ${opts.customerName} (no open invoice)`
        : `Unroutable reply from ${who}`;
  const summaryParts = [
    opts.reason === "unknown_sender"
      ? "Sender is not in your customer list — could not auto-thread."
      : opts.reason === "no_open_invoice"
        ? "Matched customer by email, but no open/unpaid invoice to attach."
        : opts.reason === "customer_only"
          ? "Matched customer by email; no invoice/quote thread."
          : "Could not uniquely route this reply.",
    preview ? preview : null,
  ].filter(Boolean);
  const summary = summaryParts.join(" ");
  const payload = {
    title,
    inboundMessageId: opts.inboundMessageId,
    customerId: opts.customerId,
    customerName: opts.customerName,
    summary,
    subject: opts.subject,
    fromEmail: opts.fromEmail,
    bodyPreview: preview || null,
    reason: opts.reason,
  };
  const { error } = await sb.from("backoffice_proposals").insert({
    id,
    organization_id: opts.organizationId,
    skill: "invoice",
    type: "inbound.unroutable",
    status: "pending",
    fingerprint,
    payload,
    reason: `${summary} Confirm clears the card — place the reply yourself.`,
    confidence: 0.7,
    source: "system",
    source_flow_event_id: null,
    entity_type: opts.customerId ? "customer" : null,
    entity_id: opts.customerId,
    created_at: new Date().toISOString(),
    decided_at: null,
    decided_by: null,
    decision_note: null,
  });
  if (error) {
    if (error.code === "23505") return id;
    console.error("[inbound] unroutable proposal", error.message);
    return null;
  }
  return id;
}

type ResolvedRoute = {
  organizationId: string;
  entityType: "invoice" | "quote" | "customer" | null;
  entityId: string | null;
  customerId: string | null;
  via: "token" | "from_email" | "unroutable";
  unroutableReason?:
    | "unknown_sender"
    | "no_open_invoice"
    | "customer_only"
    | "ambiguous";
};

/**
 * When Reply-To token is missing/unknown, try from_email → customer, then the
 * customer's most recent open/unpaid invoice (never paid — bug #33).
 */
async function resolveRouteFromSender(
  sb: SupabaseClient,
  fromEmail: string,
): Promise<ResolvedRoute | null> {
  const email = fromEmail.trim().toLowerCase();
  if (!email || !email.includes("@")) return null;

  const { data: customers, error } = await sb
    .from("customers")
    .select("id, organization_id, first_name, last_name, company_name, email")
    .ilike("email", email)
    .limit(10);
  if (error) {
    console.error("[inbound] from_email customer lookup", error.message);
    return null;
  }
  if (!customers?.length) return null;

  const orgIds = [
    ...new Set(
      customers
        .map((c) =>
          typeof c.organization_id === "string" ? c.organization_id : "",
        )
        .filter(Boolean),
    ),
  ];
  // Ambiguous cross-org match — do not guess.
  if (orgIds.length !== 1) {
    console.warn("[inbound] from_email matches multiple orgs", {
      fromEmail: email,
      orgCount: orgIds.length,
    });
    return null;
  }
  const organizationId = orgIds[0]!;
  const orgCustomers = customers.filter(
    (c) => c.organization_id === organizationId,
  );
  const customerIds = orgCustomers
    .map((c) => (typeof c.id === "string" ? c.id : ""))
    .filter(Boolean);
  if (!customerIds.length) return null;

  // Bug #33: prefer open/unpaid; never attach triage to paid (or draft/void).
  const { data: openInvoices } = await sb
    .from("invoices")
    .select("id, customer_id, status, updated_at")
    .eq("organization_id", organizationId)
    .in("customer_id", customerIds)
    .in("status", ["sent", "overdue"])
    .order("updated_at", { ascending: false })
    .limit(1);

  const invoice = openInvoices?.[0];
  if (invoice?.id) {
    return {
      organizationId,
      entityType: "invoice",
      entityId: String(invoice.id),
      customerId:
        typeof invoice.customer_id === "string" ? invoice.customer_id : null,
      via: "from_email",
    };
  }

  return {
    organizationId,
    entityType: "customer",
    entityId: customerIds[0]!,
    customerId: customerIds[0]!,
    via: "from_email",
    unroutableReason: "no_open_invoice",
  };
}

/**
 * Bug #12: sender not in customer list — still try to land an Exception card.
 * Prefer unique work-domain → org match; else single org that uses inbound tokens.
 */
async function resolveUnknownSenderOrg(
  sb: SupabaseClient,
  fromEmail: string,
): Promise<{ organizationId: string; reason: "unknown_sender" } | null> {
  const email = fromEmail.trim().toLowerCase();
  const domain = email.includes("@") ? email.split("@").pop() || "" : "";
  if (domain && !PUBLIC_EMAIL_DOMAINS.has(domain)) {
    const { data: domainHits, error } = await sb
      .from("customers")
      .select("organization_id, email")
      .ilike("email", `%@${domain}`)
      .limit(40);
    if (error) {
      console.error("[inbound] domain org lookup", error.message);
    } else {
      const orgIds = [
        ...new Set(
          (domainHits ?? [])
            .map((c) =>
              typeof c.organization_id === "string" ? c.organization_id : "",
            )
            .filter(Boolean),
        ),
      ];
      if (orgIds.length === 1) {
        return { organizationId: orgIds[0]!, reason: "unknown_sender" };
      }
    }
  }

  const { data: tokenRows, error: tokenErr } = await sb
    .from("inbound_reply_tokens")
    .select("organization_id")
    .limit(200);
  if (tokenErr) {
    console.error("[inbound] token org scan", tokenErr.message);
    return null;
  }
  const orgIds = [
    ...new Set(
      (tokenRows ?? [])
        .map((r) =>
          typeof r.organization_id === "string" ? r.organization_id : "",
        )
        .filter(Boolean),
    ),
  ];
  if (orgIds.length === 1) {
    return { organizationId: orgIds[0]!, reason: "unknown_sender" };
  }
  console.warn("[inbound] unknown sender — cannot pick org", {
    fromEmail: email,
    inboundOrgCount: orgIds.length,
  });
  return null;
}

async function openInvoiceReplyTriage(
  sb: SupabaseClient,
  opts: {
    route: ResolvedRoute;
    inboundId: string;
    subject: string;
    bodyText: string;
    fromEmail: string;
  },
): Promise<{ proposalId: string | null; skipped?: string }> {
  const { route, inboundId, subject, bodyText, fromEmail } = opts;
  if (!route.entityId) return { proposalId: null, skipped: "invoice_missing" };

  const flagOn = await isFeatureFlagEnabled(
    sb,
    "ai_invoice_reply_triage",
    route.organizationId,
  );
  if (!flagOn) {
    return { proposalId: null, skipped: "flag_off" };
  }

  const { data: invoice, error: invErr } = await sb
    .from("invoices")
    .select(
      "id, number, customer_id, line_items, tax_rate_bps, amount_paid_cents, status",
    )
    .eq("organization_id", route.organizationId)
    .eq("id", route.entityId)
    .maybeSingle();
  if (invErr || !invoice) {
    console.error("[inbound] invoice load", invErr?.message);
    return { proposalId: null, skipped: "invoice_missing" };
  }

  // Defensive: token can still point at a paid invoice; don't triage there.
  if (route.via === "from_email" && String(invoice.status) === "paid") {
    return { proposalId: null, skipped: "invoice_paid" };
  }

  const { data: customer } = await sb
    .from("customers")
    .select("id, first_name, last_name, company_name")
    .eq("organization_id", route.organizationId)
    .eq("id", invoice.customer_id)
    .maybeSingle();

  const customerName = customerDisplayName(customer);

  const lines = Array.isArray(invoice.line_items) ? invoice.line_items : [];
  let subtotal = 0;
  for (const line of lines) {
    const qty = Number((line as { quantity?: unknown }).quantity ?? 0);
    const unit = Number((line as { unitCents?: unknown }).unitCents ?? 0);
    if (Number.isFinite(qty) && Number.isFinite(unit)) subtotal += qty * unit;
  }
  const taxBps = Number(invoice.tax_rate_bps ?? 0);
  const total = Math.round(subtotal + (subtotal * taxBps) / 10_000);
  const paid = Number(invoice.amount_paid_cents ?? 0);
  const balance = Math.max(0, total - (Number.isFinite(paid) ? paid : 0));

  const triage = await classifyInvoiceReply({
    organizationId: route.organizationId,
    invoiceId: String(invoice.id),
    invoiceNumber: invoiceNumberLabel(invoice.number),
    customerName,
    balanceCents: balance,
    subject,
    bodyText: bodyText || subject,
    fromEmail,
    createdBy: "inbound",
  });

  // Bug #13: triage AI failure still opens an Exception card so office sees the reply.
  const triagePayload = triage.ok
    ? {
        classification: triage.classification,
        summary: triage.summary,
        claimedPaidDate: triage.claimedPaidDate,
        claimedMethod: triage.claimedMethod,
        promiseDate: triage.promiseDate,
        amountNote: triage.amountNote,
        proposedAction: triage.proposedAction,
        priority: triage.priority,
        aiRunId: triage.aiRunId,
      }
    : {
        classification: "other" as const,
        summary:
          `Could not auto-classify this reply (${triage.reason}). ` +
          `Please read and decide next step.` +
          (route.via === "from_email"
            ? " Routed by sender email (missing Reply-To token)."
            : ""),
        claimedPaidDate: null,
        claimedMethod: null,
        promiseDate: null,
        amountNote: null,
        proposedAction: "flag_call" as const,
        priority: 80,
        aiRunId: triage.aiRunId,
      };

  const proposalId = await insertReplyTriageProposal(sb, {
    organizationId: route.organizationId,
    invoiceId: String(invoice.id),
    invoiceNumber: Number(invoice.number) || 0,
    customerId: String(invoice.customer_id),
    customerName,
    inboundMessageId: inboundId,
    classification: triagePayload.classification,
    summary: triagePayload.summary,
    claimedPaidDate: triagePayload.claimedPaidDate,
    claimedMethod: triagePayload.claimedMethod,
    promiseDate: triagePayload.promiseDate,
    amountNote: triagePayload.amountNote,
    proposedAction: triagePayload.proposedAction,
    priority: triagePayload.priority,
    aiRunId: triagePayload.aiRunId,
    subject,
    fromEmail,
  });

  await sb
    .from("inbound_messages")
    .update({
      classification: triagePayload.classification,
      classification_payload: {
        summary: triagePayload.summary,
        claimedPaidDate: triagePayload.claimedPaidDate,
        claimedMethod: triagePayload.claimedMethod,
        promiseDate: triagePayload.promiseDate,
        amountNote: triagePayload.amountNote,
        proposedAction: triagePayload.proposedAction,
        priority: triagePayload.priority,
        ...(triage.ok
          ? {}
          : { triageError: triage.reason, balanceHint: money(balance) }),
        ...(route.via === "from_email" ? { routedVia: "from_email" } : {}),
      },
      ai_run_id: triagePayload.aiRunId,
      proposal_id: proposalId,
    })
    .eq("id", inboundId);

  return {
    proposalId,
    ...(triage.ok ? {} : { skipped: `triage_${triage.reason}` }),
  };
}

async function openQuoteReplyCard(
  sb: SupabaseClient,
  opts: {
    route: ResolvedRoute;
    inboundId: string;
    subject: string;
    bodyText: string;
    fromEmail: string;
  },
): Promise<string | null> {
  const { route, inboundId, subject, bodyText, fromEmail } = opts;
  if (!route.entityId) return null;

  const { data: quote, error } = await sb
    .from("quotes")
    .select("id, number, customer_id")
    .eq("organization_id", route.organizationId)
    .eq("id", route.entityId)
    .maybeSingle();
  if (error || !quote) {
    console.error("[inbound] quote load", error?.message);
    return null;
  }

  const customerId =
    typeof quote.customer_id === "string"
      ? quote.customer_id
      : route.customerId;
  let customerName = "Customer";
  if (customerId) {
    const { data: customer } = await sb
      .from("customers")
      .select("id, first_name, last_name, company_name")
      .eq("organization_id", route.organizationId)
      .eq("id", customerId)
      .maybeSingle();
    customerName = customerDisplayName(customer);
  }

  const proposalId = await insertQuoteReplyProposal(sb, {
    organizationId: route.organizationId,
    quoteId: String(quote.id),
    quoteNumber: Number(quote.number) || 0,
    customerId: customerId ?? null,
    customerName,
    inboundMessageId: inboundId,
    subject,
    fromEmail,
    bodyText,
  });

  await sb
    .from("inbound_messages")
    .update({
      classification: "other",
      classification_payload: {
        kind: "quote.reply_received",
        summary: `Quote reply from ${fromEmail || "customer"}`,
        subject,
        bodyPreview: bodyPreview(bodyText || subject),
      },
      proposal_id: proposalId,
      customer_id: customerId ?? route.customerId,
    })
    .eq("id", inboundId);

  return proposalId;
}

async function openUnroutableCard(
  sb: SupabaseClient,
  opts: {
    route: ResolvedRoute;
    inboundId: string;
    subject: string;
    bodyText: string;
    fromEmail: string;
  },
): Promise<string | null> {
  const { route, inboundId, subject, bodyText, fromEmail } = opts;
  let customerName: string | null = null;
  if (route.customerId) {
    const { data: customer } = await sb
      .from("customers")
      .select("id, first_name, last_name, company_name")
      .eq("organization_id", route.organizationId)
      .eq("id", route.customerId)
      .maybeSingle();
    customerName = customerDisplayName(customer);
  }

  const reason =
    route.unroutableReason ??
    (route.customerId ? "customer_only" : "unknown_sender");

  const proposalId = await insertUnroutableProposal(sb, {
    organizationId: route.organizationId,
    inboundMessageId: inboundId,
    customerId: route.customerId,
    customerName,
    subject,
    fromEmail,
    bodyText,
    reason,
  });

  await sb
    .from("inbound_messages")
    .update({
      classification: "other",
      classification_payload: {
        kind: "inbound.unroutable",
        reason,
        summary: `Unroutable reply from ${fromEmail || "unknown"}`,
        subject,
        bodyPreview: bodyPreview(bodyText || subject),
        routedVia: route.via,
      },
      proposal_id: proposalId,
    })
    .eq("id", inboundId);

  return proposalId;
}

/**
 * Handle one Resend `email.received` event (after signature verify).
 * Idempotent on provider_message_id.
 */
export async function processInboundReceived(
  sb: SupabaseClient,
  meta: ReceivedEmailMeta,
): Promise<{ ok: boolean; inboundId?: string; skipped?: string }> {
  const emailId = meta.emailId.trim();
  if (!emailId) return { ok: false, skipped: "missing_email_id" };

  const { data: prior } = await sb
    .from("inbound_messages")
    .select("id")
    .eq("provider", "resend")
    .eq("provider_message_id", emailId)
    .maybeSingle();
  if (prior?.id) {
    return { ok: true, inboundId: String(prior.id), skipped: "duplicate" };
  }

  const full = await fetchReceivedEmail(emailId);
  const toList =
    (full?.to && full.to.length ? full.to : meta.to)?.map(String) ?? [];
  const fromRaw = (full?.from || meta.from || "").trim();
  const { email: fromEmail, name: fromName } = parseFrom(fromRaw);
  const subject = (full?.subject || meta.subject || "").trim();
  const bodyText = (full?.text || "").trim();
  const bodyHtml =
    typeof full?.html === "string" && full.html.trim() ? full.html : null;
  const receivedAt =
    full?.created_at || meta.createdAt || new Date().toISOString();

  const tokenId = findToken(toList);
  const token = tokenId ? await lookupReplyToken(sb, tokenId) : null;

  let route: ResolvedRoute | null = token?.organizationId
    ? {
        organizationId: token.organizationId,
        entityType: token.entityType,
        entityId: token.entityId,
        customerId: token.customerId,
        via: "token",
      }
    : null;

  if (!route) {
    route = await resolveRouteFromSender(sb, fromEmail);
  }

  // Bug #12: still no customer match — try org heuristics so Exception desk sees it.
  if (!route?.organizationId) {
    const unknown = await resolveUnknownSenderOrg(sb, fromEmail);
    if (unknown) {
      route = {
        organizationId: unknown.organizationId,
        entityType: null,
        entityId: null,
        customerId: null,
        via: "unroutable",
        unroutableReason: unknown.reason,
      };
    }
  }

  if (!route?.organizationId) {
    console.warn("[inbound] no reply token match", { emailId, toList, fromEmail });
    return { ok: true, skipped: "unroutable" };
  }

  const inboundId = createEntityId("inb");
  const baseRow: Record<string, unknown> = {
    id: inboundId,
    organization_id: route.organizationId,
    provider: "resend",
    provider_message_id: emailId,
    from_email: fromEmail,
    from_name: fromName,
    to_emails: toList,
    reply_token: tokenId,
    subject,
    body_text: bodyText,
    body_html: bodyHtml,
    received_at: receivedAt,
    entity_type: route.entityType,
    entity_id: route.entityId,
    customer_id: route.customerId,
    classification_payload: {
      ...(route.via !== "token" ? { routedVia: route.via } : {}),
      ...(route.unroutableReason
        ? { unroutableReason: route.unroutableReason }
        : {}),
    },
    raw_meta: {
      webhook: meta,
      fetched: Boolean(full),
      routedVia: route.via,
      unroutableReason: route.unroutableReason ?? null,
    },
    created_at: new Date().toISOString(),
  };

  const { error: insertErr } = await sb.from("inbound_messages").insert(baseRow);
  if (insertErr) {
    if (insertErr.code === "23505") {
      return { ok: true, skipped: "duplicate" };
    }
    console.error("[inbound] insert message", insertErr.message);
    return { ok: false, skipped: insertErr.message };
  }

  // Invoice → #14.2 triage Exception.
  if (route.entityType === "invoice" && route.entityId) {
    const triage = await openInvoiceReplyTriage(sb, {
      route,
      inboundId,
      subject,
      bodyText,
      fromEmail,
    });
    if (triage.skipped === "invoice_paid") {
      // Fall through to unroutable card rather than silent store.
      route = {
        ...route,
        entityType: "customer",
        entityId: route.customerId,
        unroutableReason: "no_open_invoice",
      };
    } else {
      return {
        ok: true,
        inboundId,
        ...(triage.skipped ? { skipped: triage.skipped } : {}),
      };
    }
  }

  // Quote → Exception card (bug #19).
  if (route.entityType === "quote" && route.entityId) {
    await openQuoteReplyCard(sb, {
      route,
      inboundId,
      subject,
      bodyText,
      fromEmail,
    });
    return { ok: true, inboundId };
  }

  // Customer-only / unknown sender → unroutable Exception (bug #12).
  await openUnroutableCard(sb, {
    route,
    inboundId,
    subject,
    bodyText,
    fromEmail,
  });
  return { ok: true, inboundId, skipped: route.unroutableReason ?? "unroutable" };
}
