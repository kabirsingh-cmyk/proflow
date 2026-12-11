import { NextResponse } from "next/server";
import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import type {
  NotifyChannel,
  NotifyEventKind,
  NotifyMessage,
  NotifySendResult,
} from "@/lib/notify/types";
import { isResendKeyPresent } from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";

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
  "portal_invite",
  "team_invite",
  "invoice_followup",
  "quote_followup",
  "timesheet_nudge",
]);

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
 * - Resend key present → live Resend (clear error if from missing / API fails)
 * - No key → mock/console (local/demo); never pretends Resend succeeded
 */
export async function POST(request: Request) {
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
