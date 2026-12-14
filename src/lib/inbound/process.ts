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

  const inboundId = createEntityId("inb");
  const baseRow: Record<string, unknown> = {
    id: inboundId,
    organization_id: token?.organizationId ?? null,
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
    entity_type: token?.entityType ?? null,
    entity_id: token?.entityId ?? null,
    customer_id: token?.customerId ?? null,
    classification_payload: {},
    raw_meta: { webhook: meta, fetched: Boolean(full) },
    created_at: new Date().toISOString(),
  };

  // Unroutable (no token) — still keep a row only if we somehow have an org.
  // Without org we cannot satisfy NOT NULL organization_id; skip persist.
  if (!token?.organizationId) {
    console.warn("[inbound] no reply token match", { emailId, toList });
    return { ok: true, skipped: "unroutable" };
  }

  const { error: insertErr } = await sb.from("inbound_messages").insert(baseRow);
  if (insertErr) {
    if (insertErr.code === "23505") {
      return { ok: true, skipped: "duplicate" };
    }
    console.error("[inbound] insert message", insertErr.message);
    return { ok: false, skipped: insertErr.message };
  }

  // #14.2 — invoice replies only when flag on.
  if (token.entityType !== "invoice" || !token.entityId) {
    return { ok: true, inboundId };
  }

  const flagOn = await isFeatureFlagEnabled(
    sb,
    "ai_invoice_reply_triage",
    token.organizationId,
  );
  if (!flagOn) {
    return { ok: true, inboundId, skipped: "flag_off" };
  }

  const { data: invoice, error: invErr } = await sb
    .from("invoices")
    .select(
      "id, number, customer_id, line_items, tax_rate_bps, amount_paid_cents, status",
    )
    .eq("organization_id", token.organizationId)
    .eq("id", token.entityId)
    .maybeSingle();
  if (invErr || !invoice) {
    console.error("[inbound] invoice load", invErr?.message);
    return { ok: true, inboundId, skipped: "invoice_missing" };
  }

  const { data: customer } = await sb
    .from("customers")
    .select("id, first_name, last_name, company_name")
    .eq("organization_id", token.organizationId)
    .eq("id", invoice.customer_id)
    .maybeSingle();

  const customerName = (() => {
    if (!customer) return "Customer";
    const company =
      typeof customer.company_name === "string" ? customer.company_name.trim() : "";
    const person = [customer.first_name, customer.last_name]
      .filter((p) => typeof p === "string" && String(p).trim())
      .map((p) => String(p).trim())
      .join(" ");
    if (company && person) return `${company} · ${person}`;
    return company || person || "Customer";
  })();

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
    organizationId: token.organizationId,
    invoiceId: String(invoice.id),
    invoiceNumber: invoiceNumberLabel(invoice.number),
    customerName,
    balanceCents: balance,
    subject,
    bodyText: bodyText || subject,
    fromEmail,
    createdBy: "inbound",
  });

  if (!triage.ok) {
    await sb
      .from("inbound_messages")
      .update({
        classification: "other",
        classification_payload: {
          error: triage.reason,
          balanceHint: money(balance),
        },
        ai_run_id: triage.aiRunId,
      })
      .eq("id", inboundId);
    return { ok: true, inboundId, skipped: `triage_${triage.reason}` };
  }

  const proposalId = await insertReplyTriageProposal(sb, {
    organizationId: token.organizationId,
    invoiceId: String(invoice.id),
    invoiceNumber: Number(invoice.number) || 0,
    customerId: String(invoice.customer_id),
    customerName,
    inboundMessageId: inboundId,
    classification: triage.classification,
    summary: triage.summary,
    claimedPaidDate: triage.claimedPaidDate,
    claimedMethod: triage.claimedMethod,
    promiseDate: triage.promiseDate,
    amountNote: triage.amountNote,
    proposedAction: triage.proposedAction,
    priority: triage.priority,
    aiRunId: triage.aiRunId,
    subject,
    fromEmail,
  });

  await sb
    .from("inbound_messages")
    .update({
      classification: triage.classification,
      classification_payload: {
        summary: triage.summary,
        claimedPaidDate: triage.claimedPaidDate,
        claimedMethod: triage.claimedMethod,
        promiseDate: triage.promiseDate,
        amountNote: triage.amountNote,
        proposedAction: triage.proposedAction,
        priority: triage.priority,
      },
      ai_run_id: triage.aiRunId,
      proposal_id: proposalId,
    })
    .eq("id", inboundId);

  return { ok: true, inboundId };
}
