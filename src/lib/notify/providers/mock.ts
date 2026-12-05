import type { NotifyMessage, NotifySendResult } from "@/lib/notify/types";
import type { NotifyProvider } from "@/lib/notify/providers/types";

/**
 * Default provider — logs structured JSON to the console.
 * No network, no keys. Swap to Resend/Twilio when credentials land.
 */
export const mockNotifyProvider: NotifyProvider = {
  id: "mock",
  configured: true,

  async send(message: NotifyMessage): Promise<NotifySendResult> {
    const externalId = `mock_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const line = {
      ts: new Date().toISOString(),
      service: "proflow-notify",
      provider: "mock",
      event: "notify_send",
      kind: message.kind,
      channel: message.channel,
      to: message.to,
      subject: message.subject,
      body: message.body,
      entityId: message.entityId,
      customerId: message.customerId,
      dedupeKey: message.dedupeKey,
      externalId,
      meta: message.meta ?? null,
    };
    console.info(JSON.stringify(line));
    return { ok: true, provider: "mock", externalId };
  },
};
