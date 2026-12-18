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
import { isSupabaseConfigured } from "@/lib/supabase/env";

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
    if (typeof window !== "undefined") {
      if (!message.entityId?.trim()) {
        return {
          ok: false,
          provider: "resend",
          reason: "missing_entity",
        };
      }
      try {
        const fields =
          message.fields && typeof message.fields === "object"
            ? message.fields
            : {};
        const followup =
          message.kind === "invoice_followup" || message.kind === "quote_followup";
        const trustedBody = {
          kind: message.kind,
          channel: message.channel,
          entityId: message.entityId,
          dedupeKey: message.dedupeKey,
          // Recipient and template copy are loaded on the server.
          // Follow-up chase copy is the only client text the route accepts.
          ...(followup &&
          typeof fields.customSubject === "string" &&
          typeof fields.customBody === "string"
            ? {
                customSubject: fields.customSubject,
                customBody: fields.customBody,
              }
            : {}),
          ...(message.kind === "en_route" && fields.variant === "late_update"
            ? { variant: "late_update" }
            : {}),
          ...(message.kind === "timesheet_nudge"
            ? {
                periodStart: fields.periodStart,
                periodEnd: fields.periodEnd,
              }
            : {}),
        };
        const response = await fetch("/api/notify/email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isSupabaseConfigured()
              ? trustedBody
              : {
                  ...trustedBody,
                  to: message.to,
                  fields: message.fields,
                  customerId: message.customerId,
                  meta: message.meta,
                  fromDisplayName: resolveShopDisplayName(message),
                },
          ),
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
          reason:
            data.reason === "messaging_not_approved"
              ? data.error ||
                "Customer messages are turned off until your account is approved — contact support."
              : (data.reason ?? data.error),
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

    const fromDisplayName = resolveShopDisplayName(message);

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
