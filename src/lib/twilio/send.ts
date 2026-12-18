import {
  getTwilioAccountSid,
  getTwilioAuthToken,
  getTwilioSender,
  isTwilioConfigured,
} from "@/lib/twilio/env";
import { toTwilioE164 } from "@/lib/twilio/phone";

export type TwilioSendInput = {
  to: string;
  body: string;
  /** Absolute URL Twilio posts delivery status to. Required on every send. */
  statusCallback: string;
};

export type TwilioSendResult = {
  ok: boolean;
  id?: string;
  error?: string;
  reason?: string;
};

/**
 * Build the Messages.json form body. Messaging service SID is preferred;
 * From is used only when no messaging service is set.
 */
export function twilioMessageFields(input: {
  to: string;
  body: string;
  statusCallback: string;
}): Record<string, string> | { error: string; reason: string } {
  const to = toTwilioE164(input.to);
  if (!to) {
    return { error: "Invalid recipient phone", reason: "invalid_recipient" };
  }
  const body = input.body.trim();
  if (!body) {
    return { error: "Missing SMS body", reason: "missing_body" };
  }
  if (body.length > 1600) {
    return { error: "SMS body is too long", reason: "body_too_long" };
  }

  const sender = getTwilioSender();
  if (!sender) {
    return {
      error:
        "Twilio account is set but TWILIO_MESSAGING_SERVICE_SID and TWILIO_FROM_NUMBER are missing — cannot send",
      reason: "missing_from_number",
    };
  }

  const statusCallback = input.statusCallback.trim();
  if (!statusCallback) {
    return {
      error: "Missing SMS status callback URL",
      reason: "missing_status_callback",
    };
  }

  const fields: Record<string, string> = {
    To: to,
    Body: body,
    StatusCallback: statusCallback,
  };
  if (sender.kind === "messaging_service") {
    fields.MessagingServiceSid = sender.messagingServiceSid;
  } else {
    fields.From = sender.from;
  }
  return fields;
}

/**
 * Send one transactional SMS via Twilio REST.
 * Server-only — never call from the browser with the raw auth token.
 */
export async function sendTwilioSms(
  input: TwilioSendInput,
): Promise<TwilioSendResult> {
  const accountSid = getTwilioAccountSid();
  const authToken = getTwilioAuthToken();
  if (!accountSid || !authToken) {
    return {
      ok: false,
      reason: "provider_not_configured",
      error: "Twilio is not configured (missing account SID or auth token)",
    };
  }
  if (!isTwilioConfigured()) {
    return {
      ok: false,
      reason: "missing_from_number",
      error:
        "Twilio account is set but TWILIO_MESSAGING_SERVICE_SID and TWILIO_FROM_NUMBER are missing — cannot send",
    };
  }

  const fields = twilioMessageFields({
    to: input.to,
    body: input.body,
    statusCallback: input.statusCallback,
  });
  if ("error" in fields) {
    return { ok: false, reason: fields.reason, error: fields.error };
  }

  const payload = new URLSearchParams(fields);
  const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");

  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: payload,
      },
    );

    const data = (await response.json().catch(() => ({}))) as {
      sid?: string;
      message?: string;
      error_message?: string;
      status?: string;
    };

    if (!response.ok) {
      const message =
        data.message ||
        data.error_message ||
        `Twilio HTTP ${response.status}`;
      return {
        ok: false,
        reason: "provider_error",
        error: message,
      };
    }

    return {
      ok: true,
      id: typeof data.sid === "string" ? data.sid : undefined,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Twilio network error";
    return {
      ok: false,
      reason: "provider_error",
      error: message,
    };
  }
}

/** Office-facing copy for a Twilio send failure. Never includes secrets. */
export function twilioFailureMessage(
  reason?: string,
  error?: string,
): string {
  if (reason === "provider_not_configured") {
    return "Twilio is not configured — cannot send text";
  }
  if (reason === "missing_from_number") {
    return "Twilio is set but no messaging service or from number is configured";
  }
  if (
    reason === "missing_status_callback" ||
    reason === "delivery_untracked"
  ) {
    return "Could not start delivery tracking for this text";
  }
  if (reason === "invalid_recipient") {
    return "Customer phone is not a valid number for SMS";
  }
  if (reason === "proflow_messages_off") {
    return "Turn on customer messages in Business settings to send";
  }
  if (
    reason === "messaging_not_approved" ||
    reason ===
      "Customer messages are turned off until your account is approved — contact support." ||
    error ===
      "Customer messages are turned off until your account is approved — contact support."
  ) {
    return "Customer messages are turned off until your account is approved — contact support.";
  }
  return error || reason || "Could not send text";
}
