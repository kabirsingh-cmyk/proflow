/** Field close-out — email the customer service report (Resend). SMS stays parked. */

import { displayName, type Customer } from "@/lib/customers";
import { emitNotify } from "@/lib/notify/bus";
import { renderServiceReport } from "@/lib/notify/templates";
import type { Job } from "@/lib/schedule";
import { getSettingsSnapshot } from "@/lib/settings";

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
  /** Override notes (Complete modal draft before persist lands). */
  reportNotes?: string;
  includeBeforePhotos?: boolean;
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
    return await sendServiceReport(input);
  } finally {
    sendsInFlight.delete(id);
  }
}

async function sendServiceReport(input: {
  job: Job;
  customer: Customer | null;
  channel?: ServiceReportSendChannel;
  reportNotes?: string;
  includeBeforePhotos?: boolean;
}): Promise<ServiceReportSendResult> {
  const { job, customer } = input;
  const channel = input.channel ?? "email";
  const includeBeforePhotos = input.includeBeforePhotos === true;

  if (!jobSupportsServiceReport(job)) {
    return {
      ok: false,
      deferred: false,
      message: "Assessments and stops don't get a service report",
    };
  }

  const reportNotes = (
    input.reportNotes !== undefined
      ? input.reportNotes
      : job.customerReportNotes || ""
  ).trim();
  if (!reportNotes) {
    return {
      ok: false,
      deferred: false,
      message: "Add customer notes before sending the service report",
    };
  }

  if (channel === "sms") {
    const phone = customer?.phone?.trim() || "";
    if (!phone) {
      return {
        ok: false,
        deferred: false,
        message: "Add a phone on the customer before SMS stub",
      };
    }
    return {
      ok: true,
      deferred: true,
      message: `SMS stub → ${phone} (Twilio parked)`,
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
  const beforePhotoCount = (job.beforePhotos || []).length;
  const rendered = renderServiceReport(job, customer, {
    portalUrl,
    reportNotes,
    includeBeforePhotos,
  });
  const fields = {
    customerFirstName: customer?.firstName?.trim() || undefined,
    businessName: shop,
    service: (job.service || job.title || "your visit").trim(),
    reportNotes,
    date: job.date || undefined,
    afterPhotoCount,
    beforePhotoCount: includeBeforePhotos ? beforePhotoCount : undefined,
    includeBeforePhotos:
      includeBeforePhotos && beforePhotoCount > 0 ? true : undefined,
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
      includeBeforePhotos,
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
