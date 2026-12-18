import type {
  NotifyMessage,
  NotifyProviderId,
  NotifySendResult,
} from "@/lib/notify/types";

export type NotifyProvider = {
  id: NotifyProviderId;
  /** True when live credentials are present. */
  configured: boolean;
  send(message: NotifyMessage): Promise<NotifySendResult>;
};
