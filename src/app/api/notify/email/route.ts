import { NextResponse } from "next/server";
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
import { isResendKeyPresent } from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type EmailBody = {
  kind?: unknown;
  channel?: unknown;
  to?: unknown;
  subject?: unknown;
  body?: unknown;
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
]);

/**
 * Who may trigger each kind. `member` = any org member (techs mark En route
 * from the field); `office` = owner/admin/office. A Record so a new kind fails
 * tsc until someone decides its tier.
 */
const KIND_TIER: Record<NotifyEventKind, "member" | "office"> = {
  en_route: "member",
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

function parseMessage(body: EmailBody): NotifyMessage | { error: string } {
  const kind = asString(body.kind) as NotifyEventKind;
  if (!KINDS.has(kind)) {
    return { error: "Invalid notify kind" };
  }
  const channel = (asString(body.channel) || "email") as NotifyChannel;
  if (channel !== "email") {
    return { error: "This endpoint only sends email" };
  }
  const to = asString(body.to).trim();
  const subject = asString(body.subject).trim();
  const text = asString(body.body);
  if (!to) return { error: "Missing recipient" };
  if (!subject) return { error: "Missing subject" };
  if (!text.trim()) return { error: "Missing body" };

  return {
    kind,
    channel: "email",
    to,
    subject,
    body: text,
    entityId: asString(body.entityId) || `email-${Date.now().toString(36)}`,
    customerId:
      typeof body.customerId === "string" && body.customerId.trim()
        ? body.customerId.trim()
        : null,
    dedupeKey:
      asString(body.dedupeKey) ||
      `${kind}:${to}:${subject}:${Date.now().toString(36)}`,
    meta:
      body.meta && typeof body.meta === "object"
        ? (body.meta as Record<string, unknown>)
        : undefined,
  };
}

/**
 * Server email send for the notify bus + portal/team invite buttons.
 * Requires a signed-in org member; customer/invite kinds require office+.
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

  const parsed = parseMessage(body);
  if ("error" in parsed) {
    return NextResponse.json(
      {
        ok: false,
        provider: "resend",
        reason: "missing_recipient",
        error: parsed.error,
      },
      { status: 400 },
    );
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

  const result = await sendResendEmail({
    to: parsed.to,
    subject: parsed.subject,
    text: parsed.body,
    fromDisplayName,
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
