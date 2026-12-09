import {
  getResendApiKey,
  getResendFromEmail,
  isResendKeyPresent,
} from "@/lib/resend/env";
import { buildResendFromAddress } from "@/lib/resend/from";

export type ResendSendInput = {
  to: string;
  subject: string;
  text: string;
  /** Optional HTML; defaults to escaped plaintext paragraphs. */
  html?: string;
  /** Override default from address (must be a verified Resend domain/sender). */
  from?: string;
  /**
   * Shop / company display name for per-tenant From branding.
   * Combined with the verified mailbox from RESEND_FROM_EMAIL.
   */
  fromDisplayName?: string | null;
  replyTo?: string;
  tags?: Array<{ name: string; value: string }>;
};

export type ResendSendResult = {
  ok: boolean;
  id?: string;
  error?: string;
  /** Machine-readable skip / config reason. */
  reason?: string;
};

function plaintextToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block
        .split("\n")
        .map((line) => line.trimEnd())
        .join("<br />");
      return `<p>${lines}</p>`;
    })
    .join("");
}

/**
 * Send one transactional email via Resend HTTP API.
 * Server-only — never call from the browser with the raw key.
 */
export async function sendResendEmail(
  input: ResendSendInput,
): Promise<ResendSendResult> {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    return {
      ok: false,
      reason: "provider_not_configured",
      error: "Resend is not configured (missing API key)",
    };
  }

  const from = (
    input.from ||
    buildResendFromAddress({ shopDisplayName: input.fromDisplayName }) ||
    getResendFromEmail() ||
    ""
  ).trim();
  if (!from) {
    return {
      ok: false,
      reason: "missing_from_email",
      error:
        "Resend API key is set but RESEND_FROM_EMAIL is missing — cannot send",
    };
  }

  const to = input.to.trim();
  if (!to) {
    return {
      ok: false,
      reason: "missing_recipient",
      error: "Missing recipient email",
    };
  }

  const payload: Record<string, unknown> = {
    from,
    to: [to],
    subject: input.subject,
    text: input.text,
    html: input.html ?? plaintextToHtml(input.text),
  };
  if (input.replyTo?.trim()) {
    payload.reply_to = input.replyTo.trim();
  }
  if (input.tags?.length) {
    payload.tags = input.tags;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
      error?: { message?: string };
    };

    if (!response.ok) {
      const message =
        data.error?.message ||
        data.message ||
        data.name ||
        `Resend HTTP ${response.status}`;
      return {
        ok: false,
        reason: "provider_error",
        error: message,
      };
    }

    return {
      ok: true,
      id: typeof data.id === "string" ? data.id : undefined,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Resend network error";
    return {
      ok: false,
      reason: "provider_error",
      error: message,
    };
  }
}

export function assertServerResendReady(): ResendSendResult | null {
  if (!isResendKeyPresent()) {
    return {
      ok: false,
      reason: "provider_not_configured",
      error: "Resend is not configured (missing API key)",
    };
  }
  if (!getResendFromEmail()) {
    return {
      ok: false,
      reason: "missing_from_email",
      error:
        "Resend API key is set but RESEND_FROM_EMAIL is missing — cannot send",
    };
  }
  return null;
}
