import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import { resendNotifyProvider } from "@/lib/notify/providers/resend";
import { twilioNotifyProvider } from "@/lib/notify/providers/twilio";
import type { NotifyProvider } from "@/lib/notify/providers/types";
import type { NotifyChannel, NotifyProviderId } from "@/lib/notify/types";
import { isResendKeyPresent } from "@/lib/resend/env";

/**
 * Resolve the delivery provider for a channel.
 *
 * Email: live Resend whenever an API key is present (server). Browser always
 * routes email through the Resend provider → `/api/notify/email` (allowlisted
 * template `fields` only; free-form subject/body rejected), which uses
 * Resend when configured and mock only when the key is missing (local/demo).
 * Never silently mock-succeeds when a Resend key is present.
 *
 * SMS: Twilio stays stubbed until a later PR; mock unless NOTIFY_USE_LIVE=1
 * and Twilio env is complete.
 */
export function resolveNotifyProvider(channel: NotifyChannel): NotifyProvider {
  if (channel === "email") {
    // Browser: always use the Resend provider so sends hit the API route.
    if (typeof window !== "undefined") {
      return resendNotifyProvider;
    }
    if (isResendKeyPresent()) {
      return resendNotifyProvider;
    }
    return mockNotifyProvider;
  }

  const forceLive = process.env.NOTIFY_USE_LIVE?.trim() === "1";
  if (forceLive && twilioNotifyProvider.configured) {
    return twilioNotifyProvider;
  }
  return mockNotifyProvider;
}

export function notifyProviderStatus(): Record<
  NotifyProviderId,
  { configured: boolean; activeDefault: boolean }
> {
  const resendLive =
    typeof window === "undefined" ? isResendKeyPresent() : false;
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
      configured: twilioNotifyProvider.configured,
      activeDefault: false,
    },
  };
}

export {
  mockNotifyProvider,
  resendNotifyProvider,
  twilioNotifyProvider,
};
export type { NotifyProvider };
