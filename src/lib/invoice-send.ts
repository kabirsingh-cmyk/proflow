/** Office invoice send — live Resend email; live Twilio SMS. */

import { displayName, type Customer } from "@/lib/customers";
import {
  formatInvoiceNumber,
  invoiceBalanceCents,
  invoiceTotalCents,
  markInvoiceSent,
  upsertInvoice,
  type Invoice,
  type InvoiceSendChannel,
} from "@/lib/invoices";
import type { InvoiceSendResponse } from "@/app/api/invoices/[id]/send/route";
import { emitNotify } from "@/lib/notify/bus";
import { appendNotifySent, createNotifySentId } from "@/lib/notify/sent-log";
import { renderInvoiceSentSms } from "@/lib/notify/sms-fields";
import { contactPreferenceAllowsText } from "@/lib/notify/sms-request";
import { renderInvoiceSent } from "@/lib/notify/templates";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { portalDeepLink } from "@/lib/portal-invite";
import { getSettingsSnapshot } from "@/lib/settings";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getWorkspaceState,
  workspaceShowInvoice,
  workspaceWritesSettled,
} from "@/lib/workspace/store";

export type InvoiceSendResult = {
  ok: boolean;
  deferred: boolean;
  message: string;
  invoice: Invoice | null;
  quickbooks?: { outcome: string; message: string } | null;
};

function businessName(): string {
  return getSettingsSnapshot().businessName?.trim() || "your service team";
}

function portalUrlForSend(): string {
  if (typeof window === "undefined") return "";
  return portalDeepLink(window.location.origin, "login_next");
}

/**
 * Invoice ids with a send in progress. A second click (or a list/batch send
 * overlapping a detail-page send) returns instead of emailing twice.
 */
const sendsInFlight = new Set<string>();

/**
 * Send invoice to the customer.
 * - email → live Resend via notify bus (mock when key absent)
 * - sms → live Twilio via notify bus; unconfigured Twilio is a failure
 */
export async function deliverInvoiceSend(
  input: Parameters<typeof sendInvoice>[0],
): Promise<InvoiceSendResult> {
  const id = input.invoice.id;
  if (sendsInFlight.has(id)) {
    return {
      ok: false,
      deferred: false,
      message: "Already sending this invoice",
      invoice: null,
    };
  }
  sendsInFlight.add(id);
  try {
    return getWorkspaceState().orgId && isSupabaseConfigured()
      ? await sendInvoiceOnServer(input.invoice, input.channel, input.draftOnly)
      : await sendInvoice(input);
  } finally {
    sendsInFlight.delete(id);
  }
}

/**
 * Signed-in workspace: the server reads the invoice and customer from the
 * database, sends, and marks it sent (one send at a time per invoice).
 */
async function sendInvoiceOnServer(
  invoice: Invoice,
  channel: InvoiceSendChannel,
  draftOnly = false,
): Promise<InvoiceSendResult> {
  let data: InvoiceSendResponse;
  // The server sends what is saved, so a part just added must be saved first.
  await workspaceWritesSettled();
  try {
    const response = await fetch(
      `/api/invoices/${encodeURIComponent(invoice.id)}/send`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, draftOnly }),
      },
    );
    data = (await response.json()) as InvoiceSendResponse;
  } catch {
    return {
      ok: false,
      deferred: false,
      message: "Couldn't reach the server — check your connection and try again",
      invoice: null,
    };
  }

  if (data.sent) {
    appendNotifySent({
      id: createNotifySentId(),
      at: new Date().toISOString(),
      kind: "invoice_sent",
      channel: channel === "sms" ? "sms" : "email",
      provider: data.sent.provider,
      to: data.sent.to,
      subject: data.sent.subject,
      body: data.sent.body,
      entityId: invoice.id,
      customerId: invoice.customerId || null,
      dedupeKey: `invoice_sent:${invoice.id}:${Date.now().toString(36)}`,
      ok: true,
      skipped: false,
      externalId: data.sent.externalId,
    });
  }
  if (data.invoice) {
    // Already saved by the server; just show it.
    workspaceShowInvoice(data.invoice);
    const sentInvoice = data.invoice;
    void import("@/lib/flow").then(({ flowEmitInvoiceStatus }) =>
      flowEmitInvoiceStatus(sentInvoice, "invoice.sent"),
    );
  }
  return {
    ok: data.ok,
    deferred: data.deferred,
    message: data.quickbooks ? `${data.message} · ${data.quickbooks.message}` : data.message,
    invoice: data.invoice,
    quickbooks: data.quickbooks ?? null,
  };
}

/** Local demo (no workspace): send and mark sent in the browser. */
async function sendInvoice(input: {
  invoice: Invoice;
  customer: Customer | null;
  channel: InvoiceSendChannel;
  /** Bulk sends: refuse unless it's still a draft (checked on the server). */
  draftOnly?: boolean;
}): Promise<InvoiceSendResult> {
  const { invoice, customer, channel } = input;

  if (invoice.lineItems.every((line) => !line.description.trim())) {
    return {
      ok: false,
      deferred: false,
      message: "Add at least one line before sending",
      invoice: null,
    };
  }

  if (channel === "sms") {
    if (customer && !contactPreferenceAllowsText(customer.contactPreference)) {
      return {
        ok: false,
        deferred: false,
        message: "Customer contact preference does not allow text",
        invoice: null,
      };
    }
    const phone = customer?.phone?.trim() || "";
    if (!phone) {
      return {
        ok: false,
        deferred: false,
        message: "Add a phone on the customer before sending",
        invoice: null,
      };
    }
    const shop = businessName();
    const portalUrl = portalUrlForSend();
    const rendered = renderInvoiceSentSms({
      customerFirstName: customer?.firstName?.trim() || undefined,
      businessName: shop,
      invoiceNumber: formatInvoiceNumber(invoice.number),
      totalCents: invoiceTotalCents(invoice),
      balanceCents: invoiceBalanceCents(invoice),
      dueDate: invoice.dueDate,
      portalUrl: portalUrl || undefined,
    });
    const result = await emitNotify({
      kind: "invoice_sent",
      channel: "sms",
      to: phone,
      subject: rendered.subject,
      body: rendered.body,
      fields: {
        customerFirstName: customer?.firstName?.trim() || undefined,
        businessName: shop,
        invoiceNumber: formatInvoiceNumber(invoice.number),
        totalCents: invoiceTotalCents(invoice),
        balanceCents: invoiceBalanceCents(invoice),
        dueDate: invoice.dueDate,
        memo: invoice.memo?.trim() || undefined,
        portalUrl: portalUrl || undefined,
      },
      entityId: invoice.id,
      customerId: invoice.customerId || null,
      dedupeKey: `invoice_sent:${invoice.id}:${Date.now().toString(36)}`,
      force: true,
      meta: {
        invoiceNumber: formatInvoiceNumber(invoice.number),
        totalCents: invoiceTotalCents(invoice),
        portalUrl: portalUrl || undefined,
        businessName: shop,
        shopDisplayName: shop,
        customerName: customer ? displayName(customer) : undefined,
      },
    });
    if (!result.ok) {
      return {
        ok: false,
        deferred: Boolean(
          result.skipped &&
            (result.reason === "provider_not_configured" ||
              result.reason === "missing_from_number"),
        ),
        message: twilioFailureMessage(
          typeof result.reason === "string" ? result.reason : undefined,
        ),
        invoice: null,
      };
    }
    const next = markInvoiceSent(invoice, "sms", { live: true, to: phone });
    upsertInvoice(next);
    return {
      ok: true,
      deferred: false,
      message: `Invoice texted via Twilio → ${phone}`,
      invoice: next,
    };
  }

  const email = customer?.email?.trim() || "";
  if (!email) {
    return {
      ok: false,
      deferred: false,
      message: "Add an email on the customer before sending",
      invoice: null,
    };
  }

  const shop = businessName();
  const portalUrl = portalUrlForSend();
  const rendered = renderInvoiceSent(invoice, customer, { portalUrl });
  const fields = {
    customerFirstName: customer?.firstName?.trim() || undefined,
    businessName: shop,
    invoiceNumber: formatInvoiceNumber(invoice.number),
    totalCents: invoiceTotalCents(invoice),
    balanceCents: invoiceBalanceCents(invoice),
    dueDate: invoice.dueDate,
    memo: invoice.memo?.trim() || undefined,
    portalUrl: portalUrl || undefined,
  };
  const result = await emitNotify({
    kind: "invoice_sent",
    channel: "email",
    to: email,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    entityId: invoice.id,
    customerId: invoice.customerId || null,
    dedupeKey: `invoice_sent:${invoice.id}:${Date.now().toString(36)}`,
    force: true,
    meta: {
      invoiceNumber: formatInvoiceNumber(invoice.number),
      totalCents: invoiceTotalCents(invoice),
      portalUrl: portalUrl || undefined,
      businessName: shop,
      shopDisplayName: shop,
      customerName: customer ? displayName(customer) : undefined,
    },
  });

  if (!result.ok) {
    return {
      ok: false,
      deferred: Boolean(
        result.skipped && result.reason === "provider_not_configured",
      ),
      message:
        result.reason === "missing_from_email"
          ? "Resend key is set but RESEND_FROM_EMAIL is missing"
          : result.reason === "proflow_messages_off"
            ? "Turn on customer messages in Business settings to send"
            : result.reason === "messaging_not_approved" ||
                result.reason ===
                  "Customer messages are turned off until your account is approved — contact support."
              ? "Customer messages are turned off until your account is approved — contact support."
              : result.reason || "Could not send invoice email",
      invoice: null,
    };
  }

  const live = result.provider === "resend";
  const next = markInvoiceSent(invoice, "email", { live, to: email });
  upsertInvoice(next);
  const via = live ? "Resend" : "demo mock (no Resend key)";
  return {
    ok: true,
    deferred: false,
    message: `Invoice emailed via ${via} → ${email}`,
    invoice: next,
  };
}
