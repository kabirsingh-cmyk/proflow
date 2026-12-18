/** Field close-out — email or text the customer service report. */

import type { ServiceReportSendResponse } from "@/app/api/jobs/[id]/service-report/send/route";
import { displayName, type Customer } from "@/lib/customers";
import { emitNotify } from "@/lib/notify/bus";
import { appendNotifySent, createNotifySentId } from "@/lib/notify/sent-log";
import { renderServiceReportSms } from "@/lib/notify/sms-fields";
import { contactPreferenceAllowsText } from "@/lib/notify/sms-request";
import { renderServiceReport } from "@/lib/notify/templates";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { getJob, type Job } from "@/lib/schedule";
import { getSettingsSnapshot } from "@/lib/settings";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getWorkspaceState,
  workspacePersistJobNow,
} from "@/lib/workspace/store";

export type ServiceReportSendChannel = "email" | "sms";

export type ServiceReportSendResult = {
  ok: boolean;
  deferred: boolean;
  message: string;
};

function businessName(): string {
  return getSettingsSnapshot().businessName?.trim() || "your service team";
}

function portalJobUrlForSend(jobId: string): string {
  if (typeof window === "undefined") return "";
  const next = `/portal/jobs/${encodeURIComponent(jobId)}`;
  return `${window.location.origin.replace(/\/$/, "")}/login?next=${encodeURIComponent(next)}`;
}

/** Visits that never get a customer service report. */
export function jobSupportsServiceReport(job: Job): boolean {
  return job.kind === "job";
}

/**
 * Job ids with a send in progress — blocks double-tap from Complete + Done CTA.
 */
const sendsInFlight = new Set<string>();

export async function deliverServiceReportSend(input: {
  job: Job;
  customer: Customer | null;
  channel?: ServiceReportSendChannel;
}): Promise<ServiceReportSendResult> {
  const id = input.job.id;
  if (sendsInFlight.has(id)) {
    return {
      ok: false,
      deferred: false,
      message: "Already sending this service report",
    };
  }
  sendsInFlight.add(id);
  try {
    return getWorkspaceState().orgId && isSupabaseConfigured()
      ? await sendServiceReportOnServer(input.job.id, input.channel ?? "email")
      : await sendServiceReportLocal(input);
  } finally {
    sendsInFlight.delete(id);
  }
}

/**
 * Signed-in workspace: flush the latest job row, then the server loads notes,
 * customer email, shop name, and portal link from the database (RLS).
 */
async function sendServiceReportOnServer(
  jobId: string,
  channel: ServiceReportSendChannel,
): Promise<ServiceReportSendResult> {
  const latest = getJob(jobId);
  if (latest) {
    try {
      await workspacePersistJobNow(latest);
    } catch (error) {
      return {
        ok: false,
        deferred: false,
        message:
          error instanceof Error
            ? error.message
            : "Couldn't save the visit before sending",
      };
    }
  }

  let data: ServiceReportSendResponse;
  try {
    const response = await fetch(
      `/api/jobs/${encodeURIComponent(jobId)}/service-report/send`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel }),
      },
    );
    data = (await response.json()) as ServiceReportSendResponse;
  } catch {
    return {
      ok: false,
      deferred: false,
      message: "Couldn't reach the server — check your connection and try again",
    };
  }

  if (data.sent && data.sent.subject) {
    appendNotifySent({
      id: createNotifySentId(),
      at: new Date().toISOString(),
      kind: "service_report",
      channel: data.sent.channel === "sms" ? "sms" : "email",
      provider: data.sent.provider,
      to: data.sent.to,
      subject: data.sent.subject,
      body: data.sent.body,
      entityId: jobId,
      customerId: data.sent.customerId,
      dedupeKey: `service_report:${jobId}:${Date.now().toString(36)}`,
      ok: true,
      skipped: false,
      externalId: data.sent.externalId,
    });
  }

  return {
    ok: data.ok,
    deferred: data.deferred,
    message: data.message,
  };
}

/** Local demo (no workspace): render + notify bus (mock when Resend absent). */
async function sendServiceReportLocal(input: {
  job: Job;
  customer: Customer | null;
  channel?: ServiceReportSendChannel;
}): Promise<ServiceReportSendResult> {
  const { job, customer } = input;
  const channel = input.channel ?? "email";

  if (!jobSupportsServiceReport(job)) {
    return {
      ok: false,
      deferred: false,
      message: "Assessments and stops don't get a service report",
    };
  }

  const reportNotes = (job.customerReportNotes || "").trim();
  if (!reportNotes) {
    return {
      ok: false,
      deferred: false,
      message: "Add customer notes before sending the service report",
    };
  }

  if (channel === "sms") {
    if (customer && !contactPreferenceAllowsText(customer.contactPreference)) {
      return {
        ok: false,
        deferred: false,
        message: "Customer contact preference does not allow text",
      };
    }
    const phone = customer?.phone?.trim() || "";
    if (!phone) {
      return {
        ok: false,
        deferred: false,
        message: "Add a phone on the customer before sending",
      };
    }
    const shop = businessName();
    const portalUrl = portalJobUrlForSend(job.id);
    const rendered = renderServiceReportSms({
      customerFirstName: customer?.firstName?.trim() || undefined,
      businessName: shop,
      service: (job.service || job.title || "your visit").trim(),
      reportNotes,
      date: job.date || undefined,
      portalUrl: portalUrl || undefined,
    });
    const result = await emitNotify({
      kind: "service_report",
      channel: "sms",
      to: phone,
      subject: rendered.subject,
      body: rendered.body,
      fields: {
        customerFirstName: customer?.firstName?.trim() || undefined,
        businessName: shop,
        service: (job.service || job.title || "your visit").trim(),
        reportNotes,
        date: job.date || undefined,
        afterPhotoCount: (job.afterPhotos || []).length,
        portalUrl: portalUrl || undefined,
      },
      entityId: job.id,
      customerId: job.customerId || null,
      dedupeKey: `service_report:${job.id}:${Date.now().toString(36)}`,
      force: true,
      meta: {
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
      };
    }
    return {
      ok: true,
      deferred: false,
      message: `Service report texted via Twilio → ${phone}`,
    };
  }

  const email = customer?.email?.trim() || "";
  if (!email) {
    return {
      ok: false,
      deferred: false,
      message: "Add an email on the customer before sending",
    };
  }

  const shop = businessName();
  const portalUrl = portalJobUrlForSend(job.id);
  const afterPhotoCount = (job.afterPhotos || []).length;
  const rendered = renderServiceReport(job, customer, {
    portalUrl,
    reportNotes,
    businessName: shop,
  });
  const fields = {
    customerFirstName: customer?.firstName?.trim() || undefined,
    businessName: shop,
    service: (job.service || job.title || "your visit").trim(),
    reportNotes,
    date: job.date || undefined,
    afterPhotoCount,
    portalUrl: portalUrl || undefined,
  };

  const result = await emitNotify({
    kind: "service_report",
    channel: "email",
    to: email,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    entityId: job.id,
    customerId: job.customerId || null,
    dedupeKey: `service_report:${job.id}:${Date.now().toString(36)}`,
    force: true,
    meta: {
      portalUrl: portalUrl || undefined,
      businessName: shop,
      shopDisplayName: shop,
      customerName: customer ? displayName(customer) : undefined,
      afterPhotoCount,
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
              : result.reason || "Could not send service report email",
    };
  }

  const live = result.provider === "resend";
  const via = live ? "Resend" : "demo mock (no Resend key)";
  const photoBit =
    afterPhotoCount > 0
      ? ` · ${afterPhotoCount} after photo${afterPhotoCount === 1 ? "" : "s"}`
      : "";
  return {
    ok: true,
    deferred: false,
    message: `Service report emailed via ${via} → ${email}${photoBit}`,
  };
}
