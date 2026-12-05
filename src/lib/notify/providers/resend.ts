import type { NotifyMessage, NotifySendResult } from "@/lib/notify/types";
import type { NotifyProvider } from "@/lib/notify/providers/types";

/**
 * Resend email stub — not wired until RESEND_API_KEY is set and MVP notify
 * keys are approved. Always reports not_configured so the bus keeps using mock.
 */
export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export const resendNotifyProvider: NotifyProvider = {
  id: "resend",
  get configured() {
    return isResendConfigured();
  },

  async send(message: NotifyMessage): Promise<NotifySendResult> {
    if (!isResendConfigured()) {
      return {
        ok: false,
        provider: "resend",
        skipped: true,
        reason: "provider_not_configured",
      };
    }
    // Live Resend send lands in a later PR — refuse accidental live calls.
    void message;
    return {
      ok: false,
      provider: "resend",
      skipped: true,
      reason: "provider_not_configured",
    };
  },
};
