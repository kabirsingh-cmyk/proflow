/**
 * Twilio env — never commit secrets.
 *
 * Required to send: TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN, plus a sender.
 * Prefer TWILIO_MESSAGING_SERVICE_SID when set; fall back to TWILIO_FROM_NUMBER.
 */

export function getTwilioAccountSid(): string | undefined {
  return process.env.TWILIO_ACCOUNT_SID?.trim() || undefined;
}

export function getTwilioAuthToken(): string | undefined {
  return process.env.TWILIO_AUTH_TOKEN?.trim() || undefined;
}

export function getTwilioFromNumber(): string | undefined {
  return process.env.TWILIO_FROM_NUMBER?.trim() || undefined;
}

export function getTwilioMessagingServiceSid(): string | undefined {
  return process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() || undefined;
}

/** True when account credentials and a sender (messaging service or from number) are present. */
export function isTwilioConfigured(): boolean {
  return Boolean(
    getTwilioAccountSid() &&
      getTwilioAuthToken() &&
      (getTwilioMessagingServiceSid() || getTwilioFromNumber()),
  );
}

export type TwilioSender =
  | { kind: "messaging_service"; messagingServiceSid: string }
  | { kind: "from_number"; from: string };

/** Messaging service wins when set; otherwise the from number. */
export function getTwilioSender(): TwilioSender | null {
  const messagingServiceSid = getTwilioMessagingServiceSid();
  if (messagingServiceSid) {
    return { kind: "messaging_service", messagingServiceSid };
  }
  const from = getTwilioFromNumber();
  if (from) return { kind: "from_number", from };
  return null;
}
