import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import { resendNotifyProvider } from "@/lib/notify/providers/resend";
import { twilioNotifyProvider } from "@/lib/notify/providers/twilio";
import type { NotifyProvider } from "@/lib/notify/providers/types";
import type { NotifyChannel, NotifyProviderId } from "@/lib/notify/types";
import { isResendKeyPresent } from "@/lib/resend/env";
import { isTwilioConfigured } from "@/lib/twilio/env";

/**
 * Resolve the delivery provider for a channel.
 *
 * Email: live Resend whenever an API key is present (server). Browser always
 * routes email through the Resend provider → `/api/notify/email`.
 * Missing Resend key → mock (local/demo).
 *
 * SMS: always Twilio. Browser posts to `/api/notify/sms`. When Twilio is not
 * configured the send fails — SMS never mock-succeeds.
 */
export function resolveNotifyProvider(channel: NotifyChannel): NotifyProvider {
  if (channel === "email") {
    if (typeof window !== "undefined") {
      return resendNotifyProvider;
    }
    if (isResendKeyPresent()) {
      return resendNotifyProvider;
    }
    return mockNotifyProvider;
  }

  return twilioNotifyProvider;
}

export function notifyProviderStatus(): Record<
  NotifyProviderId,
  { configured: boolean; activeDefault: boolean }
> {
  const resendLive =
    typeof window === "undefined" ? isResendKeyPresent() : false;
  const twilioLive =
    typeof window === "undefined" ? isTwilioConfigured() : false;
  return {
    mock: {
      configured: true,
      activeDefault: !resendLive,
    },
    resend: {
      configured:
        typeof window === "undefined"
          ? resendNotifyProvider.configured
          : false,
      activeDefault: resendLive,
    },
    twilio: {
      configured:
        typeof window === "undefined"
          ? twilioNotifyProvider.configured
          : false,
      activeDefault: twilioLive,
    },
  };
}

export {
  mockNotifyProvider,
  resendNotifyProvider,
  twilioNotifyProvider,
};
export type { NotifyProvider };
