import { NextResponse } from "next/server";
import {
  emailKindRequiresMessagingApproval,
  MESSAGING_NOT_APPROVED,
  MESSAGING_NOT_APPROVED_MESSAGE,
  orgCanSendCustomerMessages,
} from "@/lib/notify/customer-message-approval";
import { parseAndRenderNotifyEmail } from "@/lib/notify/email-fields";
import {
  holdEmailSend,
  releaseEmailSendHold,
  type EmailSendHold,
} from "@/lib/notify/email-guard";
import { parseTrustedEmailRequest } from "@/lib/notify/email-notify-request";
import { resolveTrustedEmail } from "@/lib/notify/email-trusted";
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
import type { SupabaseClient } from "@supabase/supabase-js";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";

type EmailBody = {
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
  fromDisplayName?: unknown;
  variant?: unknown;
  periodStart?: unknown;
  periodEnd?: unknown;
  customSubject?: unknown;
  customBody?: unknown;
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
  service_report: "member",
  visit_reminder: "office",
  invoice_due: "office",
  invoice_sent: "office",
  portal_invite: "office",
  team_invite: "office",
  invoice_followup: "office",
  quote_followup: "office",
  quote_sent: "office",
  timesheet_nudge: "office",
};

type AuthResult =
  | {
      ok: true;
      roles: MembershipRole[];
      userId: string | null;
      sb: SupabaseClient | null;
    }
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
    return { ok: true, roles: ["owner"], userId: null, sb: null };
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
  return { ok: true, roles, userId: user.id, sb };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function looksLikeEmail(to: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) && to.length <= 320;
}

/** Local demo only — no database to load. Live sends never use this path. */
async function parseDemoMessage(
  body: EmailBody,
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
  const channel = (asString(body.channel) || "email") as NotifyChannel;
  if (channel !== "email") {
    return { error: "This endpoint only sends email" };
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
  };
}

async function rolesForOrg(
  sb: SupabaseClient,
  userId: string,
  organizationId: string,
): Promise<MembershipRole[]> {
  const { data } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", organizationId);
  return (data ?? [])
    .map((row) => parseMembershipRole(row.role))
    .filter((role): role is MembershipRole => role !== null);
}

/**
 * Server email send for the notify bus + portal/team invite buttons.
 * Requires a signed-in org member; customer/invite kinds require office+.
 * With Supabase, recipient and template fields are loaded from the named row.
 * Client `to` and template fields are rejected. Follow-up emails may still
 * carry office-edited customSubject/customBody. A database claim records one
 * send per shop, kind, entity, and America/Los_Angeles day, and the hourly
 * cap is counted in Postgres.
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
    body = (await readJsonBody(request)) as EmailBody;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json(
      { ok: false, provider: "resend", error: "Invalid JSON" } satisfies Partial<NotifySendResult> & {
        error: string;
      },
      { status: 400 },
    );
  }

  const origin = new URL(request.url).origin;
  let parsed: NotifyMessage;
  let organizationId: string | null = null;
  let shopDisplayName: string | null = null;
  let orgRoles = auth.roles;
  let enRouteVariant: string | undefined;
  let claimEntityId: string | undefined;

  if (auth.sb && auth.userId) {
    const trusted = parseTrustedEmailRequest(body);
    if ("error" in trusted) {
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: "invalid_template",
          error: trusted.error,
        },
        { status: 400 },
      );
    }
    const resolved = await resolveTrustedEmail(auth.sb, trusted, origin);
    if ("error" in resolved) {
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: "invalid_template",
          error: resolved.error,
        },
        { status: resolved.status ?? 400 },
      );
    }
    parsed = resolved.message;
    organizationId = resolved.organizationId;
    shopDisplayName = resolved.shopDisplayName;
    enRouteVariant = trusted.variant;
    claimEntityId = resolved.claimEntityId;
    orgRoles = await rolesForOrg(auth.sb, auth.userId, organizationId);
    if (orgRoles.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: "forbidden",
          error: "No workspace membership for this record",
        },
        { status: 403 },
      );
    }
  } else {
    const demo = await parseDemoMessage(body);
    if ("error" in demo) {
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: "invalid_template",
          error: demo.error,
        },
        { status: 400 },
      );
    }
    parsed = demo;
  }

  if (
    KIND_TIER[parsed.kind] === "office" &&
    !orgRoles.some((role) => isOfficeOrAbove(role))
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

  if (
    auth.sb &&
    organizationId &&
    emailKindRequiresMessagingApproval(parsed.kind)
  ) {
    const approval = await orgCanSendCustomerMessages(auth.sb, organizationId);
    if ("error" in approval) {
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: "guard_error",
          error: approval.error,
        },
        { status: 500 },
      );
    }
    if (!approval.allowed) {
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: MESSAGING_NOT_APPROVED,
          error: MESSAGING_NOT_APPROVED_MESSAGE,
        },
        { status: 403 },
      );
    }
  }

  let hold: EmailSendHold | null = null;
  if (auth.sb && organizationId) {
    const held = await holdEmailSend(auth.sb, {
      orgId: organizationId,
      kind: parsed.kind,
      entityId: claimEntityId ?? parsed.entityId,
      variant: enRouteVariant,
    });
    if (!held.ok) {
      if (held.reason === "already_sent") {
        return NextResponse.json({
          ok: false,
          skipped: true,
          provider: "resend",
          reason: "already_sent",
          error: held.error,
        });
      }
      if (held.reason === "rate_limited") {
        return NextResponse.json(
          {
            ok: false,
            provider: "resend",
            reason: "rate_limited",
            error: held.error,
          },
          {
            status: 429,
            headers: { "Retry-After": String(held.retryAfterSec ?? 60) },
          },
        );
      }
      return NextResponse.json(
        {
          ok: false,
          provider: "resend",
          reason: "guard_error",
          error: held.error,
        },
        { status: 500 },
      );
    }
    hold = held.hold;
  }

  if (!isResendKeyPresent()) {
    try {
      const mockResult = await mockNotifyProvider.send(parsed);
      if (!mockResult.ok && hold && auth.sb) {
        await releaseEmailSendHold(auth.sb, hold);
      }
      return NextResponse.json({
        ...mockResult,
        demo: true,
        message: "Resend not configured — logged via mock provider",
      });
    } catch (err) {
      if (hold && auth.sb) {
        await releaseEmailSendHold(auth.sb, hold);
      }
      throw err;
    }
  }

  const fromDisplayName =
    shopDisplayName ||
    (typeof parsed.meta?.shopDisplayName === "string" &&
    parsed.meta.shopDisplayName.trim()
      ? parsed.meta.shopDisplayName.trim()
      : null);

  let result: Awaited<ReturnType<typeof sendResendEmail>>;
  try {
    const replyTo = await replyToForNotify({
      kind: parsed.kind,
      entityId: parsed.entityId,
      customerId: parsed.customerId,
      organizationId,
    });

    result = await sendResendEmail({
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
  } catch (err) {
    if (hold && auth.sb) {
      await releaseEmailSendHold(auth.sb, hold);
    }
    throw err;
  }

  if (!result.ok) {
    if (hold && auth.sb) {
      await releaseEmailSendHold(auth.sb, hold);
    }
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
