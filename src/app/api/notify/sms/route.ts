import { NextResponse } from "next/server";
import { parseAndRenderNotifySms } from "@/lib/notify/sms-fields";
import type {
  NotifyChannel,
  NotifyEventKind,
  NotifyMessage,
  NotifySendResult,
} from "@/lib/notify/types";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  customerFromRows,
  jobFromRow,
  settingsFromJson,
} from "@/lib/workspace/mappers";
import { isTwilioConfigured } from "@/lib/twilio/env";
import { toTwilioE164 } from "@/lib/twilio/phone";
import { sendTwilioSms, twilioFailureMessage } from "@/lib/twilio/send";

type SmsBody = {
  kind?: unknown;
  channel?: unknown;
  to?: unknown;
  subject?: unknown;
  body?: unknown;
  fields?: unknown;
  entityId?: unknown;
  customerId?: unknown;
  dedupeKey?: unknown;
  meta?: unknown;
};

const KINDS = new Set<NotifyEventKind>([
  "visit_reminder",
  "en_route",
  "invoice_due",
  "invoice_sent",
  "quote_sent",
  "service_report",
]);

const KIND_TIER: Record<
  "visit_reminder" | "en_route" | "invoice_due" | "invoice_sent" | "quote_sent" | "service_report",
  "member" | "office"
> = {
  en_route: "member",
  service_report: "member",
  visit_reminder: "office",
  invoice_due: "office",
  invoice_sent: "office",
  quote_sent: "office",
};

type AuthResult =
  | { ok: true; roles: MembershipRole[] }
  | { ok: false; status: number; reason: string; error: string };

async function authorizeSender(): Promise<AuthResult> {
  if (!isSupabaseConfigured()) {
    if (isTwilioConfigured()) {
      return {
        ok: false,
        status: 503,
        reason: "auth_not_configured",
        error: "SMS sending requires Supabase auth when Twilio is configured",
      };
    }
    return {
      ok: false,
      status: 503,
      reason: "provider_not_configured",
      error: "Twilio is not configured — cannot send text",
    };
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      status: 401,
      reason: "not_signed_in",
      error: "Sign in to send text",
    };
  }

  const { data, error } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", user.id);
  const roles = (error ? [] : (data ?? []))
    .map((row) => parseMembershipRole(row.role))
    .filter((role): role is MembershipRole => role !== null);
  if (roles.length === 0) {
    return {
      ok: false,
      status: 401,
      reason: "no_org",
      error: "No workspace membership for this user",
    };
  }
  return { ok: true, roles };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

type Row = Record<string, unknown>;

async function resolveTrustedServiceReport(input: {
  entityId: string;
  origin: string;
  dedupeKey?: string;
  meta?: Record<string, unknown>;
}): Promise<NotifyMessage | { error: string }> {
  const entityId = input.entityId.trim();
  if (!entityId) return { error: "Missing job id for service report" };

  const sb = await createClient();
  const { data: jobRow, error: jobError } = await sb
    .from("jobs")
    .select("*")
    .eq("id", entityId)
    .maybeSingle();
  if (jobError) return { error: jobError.message };
  if (!jobRow) return { error: "Job not found" };

  const job = jobFromRow(jobRow as Row);
  if (job.kind !== "job") {
    return { error: "Assessments and stops don't get a service report" };
  }
  const reportNotes = (job.customerReportNotes || "").trim();
  if (!reportNotes) {
    return { error: "Add customer notes before sending the service report" };
  }

  const orgId = String((jobRow as Row).organization_id);
  const { data: orgRow } = await sb
    .from("organizations")
    .select("name,settings")
    .eq("id", orgId)
    .maybeSingle();
  const settings = settingsFromJson((orgRow as Row | null)?.settings);
  const shop =
    settings.businessName?.trim() ||
    String((orgRow as Row | null)?.name ?? "").trim() ||
    "your service team";

  let customerFirstName: string | undefined;
  let customerId: string | null = job.customerId || null;
  let to = "";
  if (job.customerId) {
    const { data: customerRow } = await sb
      .from("customers")
      .select("*")
      .eq("id", job.customerId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (customerRow) {
      const customer = customerFromRows(customerRow as Row, [], []);
      to = customer.phone.trim();
      customerFirstName = customer.firstName?.trim() || undefined;
      customerId = customer.id;
    }
  }
  if (!to || !toTwilioE164(to)) {
    return { error: "Add a phone on the customer before sending" };
  }

  const portalUrl = `${input.origin.replace(/\/$/, "")}/login?next=${encodeURIComponent(`/portal/jobs/${encodeURIComponent(job.id)}`)}`;
  const fields = {
    customerFirstName,
    businessName: shop,
    service: (job.service || job.title || "your visit").trim(),
    reportNotes,
    date: job.date?.trim() || undefined,
    portalUrl,
  };
  const rendered = parseAndRenderNotifySms({
    kind: "service_report",
    fields,
  });
  if ("error" in rendered) return { error: rendered.error };
  return {
    kind: "service_report",
    channel: "sms",
    to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: job.id,
    customerId,
    dedupeKey:
      input.dedupeKey?.trim() ||
      `service_report:${job.id}:${Date.now().toString(36)}`,
    fields,
    meta: {
      ...(input.meta || {}),
      businessName: shop,
      shopDisplayName: shop,
    },
  };
}

async function parseMessage(
  body: SmsBody,
  origin: string,
): Promise<NotifyMessage | { error: string }> {
  if (body.subject !== undefined || body.body !== undefined) {
    return {
      error:
        "Free-form subject/body are not accepted; use allowlisted template fields",
    };
  }

  const kind = asString(body.kind) as NotifyEventKind;
  if (!KINDS.has(kind)) {
    return { error: "Invalid notify kind" };
  }
  const channel = (asString(body.channel) || "sms") as NotifyChannel;
  if (channel !== "sms") {
    return { error: "This endpoint only sends SMS" };
  }

  if (kind === "service_report" && isSupabaseConfigured()) {
    return resolveTrustedServiceReport({
      entityId: asString(body.entityId),
      origin,
      dedupeKey: asString(body.dedupeKey) || undefined,
      meta:
        body.meta && typeof body.meta === "object"
          ? (body.meta as Record<string, unknown>)
          : undefined,
    });
  }

  const to = asString(body.to).trim();
  if (!to) return { error: "Missing recipient" };
  if (!toTwilioE164(to)) return { error: "Invalid recipient phone" };

  const rendered = parseAndRenderNotifySms({
    kind,
    fields: body.fields,
  });
  if ("error" in rendered) {
    return { error: rendered.error };
  }

  return {
    kind,
    channel: "sms",
    to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: asString(body.entityId) || `sms-${Date.now().toString(36)}`,
    customerId:
      typeof body.customerId === "string" && body.customerId.trim()
        ? body.customerId.trim()
        : null,
    dedupeKey:
      asString(body.dedupeKey) ||
      `${kind}:${to}:${rendered.subject}:${Date.now().toString(36)}`,
    fields:
      body.fields && typeof body.fields === "object"
        ? (body.fields as NotifyMessage["fields"])
        : undefined,
    meta:
      body.meta && typeof body.meta === "object"
        ? (body.meta as Record<string, unknown>)
        : undefined,
  };
}

/**
 * Server SMS send for the notify bus.
 * Requires a signed-in org member; customer kinds require office+ except
 * en route and service report. Body is rendered from allowlisted fields.
 * Unconfigured Twilio is a failure — never a mock success.
 */
export async function POST(request: Request) {
  const auth = await authorizeSender();
  if (!auth.ok) {
    return NextResponse.json(
      {
        ok: false,
        provider: "twilio",
        reason: auth.reason,
        error: auth.error,
      },
      { status: auth.status },
    );
  }

  let body: SmsBody = {};
  try {
    body = (await request.json()) as SmsBody;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        provider: "twilio",
        error: "Invalid JSON",
      } satisfies Partial<NotifySendResult> & { error: string },
      { status: 400 },
    );
  }

  const origin = new URL(request.url).origin;
  const parsed = await parseMessage(body, origin);
  if ("error" in parsed) {
    return NextResponse.json(
      {
        ok: false,
        provider: "twilio",
        reason: "invalid_template",
        error: parsed.error,
      },
      { status: 400 },
    );
  }

  const tier =
    parsed.kind === "en_route" ||
    parsed.kind === "service_report" ||
    parsed.kind === "visit_reminder" ||
    parsed.kind === "invoice_due" ||
    parsed.kind === "invoice_sent" ||
    parsed.kind === "quote_sent"
      ? KIND_TIER[parsed.kind]
      : "office";
  if (tier === "office" && !auth.roles.some((role) => isOfficeOrAbove(role))) {
    return NextResponse.json(
      {
        ok: false,
        provider: "twilio",
        reason: "forbidden",
        error: "Only owners, admins, or office can send this text",
      },
      { status: 403 },
    );
  }

  if (!isTwilioConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        provider: "twilio" as const,
        skipped: true,
        reason: "provider_not_configured",
        error: "Twilio is not configured — cannot send text",
      },
      { status: 503 },
    );
  }

  const result = await sendTwilioSms({
    to: parsed.to,
    body: parsed.body,
  });

  if (!result.ok) {
    const status =
      result.reason === "missing_from_number" ||
      result.reason === "provider_not_configured"
        ? 503
        : 502;
    return NextResponse.json(
      {
        ok: false,
        provider: "twilio" as const,
        skipped: result.reason === "provider_not_configured",
        reason: result.reason || "provider_error",
        error: twilioFailureMessage(result.reason, result.error),
      },
      { status },
    );
  }

  return NextResponse.json({
    ok: true,
    provider: "twilio" as const,
    externalId: result.id,
  } satisfies NotifySendResult);
}
