import { NextResponse } from "next/server";
import type { Customer } from "@/lib/customers";
import {
  formatInvoiceNumber,
  invoiceBalanceCents,
  invoiceTotalCents,
} from "@/lib/invoices";
import {
  parseAndRenderNotifySms,
  type RenderedSms,
} from "@/lib/notify/sms-fields";
import {
  contactPreferenceAllowsText,
  parseSmsNotifyRequest,
  smsEntityTable,
  type SmsNotifyKind,
} from "@/lib/notify/sms-request";
import type { NotifySendResult } from "@/lib/notify/types";
import {
  isOfficeOrAbove,
  parseMembershipRole,
} from "@/lib/permissions";
import {
  formatQuoteNumber,
  quoteHasTiers,
  quoteTotalCents,
} from "@/lib/quotes";
import { enRouteClaimId, type Job } from "@/lib/schedule";
import { invoiceWithCredits } from "@/lib/credit-memo-server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { intuitSmsPayUrl } from "@/lib/notify/sms-pay-url";
import {
  checkOrgCanSendCustomerMessages,
  MESSAGING_NOT_APPROVED_MESSAGE,
  MESSAGING_NOT_APPROVED_REASON,
} from "@/lib/notify/messaging-approval";
import { holdSmsSend, releaseSmsSendHold } from "@/lib/twilio/sms-guard";
import { isTwilioConfigured } from "@/lib/twilio/env";
import { toTwilioE164 } from "@/lib/twilio/phone";
import { getRequestOrigin } from "@/lib/supabase/origin";
import { sendTrackedTwilioSms } from "@/lib/twilio/delivery";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";
import {
  customerFromRows,
  invoiceFromRow,
  jobFromRow,
  quoteFromRow,
  settingsFromJson,
} from "@/lib/workspace/mappers";
import { customerRecordUrl, quoteTitleForSend } from "@/lib/customer-links";

type Row = Record<string, unknown>;

const KIND_TIER: Record<SmsNotifyKind, "member" | "office"> = {
  en_route: "member",
  service_report: "member",
  visit_reminder: "office",
  invoice_due: "office",
  invoice_sent: "office",
  quote_sent: "office",
};

function fail(
  status: number,
  reason: string,
  error: string,
  extra?: Partial<NotifySendResult>,
) {
  return NextResponse.json(
    {
      ok: false,
      provider: "twilio",
      reason,
      error,
      ...extra,
    },
    { status },
  );
}

function shopName(org: Row | null, settingsName: string | undefined): string {
  return (
    settingsName?.trim() ||
    String(org?.name ?? "").trim() ||
    "your service team"
  );
}

function clip(value: string | null | undefined, max: number): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}


async function loadCustomer(
  sb: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  customerId: string | null,
): Promise<Customer | null> {
  if (!customerId) return null;
  const { data } = await sb
    .from("customers_no_prices")
    .select("*")
    .eq("id", customerId)
    .eq("organization_id", orgId)
    .maybeSingle();
  return data ? customerFromRows(data as Row, [], []) : null;
}

function recipientOrError(customer: Customer | null): string | { error: string } {
  if (!customer) return { error: "Customer not found" };
  if (!contactPreferenceAllowsText(customer.contactPreference)) {
    return { error: "Customer contact preference does not allow text" };
  }
  const phone = customer.phone.trim();
  if (!phone || !toTwilioE164(phone)) {
    return { error: "Add a phone on the customer before sending" };
  }
  return phone;
}

async function buildTrustedSms(input: {
  sb: Awaited<ReturnType<typeof createClient>>;
  kind: SmsNotifyKind;
  entityId: string;
  origin: string;
  variant?: "standard" | "late_update";
}): Promise<
  | { orgId: string; to: string; rendered: RenderedSms; variant: string; claimEntityId?: string }
  | { status: number; reason: string; error: string }
> {
  const table = smsEntityTable(input.kind);
  // Techs send the job texts, and those have no prices, so read none.
  const { data: entityRow, error: entityError } = await input.sb
    .from(table === "jobs" ? "jobs_no_prices" : table)
    .select("*")
    .eq("id", input.entityId)
    .maybeSingle();
  if (entityError) {
    return { status: 500, reason: "db_error", error: entityError.message };
  }
  if (!entityRow) {
    return { status: 404, reason: "not_found", error: "Record not found" };
  }

  const orgId = String((entityRow as Row).organization_id);
  const { data: orgRow } = await input.sb
    .from("organizations_no_prices")
    .select("name,settings")
    .eq("id", orgId)
    .maybeSingle();
  const settings = settingsFromJson((orgRow as Row | null)?.settings);
  if (!settings.proflowSendsCustomerMessages) {
    return {
      status: 409,
      reason: "proflow_messages_off",
      error: "Turn on customer messages in Business settings to send",
    };
  }
  const shop = shopName(
    orgRow as Row | null,
    settings.businessName,
  );

  let customerId: string | null = null;
  let fields: Record<string, unknown> = {};

  if (table === "jobs") {
    const job: Job = jobFromRow(entityRow as Row);
    if (job.kind !== "job") {
      return {
        status: 400,
        reason: "unsupported_kind",
        error: "Assessments and stops don't get this text",
      };
    }
    customerId = job.customerId;
    const customer = await loadCustomer(input.sb, orgId, customerId);
    const to = recipientOrError(customer);
    if (typeof to !== "string") {
      return { status: 400, reason: "recipient_blocked", error: to.error };
    }
    const first = clip(customer?.firstName, 120);
    const service =
      clip(job.service || job.title, 200) || "your visit";
    const shopField = clip(shop, 160);
    if (input.kind === "visit_reminder") {
      if (job.status !== "scheduled" && job.status !== "en_route") {
        return {
          status: 409,
          reason: "bad_status",
          error: "Visit reminders are only for scheduled visits",
        };
      }
      fields = {
        customerFirstName: first,
        businessName: shopField,
        service,
        date: clip(job.date, 32) || job.date,
        startTime: clip(job.startTime, 32),
        address: clip(job.address, 300),
      };
    } else if (input.kind === "en_route") {
      const eta =
        typeof job.liveEtaMinutes === "number" &&
        Number.isFinite(job.liveEtaMinutes)
          ? Math.min(24 * 60, Math.max(0, Math.round(job.liveEtaMinutes)))
          : null;
      fields = {
        variant: input.variant === "late_update" ? "late_update" : "standard",
        customerFirstName: first,
        businessName: shopField,
        service,
        address: clip(job.address, 300),
        etaMinutes: eta,
      };
    } else {
      const reportNotes = clip(job.customerReportNotes, 2000);
      if (!reportNotes) {
        return {
          status: 400,
          reason: "missing_notes",
          error: "Add customer notes before sending the service report",
        };
      }
      const reportLink = await customerRecordUrl({
        origin: input.origin,
        organizationId: orgId,
        kind: "job",
        recordId: job.id,
      });
      if (!reportLink.ok) {
        return { status: 500, reason: "link_failed", error: reportLink.error };
      }
      fields = {
        customerFirstName: first,
        businessName: shopField,
        service,
        reportNotes,
        date: clip(job.date, 32),
        portalUrl: reportLink.url,
      };
    }
    const rendered = parseAndRenderNotifySms({ kind: input.kind, fields });
    if ("error" in rendered) {
      return { status: 400, reason: "invalid_template", error: rendered.error };
    }
    return {
      orgId,
      to,
      rendered,
      variant:
        input.kind === "en_route"
          ? input.variant === "late_update"
            ? "late_update"
            : "standard"
          : "",
      claimEntityId:
        input.kind === "en_route" && input.variant !== "late_update"
          ? enRouteClaimId(job.id, job.currentVisitIndex)
          : undefined,
    };
  }

  if (table === "quotes") {
    const quote = quoteFromRow(entityRow as Row);
    if (quote.status === "void") {
      return {
        status: 409,
        reason: "void",
        error: "Voided quotes can't be sent",
      };
    }
    customerId = quote.customerId || null;
    const customer = await loadCustomer(input.sb, orgId, customerId);
    const to = recipientOrError(customer);
    if (typeof to !== "string") {
      return { status: 400, reason: "recipient_blocked", error: to.error };
    }
    const quoteLink = await customerRecordUrl({
      origin: input.origin,
      organizationId: orgId,
      kind: "quote",
      recordId: quote.id,
    });
    if (!quoteLink.ok) {
      return { status: 500, reason: "link_failed", error: quoteLink.error };
    }
    fields = {
      customerFirstName: clip(customer?.firstName, 120),
      businessName: clip(shop, 160),
      quoteNumber: formatQuoteNumber(quote.number),
      title: clip(quoteTitleForSend(quote.title), 200) || "your project",
      totalCents: quoteTotalCents(quote, "required"),
      totalIsFrom: quoteHasTiers(quote),
      portalUrl: quoteLink.url,
    };
    const rendered = parseAndRenderNotifySms({ kind: input.kind, fields });
    if ("error" in rendered) {
      return { status: 400, reason: "invalid_template", error: rendered.error };
    }
    return { orgId, to, rendered, variant: "" };
  }

  const invoice = await invoiceWithCredits(
    input.sb,
    orgId,
    invoiceFromRow(entityRow as Row),
  );
  if (invoice.status === "void" || invoice.status === "paid") {
    return {
      status: 409,
      reason: invoice.status,
      error:
        invoice.status === "void"
          ? "Voided invoices can't be sent"
          : "This invoice is already paid",
    };
  }
  if (
    input.kind === "invoice_due" &&
    invoice.status !== "sent" &&
    invoice.status !== "overdue"
  ) {
    return {
      status: 409,
      reason: "bad_status",
      error: "Due reminders are only for sent invoices",
    };
  }
  customerId = invoice.customerId || null;
  const customer = await loadCustomer(input.sb, orgId, customerId);
  const to = recipientOrError(customer);
  if (typeof to !== "string") {
    return { status: 400, reason: "recipient_blocked", error: to.error };
  }
  const money = {
    customerFirstName: clip(customer?.firstName, 120),
    businessName: clip(shop, 160),
    invoiceNumber: formatInvoiceNumber(invoice.number),
    totalCents: invoiceTotalCents(invoice),
    balanceCents: invoiceBalanceCents(invoice),
    dueDate: clip(invoice.dueDate, 32) || invoice.dueDate,
  };
  let invoicePortalUrl: string | undefined;
  if (input.kind === "invoice_sent") {
    const invoiceLink = await customerRecordUrl({
      origin: input.origin,
      organizationId: orgId,
      kind: "invoice",
      recordId: invoice.id,
    });
    if (!invoiceLink.ok) {
      return { status: 500, reason: "link_failed", error: invoiceLink.error };
    }
    invoicePortalUrl = invoiceLink.url;
  }
  fields =
    input.kind === "invoice_sent"
      ? {
          ...money,
          portalUrl: invoicePortalUrl,
          payUrl: intuitSmsPayUrl(invoice.qboInvoiceLink),
        }
      : money;
  const rendered = parseAndRenderNotifySms({ kind: input.kind, fields });
  if ("error" in rendered) {
    return { status: 400, reason: "invalid_template", error: rendered.error };
  }
  return { orgId, to, rendered, variant: "" };
}

/**
 * Server SMS send. The browser names a kind and entity id only.
 * Recipient, shop name, and template fields come from RLS-loaded rows.
 * Unconfigured Twilio is a failure. Limit: 60 texts per org per hour.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    if (isTwilioConfigured()) {
      return fail(
        503,
        "auth_not_configured",
        "SMS sending requires Supabase auth when Twilio is configured",
      );
    }
    return fail(
      503,
      "provider_not_configured",
      "Twilio is not configured — cannot send text",
      { skipped: true },
    );
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return fail(401, "not_signed_in", "Sign in to send text");
  }

  let raw: Record<string, unknown> = {};
  try {
    raw = (await readJsonBody(request)) as Record<string, unknown>;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return fail(400, "invalid_json", "Invalid JSON");
  }

  const parsed = parseSmsNotifyRequest(raw);
  if ("error" in parsed) {
    return fail(400, "invalid_request", parsed.error);
  }

  const built = await buildTrustedSms({
    sb,
    kind: parsed.kind,
    entityId: parsed.entityId,
    origin: new URL(request.url).origin,
    variant: parsed.variant,
  });
  if ("error" in built) {
    return fail(built.status, built.reason, built.error);
  }

  const { data: memberRows } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("organization_id", built.orgId);
  const roles = (memberRows ?? [])
    .map((row) => parseMembershipRole((row as Row).role))
    .filter((role): role is NonNullable<typeof role> => role !== null);
  if (roles.length === 0) {
    return fail(403, "forbidden", "No workspace membership for this record");
  }
  if (
    KIND_TIER[parsed.kind] === "office" &&
    !roles.some((role) => isOfficeOrAbove(role))
  ) {
    return fail(403, "forbidden", "Only owners, admins, or office can send this text");
  }

  const approval = await checkOrgCanSendCustomerMessages(sb, built.orgId);
  if (!approval.allowed) {
    if (approval.error) {
      return fail(500, "guard_error", approval.error);
    }
    return fail(403, MESSAGING_NOT_APPROVED_REASON, MESSAGING_NOT_APPROVED_MESSAGE);
  }

  if (!isTwilioConfigured()) {
    return fail(
      503,
      "provider_not_configured",
      "Twilio is not configured — cannot send text",
      { skipped: true },
    );
  }

  const held = await holdSmsSend(sb, {
    orgId: built.orgId,
    kind: parsed.kind,
    entityId: built.claimEntityId ?? parsed.entityId,
    variant: built.variant,
  });
  if (!held.ok) {
    if (held.reason === "already_sent") {
      return NextResponse.json({
        ok: false,
        provider: "twilio",
        skipped: true,
        reason: "already_sent",
        error: held.error,
      });
    }
    if (held.reason === "rate_limited") {
      return NextResponse.json(
        {
          ok: false,
          provider: "twilio",
          reason: "rate_limited",
          error: held.error,
        },
        {
          status: 429,
          headers: { "Retry-After": String(held.retryAfterSec ?? 60) },
        },
      );
    }
    return fail(500, "guard_error", held.error);
  }

  const result = await sendTrackedTwilioSms({
    to: built.to,
    body: built.rendered.body,
    organizationId: built.orgId,
    kind: parsed.kind,
    entityId: parsed.entityId,
    callbackOrigin: getRequestOrigin(request),
  });
  if (!result.ok) {
    await releaseSmsSendHold(sb, held.hold);
    const status =
      result.reason === "missing_from_number" ||
      result.reason === "provider_not_configured"
        ? 503
        : 502;
    return fail(
      status,
      result.reason || "provider_error",
      twilioFailureMessage(result.reason, result.error),
      { skipped: result.reason === "provider_not_configured" },
    );
  }

  return NextResponse.json({
    ok: true,
    provider: "twilio" as const,
    externalId: result.id,
  } satisfies NotifySendResult);
}
