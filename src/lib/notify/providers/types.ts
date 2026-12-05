import type {
  NotifyMessage,
  NotifyProviderId,
  NotifySendResult,
} from "@/lib/notify/types";

export type NotifyProvider = {
  id: NotifyProviderId;
  /** True when live credentials are present (stubs stay false). */
  configured: boolean;
  send(message: NotifyMessage): Promise<NotifySendResult>;
};
