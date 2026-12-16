import { NextResponse } from "next/server";
import {
  parseAndRenderNotifyEmail,
  renderServiceReportEmail,
} from "@/lib/notify/email-fields";
import { mockNotifyProvider } from "@/lib/notify/providers/mock";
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
import { replyToForNotify } from "@/lib/inbound/reply-to-for-notify";
import { isResendKeyPresent } from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  customerFromRows,
  jobFromRow,
  settingsFromJson,
} from "@/lib/workspace/mappers";

type EmailBody = {
  kind?: unknown;
  channel?: unknown;
  to?: unknown;
  /** Rejected — templates are rendered server-side from `fields`. */
  subject?: unknown;
  /** Rejected — templates are rendered server-side from `fields`. */
  body?: unknown;
  fields?: unknown;
  entityId?: unknown;
  customerId?: unknown;
  dedupeKey?: unknown;
  meta?: unknown;
  /** Shop / company display name for Resend From branding. */
  fromDisplayName?: unknown;
};

const KINDS = new Set<NotifyEventKind>([
  "visit_reminder",
  "en_route",
  "invoice_due",
  "invoice_sent",
  "portal_invite",
  "team_invite",
  "invoice_followup",
  "quote_followup",
  "quote_sent",
  "timesheet_nudge",
  "service_report",
]);

/**
 * Who may trigger each kind. `member` = any org member (techs mark En route
 * from the field); `office` = owner/admin/office. A Record so a new kind fails
 * tsc until someone decides its tier.
 */
const KIND_TIER: Record<NotifyEventKind, "member" | "office"> = {
  en_route: "member",
  // Field close-out — crew can email the customer report after complete.
  service_report: "member",
  visit_reminder: "office",
  invoice_due: "office",
  invoice_sent: "office",
  portal_invite: "office",
  team_invite: "office",
  invoice_followup: "office",
  quote_followup: "office",
  quote_sent: "office",
  // Internal tech email, but sent only from Backoffice confirm (office+).
  timesheet_nudge: "office",
};

type AuthResult =
  | { ok: true; roles: MembershipRole[] }
  | { ok: false; status: number; reason: string; error: string };

/**
 * Require a signed-in Supabase user with at least one org membership.
 * Without Supabase (pure local demo) only the mock path is allowed: a live
 * Resend key with no auth backend would be an open relay.
 */
async function authorizeSender(): Promise<AuthResult> {
  if (!isSupabaseConfigured()) {
    if (isResendKeyPresent()) {
      return {
        ok: false,
        status: 503,
        reason: "auth_not_configured",
        error: "Email sending requires Supabase auth when Resend is configured",
      };
    }
    return { ok: true, roles: ["owner"] };
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      status: 401,
      reason: "not_signed_in",
      error: "Sign in to send email",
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

function looksLikeEmail(to: string): boolean {
  // Practical gate — Resend will still validate delivery.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) && to.length <= 320;
}

type Row = Record<string, unknown>;

/**
 * service_report must not trust the browser: load job + customer + shop from
 * the caller's Supabase session (RLS) and ignore request to / notes / link.
 */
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
      to = customer.email.trim();
      customerFirstName = customer.firstName?.trim() || undefined;
      customerId = customer.id;
    }
  }
  if (!to || !looksLikeEmail(to)) {
    return { error: "Add an email on the customer before sending" };
  }

  const afterPhotoCount = (job.afterPhotos || []).length;
  const portalUrl = `${input.origin.replace(/\/$/, "")}/login?next=${encodeURIComponent(`/portal/jobs/${encodeURIComponent(job.id)}`)}`;
  const fields = {
    customerFirstName,
    businessName: shop,
    service: (job.service || job.title || "your visit").trim(),
    reportNotes,
    date: job.date?.trim() || undefined,
    afterPhotoCount,
    portalUrl,
  };
  const rendered = renderServiceReportEmail(fields);
  return {
    kind: "service_report",
    channel: "email",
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
      afterPhotoCount,
    },
  };
}

async function parseMessage(
  body: EmailBody,
  origin: string,
): Promise<NotifyMessage | { error: string }> {
  // Free-form abuse: office must not supply arbitrary subject/body copy.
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
  const channel = (asString(body.channel) || "email") as NotifyChannel;
  if (channel !== "email") {
    return { error: "This endpoint only sends email" };
  }

  // Prefer POST /api/jobs/[id]/service-report/send. If this kind still hits
  // the bus with Supabase up, rebuild from the DB and ignore client to/fields.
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
  if (!looksLikeEmail(to)) return { error: "Invalid recipient email" };

  const rendered = parseAndRenderNotifyEmail({
    kind,
    to,
    fields: body.fields,
  });
  if ("error" in rendered) {
    return { error: rendered.error };
  }

  return {
    kind,
    channel: "email",
    to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: asString(body.entityId) || `email-${Date.now().toString(36)}`,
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
 * Server email send for the notify bus + portal/team invite buttons.
 * Requires a signed-in org member; customer/invite kinds require office+.
 * Subject/body are rendered from allowlisted `fields` only (no free-form).
 * - Resend key present → live Resend (clear error if from missing / API fails)
 * - No key → mock/console (local/demo); never pretends Resend succeeded
 */
export async function POST(request: Request) {
  const auth = await authorizeSender();
  if (!auth.ok) {
    return NextResponse.json(
      {
        ok: false,
        provider: "resend",
        reason: auth.reason,
        error: auth.error,
      },
      { status: auth.status },
    );
  }

  let body: EmailBody = {};
  try {
    body = (await request.json()) as EmailBody;
  } catch {
    return NextResponse.json(
      { ok: false, provider: "resend", error: "Invalid JSON" } satisfies Partial<NotifySendResult> & {
        error: string;
      },
      { status: 400 },
    );
  }

  const origin = new URL(request.url).origin;
  const parsed = await parseMessage(body, origin);
  if ("error" in parsed) {
    return NextResponse.json(
      {
        ok: false,
        provider: "resend",
        reason: "invalid_template",
        error: parsed.error,
      },
      { status: 400 },
    );
  }

  // Trusted service_report stamps shop From from the org row, not the browser.
  if (parsed.kind === "service_report" && parsed.meta?.shopDisplayName) {
    body.fromDisplayName = parsed.meta.shopDisplayName;
  }

  if (
    KIND_TIER[parsed.kind] === "office" &&
    !auth.roles.some((role) => isOfficeOrAbove(role))
  ) {
    return NextResponse.json(
      {
        ok: false,
        provider: "resend",
        reason: "forbidden",
        error: "Only owners, admins, or office can send this email",
      },
      { status: 403 },
    );
  }

  if (!isResendKeyPresent()) {
    const mockResult = await mockNotifyProvider.send(parsed);
    return NextResponse.json({
      ...mockResult,
      demo: true,
      message: "Resend not configured — logged via mock provider",
    });
  }

  const fromDisplayName =
    typeof body.fromDisplayName === "string" && body.fromDisplayName.trim()
      ? body.fromDisplayName.trim()
      : typeof parsed.meta?.shopDisplayName === "string" &&
          parsed.meta.shopDisplayName.trim()
        ? parsed.meta.shopDisplayName.trim()
        : typeof parsed.meta?.businessName === "string" &&
            parsed.meta.businessName.trim()
          ? parsed.meta.businessName.trim()
          : typeof parsed.meta?.orgName === "string" &&
              parsed.meta.orgName.trim()
            ? parsed.meta.orgName.trim()
            : null;

  const replyTo = await replyToForNotify({
    kind: parsed.kind,
    entityId: parsed.entityId,
    customerId: parsed.customerId,
  });

  const result = await sendResendEmail({
    to: parsed.to,
    subject: parsed.subject,
    text: parsed.body,
    fromDisplayName,
    replyTo: replyTo ?? undefined,
    tags: [
      { name: "kind", value: parsed.kind },
      { name: "channel", value: "email" },
    ],
  });

  if (!result.ok) {
    const status =
      result.reason === "missing_from_email" ||
      result.reason === "provider_not_configured"
        ? 503
        : 502;
    return NextResponse.json(
      {
        ok: false,
        provider: "resend" as const,
        skipped: result.reason === "provider_not_configured",
        reason: result.reason || "provider_error",
        error: result.error,
      },
      { status },
    );
  }

  return NextResponse.json({
    ok: true,
    provider: "resend" as const,
    externalId: result.id,
  } satisfies NotifySendResult);
}
