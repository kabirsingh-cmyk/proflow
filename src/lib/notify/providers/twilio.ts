import type { NotifyMessage, NotifySendResult } from "@/lib/notify/types";
import type { NotifyProvider } from "@/lib/notify/providers/types";

/**
 * Twilio SMS stub — not wired until TWILIO_* env is set. Bus stays on mock.
 */
export function isTwilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim(),
  );
}

export const twilioNotifyProvider: NotifyProvider = {
  id: "twilio",
  get configured() {
    return isTwilioConfigured();
  },

  async send(message: NotifyMessage): Promise<NotifySendResult> {
    if (!isTwilioConfigured()) {
      return {
        ok: false,
        provider: "twilio",
        skipped: true,
        reason: "provider_not_configured",
      };
    }
    void message;
    return {
      ok: false,
      provider: "twilio",
      skipped: true,
      reason: "provider_not_configured",
    };
  },
};
