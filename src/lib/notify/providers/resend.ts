import type { NotifyMessage, NotifySendResult } from "@/lib/notify/types";
import type { NotifyProvider } from "@/lib/notify/providers/types";
import { replyToForNotify } from "@/lib/inbound/reply-to-for-notify";
import {
  getResendConfigStatus,
  isResendConfigured,
  isResendKeyPresent,
} from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";
import { resolveShopDisplayName } from "@/lib/resend/shop-name";

export { isResendConfigured, isResendKeyPresent, getResendConfigStatus };

/**
 * Live Resend email provider.
 * Browser calls go through `/api/notify/email` so the API key stays server-side.
 * When the key is present but from-address is missing, returns a clear failure
 * (never silent mock success).
 * From display name is the shop/company name (per-tenant branding).
 */
export const resendNotifyProvider: NotifyProvider = {
  id: "resend",
  get configured() {
    return isResendConfigured();
  },

  async send(message: NotifyMessage): Promise<NotifySendResult> {
    const fromDisplayName = resolveShopDisplayName(message);

    if (typeof window !== "undefined") {
      if (!message.fields || typeof message.fields !== "object") {
        return {
          ok: false,
          provider: "resend",
          reason: "missing_template_fields",
        };
      }
      try {
        const response = await fetch("/api/notify/email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: message.kind,
            channel: message.channel,
            to: message.to,
            // subject/body intentionally omitted — server renders from fields
            fields: message.fields,
            entityId: message.entityId,
            customerId: message.customerId,
            dedupeKey: message.dedupeKey,
            meta: message.meta,
            fromDisplayName,
          }),
        });
        const data = (await response.json()) as NotifySendResult & {
          error?: string;
        };
        if (!response.ok && !data.reason) {
          return {
            ok: false,
            provider: "resend",
            reason: data.error || `HTTP ${response.status}`,
          };
        }
        return {
          ok: Boolean(data.ok),
          provider: data.provider ?? "resend",
          skipped: data.skipped,
          reason: data.reason ?? data.error,
          externalId: data.externalId,
        };
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "Resend request failed";
        return { ok: false, provider: "resend", reason };
      }
    }

    if (!isResendKeyPresent()) {
      return {
        ok: false,
        provider: "resend",
        skipped: true,
        reason: "provider_not_configured",
      };
    }

    const replyTo = await replyToForNotify({
      kind: message.kind,
      entityId: message.entityId,
      customerId: message.customerId,
    });

    const result = await sendResendEmail({
      to: message.to,
      subject: message.subject,
      text: message.body,
      fromDisplayName,
      replyTo: replyTo ?? undefined,
      tags: [
        { name: "kind", value: message.kind },
        { name: "channel", value: message.channel },
      ],
    });

    if (!result.ok) {
      return {
        ok: false,
        provider: "resend",
        skipped: result.reason === "provider_not_configured",
        reason: result.reason || result.error || "provider_error",
      };
    }

    return {
      ok: true,
      provider: "resend",
      externalId: result.id,
    };
  },
};
