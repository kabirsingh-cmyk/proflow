/** Office quote send — live Resend email; live Twilio SMS. */

import { displayName, type Customer } from "@/lib/customers";
import { emitNotify } from "@/lib/notify/bus";
import { renderQuoteSentSms } from "@/lib/notify/sms-fields";
import { renderQuoteSent } from "@/lib/notify/templates";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { portalDeepLink } from "@/lib/portal-invite";
import {
  formatQuoteNumber,
  isChangeOrder,
  quoteHasTiers,
  quoteOptionalServices,
  quoteTotalCents,
  markQuoteSent,
  upsertQuote,
  getQuotesSnapshot,
  type Quote,
  type QuoteSendChannel,
} from "@/lib/quotes";
import { getSettingsSnapshot } from "@/lib/settings";
import {
  getWorkspaceState,
  workspaceSaveFailed,
  workspaceWritesSettled,
} from "@/lib/workspace/store";

export type QuoteSendResult = {
  ok: boolean;
  deferred: boolean;
  message: string;
  quote: Quote | null;
};

function businessName(): string {
  return getSettingsSnapshot().businessName?.trim() || "your service team";
}

function portalUrlForSend(): string {
  if (typeof window === "undefined") return "";
  return portalDeepLink(window.location.origin, "login_next");
}

/**
 * Quote ids with a send in progress. A second click (or a list/batch send
 * overlapping a detail-page send) returns instead of emailing twice.
 */
const sendsInFlight = new Set<string>();

/**
 * Send quote to the customer.
 * - email → live Resend via notify bus (mock when key absent)
 * - sms → live Twilio via notify bus; unconfigured Twilio is a failure
 */
export async function deliverQuoteSend(
  input: Parameters<typeof sendQuote>[0],
): Promise<QuoteSendResult> {
  const id = input.quote.id;
  if (sendsInFlight.has(id)) {
    return {
      ok: false,
      deferred: false,
      message: "Already sending this quote",
      quote: null,
    };
  }
  sendsInFlight.add(id);
  try {
    // The email is built from the saved quote, so a price just edited must land first.
    await workspaceWritesSettled();
    if (getWorkspaceState().orgId && workspaceSaveFailed("quotes", id)) {
      return {
        ok: false,
        deferred: false,
        message: "Quote didn't save, so it was not sent",
        quote: null,
      };
    }
    const saved =
      getQuotesSnapshot().quotes.find((row) => row.id === id) ?? input.quote;
    return await sendQuote({ ...input, quote: saved });
  } finally {
    sendsInFlight.delete(id);
  }
}

async function sendQuote(input: {
  quote: Quote;
  customer: Customer | null;
  channel: QuoteSendChannel;
}): Promise<QuoteSendResult> {
  const { quote, customer, channel } = input;

  if (quote.services.length === 0) {
    return {
      ok: false,
      deferred: false,
      message: "Add at least one line before sending",
      quote: null,
    };
  }

  if (!isChangeOrder(quote) && quoteTotalCents(quote, "required") < 0) {
    return {
      ok: false,
      deferred: false,
      message: "This quote total is below zero",
      quote: null,
    };
  }

  if (channel === "sms") {
    const phone = customer?.phone?.trim() || "";
    if (!phone) {
      return {
        ok: false,
        deferred: false,
        message: "Add a phone on the customer before sending",
        quote: null,
      };
    }
    const shop = businessName();
    const portalUrl = portalUrlForSend();
    const rendered = renderQuoteSentSms({
      customerFirstName: customer?.firstName?.trim() || undefined,
      businessName: shop,
      quoteNumber: formatQuoteNumber(quote.number),
      title: quote.title.trim() || "your project",
      totalCents: quoteTotalCents(quote, "required"),
      totalIsFrom: quoteHasTiers(quote),
      portalUrl: portalUrl || undefined,
    });
    const result = await emitNotify({
      kind: "quote_sent",
      channel: "sms",
      to: phone,
      subject: rendered.subject,
      body: rendered.body,
      fields: {
        customerFirstName: customer?.firstName?.trim() || undefined,
        businessName: shop,
        quoteNumber: formatQuoteNumber(quote.number),
        title: quote.title.trim() || "your project",
        totalCents: quoteTotalCents(quote, "required"),
        totalIsFrom: quoteHasTiers(quote),
        depositCents: quote.depositCents > 0 ? quote.depositCents : undefined,
        hasOptionals: quoteOptionalServices(quote).length > 0,
        customerMessage: quote.customerMessage?.trim() || undefined,
        validUntil: quote.validUntil || undefined,
        portalUrl: portalUrl || undefined,
      },
      entityId: quote.id,
      customerId: quote.customerId || null,
      dedupeKey: `quote_sent:${quote.id}:${Date.now().toString(36)}`,
      force: true,
      meta: {
        quoteNumber: formatQuoteNumber(quote.number),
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
        quote: null,
      };
    }
    const next = markQuoteSent(quote, "sms", { live: true, to: phone });
    upsertQuote(next);
    return {
      ok: true,
      deferred: false,
      message: `Quote texted via Twilio → ${phone}`,
      quote: next,
    };
  }

  const email = customer?.email?.trim() || "";
  if (!email) {
    return {
      ok: false,
      deferred: false,
      message: "Add an email on the customer before sending",
      quote: null,
    };
  }

  const shop = businessName();
  const portalUrl = portalUrlForSend();
  const rendered = renderQuoteSent(quote, customer, { portalUrl });
  const fields = {
    customerFirstName: customer?.firstName?.trim() || undefined,
    businessName: shop,
    quoteNumber: formatQuoteNumber(quote.number),
    title: quote.title.trim() || "your project",
    totalCents: quoteTotalCents(quote, "required"),
    totalIsFrom: quoteHasTiers(quote),
    depositCents: quote.depositCents > 0 ? quote.depositCents : undefined,
    hasOptionals: quoteOptionalServices(quote).length > 0,
    customerMessage: quote.customerMessage?.trim() || undefined,
    validUntil: quote.validUntil || undefined,
    portalUrl: portalUrl || undefined,
  };
  const result = await emitNotify({
    kind: "quote_sent",
    channel: "email",
    to: email,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    entityId: quote.id,
    customerId: quote.customerId || null,
    dedupeKey: `quote_sent:${quote.id}:${Date.now().toString(36)}`,
    force: true,
    meta: {
      quoteNumber: formatQuoteNumber(quote.number),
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
              : result.reason || "Could not send quote email",
      quote: null,
    };
  }

  const live = result.provider === "resend";
  const next = markQuoteSent(quote, "email", { live, to: email });
  upsertQuote(next);
  const via = live ? "Resend" : "demo mock (no Resend key)";
  return {
    ok: true,
    deferred: false,
    message: `Quote emailed via ${via} → ${email}`,
    quote: next,
  };
}
