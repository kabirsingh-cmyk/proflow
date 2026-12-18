import type { NotifyMessage, NotifySendResult } from "@/lib/notify/types";
import type { NotifyProvider } from "@/lib/notify/providers/types";
import { isTwilioConfigured } from "@/lib/twilio/env";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { getWorkspaceState } from "@/lib/workspace/store";

export { isTwilioConfigured };

/**
 * Live Twilio SMS provider.
 * Browser calls go through `/api/notify/sms` so credentials stay server-side.
 * When Twilio is not configured, returns a failure — never a silent mock success.
 */
export const twilioNotifyProvider: NotifyProvider = {
  id: "twilio",
  get configured() {
    return isTwilioConfigured();
  },

  async send(message: NotifyMessage): Promise<NotifySendResult> {
    if (typeof window !== "undefined") {
      if (!message.entityId?.trim()) {
        return {
          ok: false,
          provider: "twilio",
          reason: "missing_entity",
        };
      }
      try {
        const response = await fetch("/api/notify/sms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: message.kind,
            channel: "sms",
            entityId: message.entityId,
            ...(message.kind === "en_route" &&
            (message.fields?.variant === "standard" ||
              message.fields?.variant === "late_update")
              ? { variant: message.fields.variant }
              : {}),
          }),
        });
        const data = (await response.json()) as NotifySendResult & {
          error?: string;
        };
        if (!response.ok && !data.reason) {
          return {
            ok: false,
            provider: "twilio",
            reason: data.error || `HTTP ${response.status}`,
          };
        }
        return {
          ok: Boolean(data.ok),
          provider: data.provider ?? "twilio",
          skipped: data.skipped,
          reason: data.error ?? data.reason,
          externalId: data.externalId,
        };
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "Twilio request failed";
        return { ok: false, provider: "twilio", reason };
      }
    }

    if (!isTwilioConfigured()) {
      return {
        ok: false,
        provider: "twilio",
        skipped: true,
        reason: "provider_not_configured",
      };
    }

    const organizationId = getWorkspaceState().orgId;
    if (!organizationId) {
      return {
        ok: false,
        provider: "twilio",
        reason: "missing_organization",
      };
    }

    const { sendTrackedTwilioSms, twilioCallbackOrigin } = await import(
      "@/lib/twilio/delivery"
    );
    const result = await sendTrackedTwilioSms({
      to: message.to,
      body: message.body,
      organizationId,
      kind: message.kind,
      entityId: message.entityId,
      callbackOrigin: twilioCallbackOrigin(),
    });

    if (!result.ok) {
      return {
        ok: false,
        provider: "twilio",
        skipped: result.reason === "provider_not_configured",
        reason:
          result.reason === "provider_not_configured" ||
          result.reason === "missing_from_number"
            ? result.reason
            : twilioFailureMessage(result.reason, result.error),
      };
    }

    return {
      ok: true,
      provider: "twilio",
      externalId: result.id,
    };
  },
};
