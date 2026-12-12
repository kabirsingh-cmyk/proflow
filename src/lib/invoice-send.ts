/** Office invoice send — live Resend email; SMS stays stub until Twilio. */

import { displayName, type Customer } from "@/lib/customers";
import {
  formatInvoiceNumber,
  invoiceTotalCents,
  markInvoiceSent,
  upsertInvoice,
  type Invoice,
  type InvoiceSendChannel,
} from "@/lib/invoices";
import { emitNotify } from "@/lib/notify/bus";
import { renderInvoiceSent } from "@/lib/notify/templates";
import { portalDeepLink } from "@/lib/portal-invite";
import { getSettingsSnapshot } from "@/lib/settings";

export type InvoiceSendResult = {
  ok: boolean;
  deferred: boolean;
  message: string;
  invoice: Invoice | null;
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
 * - sms → stub only (Twilio parked); still marks invoice sent locally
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
    return await sendInvoice(input);
  } finally {
    sendsInFlight.delete(id);
  }
}

async function sendInvoice(input: {
  invoice: Invoice;
  customer: Customer | null;
  channel: InvoiceSendChannel;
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
    const phone = customer?.phone?.trim() || "";
    if (!phone) {
      return {
        ok: false,
        deferred: false,
        message: "Add a phone on the customer before SMS stub",
        invoice: null,
      };
    }
    const next = markInvoiceSent(invoice, "sms", { live: false, to: phone });
    upsertInvoice(next);
    return {
      ok: true,
      deferred: true,
      message: `SMS stub → ${phone} (Twilio parked)`,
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
  const result = await emitNotify({
    kind: "invoice_sent",
    channel: "email",
    to: email,
    subject: rendered.subject,
    body: rendered.body,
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
