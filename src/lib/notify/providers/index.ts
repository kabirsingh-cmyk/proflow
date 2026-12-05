import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import { resendNotifyProvider } from "@/lib/notify/providers/resend";
import { twilioNotifyProvider } from "@/lib/notify/providers/twilio";
import type { NotifyProvider } from "@/lib/notify/providers/types";
import type { NotifyChannel, NotifyProviderId } from "@/lib/notify/types";

/**
 * Resolve the delivery provider for a channel.
 * v1 always uses mock unless NOTIFY_USE_LIVE=1 *and* the live provider is
 * configured — which still stubs out until Resend/Twilio PRs land.
 */
export function resolveNotifyProvider(channel: NotifyChannel): NotifyProvider {
  const forceLive = process.env.NOTIFY_USE_LIVE?.trim() === "1";
  if (!forceLive) return mockNotifyProvider;

  if (channel === "email" && resendNotifyProvider.configured) {
    return resendNotifyProvider;
  }
  if (channel === "sms" && twilioNotifyProvider.configured) {
    return twilioNotifyProvider;
  }
  return mockNotifyProvider;
}

export function notifyProviderStatus(): Record<
  NotifyProviderId,
  { configured: boolean; activeDefault: boolean }
> {
  return {
    mock: { configured: true, activeDefault: true },
    resend: {
      configured: resendNotifyProvider.configured,
      activeDefault: false,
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
