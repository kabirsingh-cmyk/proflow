import { after, NextResponse, type NextRequest } from "next/server";
import {
  getResendWebhookSecret,
  isResendInboundConfigured,
} from "@/lib/inbound/env";
import { processInboundReceived } from "@/lib/inbound/process";
import { verifyResendWebhook } from "@/lib/inbound/verify-webhook";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  WEBHOOK_JSON_BODY_MAX_BYTES,
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readRequestTextCapped,
} from "@/lib/json-body";

/**
 * Resend inbound webhook (`email.received`).
 * Verify Svix signature → 200 fast → fetch body + store + optional #14.2 triage.
 */

type EmailReceivedData = {
  email_id?: unknown;
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  created_at?: unknown;
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v)).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

export async function POST(request: NextRequest) {
  if (!isResendInboundConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "RESEND_WEBHOOK_SECRET / RESEND_INBOUND_DOMAIN not set — inbound disabled",
      },
      { status: 503 },
    );
  }
  const secret = getResendWebhookSecret()!;
  let body = "";
  try {
    body = await readRequestTextCapped(request, WEBHOOK_JSON_BODY_MAX_BYTES);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    throw error;
  }
  const valid = verifyResendWebhook(
    body,
    {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
    },
    secret,
  );
  if (!valid) {
    return NextResponse.json({ ok: false, error: "Bad signature" }, { status: 401 });
  }

  let payload: { type?: unknown; data?: EmailReceivedData; created_at?: unknown };
  try {
    payload = JSON.parse(body) as typeof payload;
  } catch {
    return NextResponse.json({ ok: true, skipped: "unreadable" });
  }

  const type = asString(payload.type);
  if (type && type !== "email.received") {
    return NextResponse.json({ ok: true, skipped: "ignored_event" });
  }

  const data = payload.data ?? {};
  const emailId = asString(data.email_id);
  if (!emailId) {
    return NextResponse.json({ ok: true, skipped: "missing_email_id" });
  }

  const sb = createAdminClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }

  const meta = {
    emailId,
    from: asString(data.from),
    to: asStringList(data.to),
    subject: asString(data.subject),
    createdAt:
      asString(data.created_at) || asString(payload.created_at) || undefined,
  };

  after(async () => {
    try {
      await processInboundReceived(sb, meta);
    } catch (error) {
      console.error("[resend/inbound] process failed", error);
    }
  });

  return NextResponse.json({ ok: true, accepted: true });
}
