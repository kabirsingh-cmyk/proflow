import { NextResponse } from "next/server";
import { displayName, type Customer } from "@/lib/customers";
import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import { renderServiceReportEmail } from "@/lib/notify/email-fields";
import { renderServiceReportSms } from "@/lib/notify/sms-fields";
import { parseMembershipRole } from "@/lib/permissions";
import { isResendKeyPresent } from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";
import { contactPreferenceAllowsText } from "@/lib/notify/sms-request";
import {
  checkOrgCanSendCustomerMessages,
  MESSAGING_NOT_APPROVED_MESSAGE,
  MESSAGING_NOT_APPROVED_REASON,
} from "@/lib/notify/messaging-approval";
import { holdSmsSend, releaseSmsSendHold } from "@/lib/twilio/sms-guard";
import { isTwilioConfigured } from "@/lib/twilio/env";
import { getRequestOrigin } from "@/lib/supabase/origin";
import { sendTrackedTwilioSms } from "@/lib/twilio/delivery";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  customerFromRows,
  jobFromRow,
  settingsFromJson,
} from "@/lib/workspace/mappers";
import type { Job } from "@/lib/schedule";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";
import { customerRecordUrl } from "@/lib/customer-links";

type Row = Record<string, unknown>;

export type ServiceReportSendResponse = {
  ok: boolean;
  deferred: boolean;
  message: string;
  reason?: string;
  /** What went out, for the browser's notify log. */
  sent?: {
    provider: "resend" | "mock" | "twilio";
    channel?: "email" | "sms";
    externalId?: string;
    to: string;
    subject: string;
    body: string;
    customerId: string | null;
    afterPhotoCount: number;
  };
};

function reply(
  status: number,
  body: Omit<ServiceReportSendResponse, "deferred"> &
    Partial<Pick<ServiceReportSendResponse, "deferred">>,
) {
  return NextResponse.json(
    { deferred: false, ...body } satisfies ServiceReportSendResponse,
    { status },
  );
}

/**
 * Email a completed job's service report to its customer.
 *
 * Everything sensitive comes from the database via the caller's Supabase
 * client (RLS): job notes, after-photo count, customer email, shop name,
 * portal link. Request body may only choose channel; `to` / notes / URLs
 * from the client are ignored.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, {
      ok: false,
      reason: "supabase_not_configured",
      message: "Sign in to a workspace to send service reports",
    });
  }

  const { id } = await context.params;
  let channel: "email" | "sms" = "email";
  try {
    const body = (await readJsonBody(request)) as { channel?: unknown };
    if (body.channel === "sms") channel = "sms";
    else if (body.channel !== undefined && body.channel !== "email") {
      return reply(400, {
        ok: false,
        reason: "bad_channel",
        message: "Unknown channel",
      });
    }
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    // No body → email.
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return reply(401, {
      ok: false,
      reason: "not_signed_in",
      message: "Sign in to send service reports",
    });
  }

  // RLS limits this to jobs in the user's own orgs / assignments.
  // Techs send reports too, and a report has no prices, so read none.
  const { data: jobRow, error: jobError } = await sb
    .from("jobs_no_prices")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (jobError) {
    return reply(500, { ok: false, reason: "db_error", message: jobError.message });
  }
  if (!jobRow) {
    return reply(404, { ok: false, reason: "not_found", message: "Job not found" });
  }

  const orgId = String((jobRow as Row).organization_id);
  const { data: memberRows } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("organization_id", orgId);
  const roles = (memberRows ?? [])
    .map((row) => parseMembershipRole((row as Row).role))
    .filter((role): role is NonNullable<typeof role> => role !== null);
  if (roles.length === 0) {
    return reply(403, {
      ok: false,
      reason: "forbidden",
      message: "No workspace membership for this job",
    });
  }

  const job: Job = jobFromRow(jobRow as Row);
  if (job.kind !== "job") {
    return reply(400, {
      ok: false,
      reason: "unsupported_kind",
      message: "Assessments and stops don't get a service report",
    });
  }

  const reportNotes = (job.customerReportNotes || "").trim();
  if (!reportNotes) {
    return reply(400, {
      ok: false,
      reason: "missing_notes",
      message: "Add customer notes before sending the service report",
    });
  }

  const { data: orgRow } = await sb
    .from("organizations_no_prices")
    .select("name,settings")
    .eq("id", orgId)
    .maybeSingle();
  const settings = settingsFromJson((orgRow as Row | null)?.settings);
  const shop =
    settings.businessName?.trim() ||
    String((orgRow as Row | null)?.name ?? "").trim() ||
    "your service team";

  if (!settings.proflowSendsCustomerMessages) {
    return reply(409, {
      ok: false,
      reason: "proflow_messages_off",
      message: "Turn on customer messages in Business settings to send",
    });
  }
  const approval = await checkOrgCanSendCustomerMessages(sb, orgId);
  if (!approval.allowed) {
    if (approval.error) {
      return reply(500, {
        ok: false,
        reason: "guard_error",
        message: approval.error,
      });
    }
    return reply(403, {
      ok: false,
      reason: MESSAGING_NOT_APPROVED_REASON,
      message: MESSAGING_NOT_APPROVED_MESSAGE,
    });
  }

  let customer: Customer | null = null;
  if (job.customerId) {
    const { data: customerRow } = await sb
      .from("customers_no_prices")
      .select("*")
      .eq("id", job.customerId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (customerRow) {
      customer = customerFromRows(customerRow as Row, [], []);
    }
  }

  if (
    channel === "sms" &&
    customer &&
    !contactPreferenceAllowsText(customer.contactPreference)
  ) {
    return reply(400, {
      ok: false,
      reason: "recipient_blocked",
      message: "Customer contact preference does not allow text",
    });
  }

  const to =
    channel === "sms"
      ? customer?.phone?.trim() || ""
      : customer?.email?.trim() || "";
  if (!to) {
    return reply(400, {
      ok: false,
      reason: "missing_recipient",
      message:
        channel === "sms"
          ? "Add a phone on the customer before sending"
          : "Add an email on the customer before sending",
    });
  }

  const afterPhotoCount = (job.afterPhotos || []).length;
  const reportLink = await customerRecordUrl({
    origin: new URL(request.url).origin,
    organizationId: orgId,
    kind: "job",
    recordId: job.id,
  });
  if (!reportLink.ok) {
    return reply(500, {
      ok: false,
      reason: "link_failed",
      message: reportLink.error,
    });
  }

  if (channel === "sms") {
    const portalUrl = reportLink.url;
    const rendered = renderServiceReportSms({
      customerFirstName: customer?.firstName?.trim() || undefined,
      businessName: shop,
      service: (job.service || job.title || "your visit").trim(),
      reportNotes,
      date: job.date?.trim() || undefined,
      portalUrl,
    });
    if (!isTwilioConfigured()) {
      return reply(503, {
        ok: false,
        deferred: true,
        reason: "provider_not_configured",
        message: "Twilio is not configured — cannot send text",
      });
    }
    const held = await holdSmsSend(sb, {
      orgId,
      kind: "service_report",
      entityId: job.id,
    });
    if (!held.ok) {
      if (held.reason === "already_sent") {
        return reply(409, {
          ok: false,
          reason: "already_sent",
          message: held.error,
        });
      }
      if (held.reason === "rate_limited") {
        return reply(429, {
          ok: false,
          reason: "rate_limited",
          message: held.error,
        });
      }
      return reply(500, {
        ok: false,
        reason: "guard_error",
        message: held.error,
      });
    }
    const result = await sendTrackedTwilioSms({
      to,
      body: rendered.body,
      organizationId: orgId,
      kind: "service_report",
      entityId: job.id,
      callbackOrigin: getRequestOrigin(request),
    });
    if (!result.ok) {
      await releaseSmsSendHold(sb, held.hold);
      return reply(
        result.reason === "missing_from_number" ||
          result.reason === "provider_not_configured"
          ? 503
          : 502,
        {
          ok: false,
          reason: result.reason || "provider_error",
          message: twilioFailureMessage(result.reason, result.error),
        },
      );
    }
    return reply(200, {
      ok: true,
      deferred: false,
      message: `Service report texted via Twilio → ${to}`,
      sent: {
        provider: "twilio",
        channel: "sms",
        externalId: result.id,
        to,
        subject: rendered.subject,
        body: rendered.body,
        customerId: job.customerId || null,
        afterPhotoCount,
      },
    });
  }
  const portalUrl = reportLink.url;
  const rendered = renderServiceReportEmail({
    customerFirstName: customer?.firstName?.trim() || undefined,
    businessName: shop,
    service: (job.service || job.title || "your visit").trim(),
    reportNotes,
    date: job.date?.trim() || undefined,
    afterPhotoCount,
    portalUrl,
  });

  if (isResendKeyPresent()) {
    const result = await sendResendEmail({
      to,
      subject: rendered.subject,
      text: rendered.body,
      fromDisplayName: shop,
      tags: [
        { name: "kind", value: "service_report" },
        { name: "channel", value: "email" },
      ],
    });
    if (!result.ok) {
      return reply(result.reason === "missing_from_email" ? 503 : 502, {
        ok: false,
        reason: result.reason || "provider_error",
        message:
          result.reason === "missing_from_email"
            ? "Resend key is set but RESEND_FROM_EMAIL is missing"
            : result.error || "Could not send service report email",
      });
    }
    const photoBit =
      afterPhotoCount > 0
        ? ` · ${afterPhotoCount} after photo${afterPhotoCount === 1 ? "" : "s"}`
        : "";
    return reply(200, {
      ok: true,
      deferred: false,
      message: `Service report emailed via Resend → ${to}${photoBit}`,
      sent: {
        provider: "resend",
        externalId: result.id,
        to,
        subject: rendered.subject,
        body: rendered.body,
        customerId: job.customerId || null,
        afterPhotoCount,
      },
    });
  }

  const mockResult = await mockNotifyProvider.send({
    kind: "service_report",
    channel: "email",
    to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: job.id,
    customerId: job.customerId || null,
    dedupeKey: `service_report:${job.id}:${Date.now().toString(36)}`,
    meta: {
      businessName: shop,
      shopDisplayName: shop,
      customerName: customer ? displayName(customer) : undefined,
      afterPhotoCount,
    },
  });

  const photoBit =
    afterPhotoCount > 0
      ? ` · ${afterPhotoCount} after photo${afterPhotoCount === 1 ? "" : "s"}`
      : "";
  return reply(200, {
    ok: true,
    deferred: false,
    message: `Service report emailed via demo mock (no Resend key) → ${to}${photoBit}`,
    sent: {
      provider: "mock",
      externalId: mockResult.externalId,
      to,
      subject: rendered.subject,
      body: rendered.body,
      customerId: job.customerId || null,
      afterPhotoCount,
    },
  });
}
