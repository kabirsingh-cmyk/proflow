/**
 * Outbound SMS delivery rows. StatusCallback updates delivered or failed.
 * Never store or log the message body.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { isSmsNotifyKind } from "@/lib/notify/sms-request";
import {
  twilioCallbackOrigin,
  twilioStatusCallbackUrl,
} from "@/lib/twilio/callback-url";
import {
  smsFailureLabel,
  smsKindsForEntity,
} from "@/lib/twilio/delivery-display";
import {
  mapTwilioDeliveryStatus,
  shouldApplyDeliveryStatus,
  type SmsDeliveryStatus,
} from "@/lib/twilio/delivery-status";
import { sendTwilioSms, type TwilioSendResult } from "@/lib/twilio/send";

export { smsFailureLabel, smsKindsForEntity };
export { twilioCallbackOrigin, twilioStatusCallbackUrl };
export {
  mapTwilioDeliveryStatus,
  shouldApplyDeliveryStatus,
  type SmsDeliveryStatus,
};

export async function createPendingSmsDelivery(input: {
  organizationId: string;
  kind: string;
  entityId: string;
}): Promise<{ id: string } | { error: string }> {
  if (!isSmsNotifyKind(input.kind)) {
    return { error: "Unknown SMS kind" };
  }
  const entityId = input.entityId.trim();
  if (!entityId) return { error: "Missing entity id" };

  const admin = createAdminClient();
  if (!admin) return { error: "SMS delivery tracking is not configured" };

  const { data, error } = await admin
    .from("sms_deliveries")
    .insert({
      organization_id: input.organizationId,
      kind: input.kind,
      entity_id: entityId,
      status: "queued",
    })
    .select("id")
    .maybeSingle();

  if (error || !data?.id) {
    return { error: error?.message || "Could not record SMS delivery" };
  }
  return { id: String(data.id) };
}

export async function attachSmsDeliverySid(
  deliveryId: string,
  twilioSid: string,
): Promise<void> {
  const admin = createAdminClient();
  if (!admin || !deliveryId || !twilioSid) return;
  await admin
    .from("sms_deliveries")
    .update({
      twilio_sid: twilioSid,
      updated_at: new Date().toISOString(),
    })
    .eq("id", deliveryId);
}

export async function dropSmsDelivery(deliveryId: string): Promise<void> {
  const admin = createAdminClient();
  if (!admin || !deliveryId) return;
  await admin.from("sms_deliveries").delete().eq("id", deliveryId);
}

export async function applySmsStatusCallback(input: {
  deliveryId?: string;
  messageSid: string;
  messageStatus: string;
  errorCode?: string | null;
}): Promise<"updated" | "ignored" | "missing" | "unavailable"> {
  const mapped = mapTwilioDeliveryStatus(input.messageStatus);
  if (!mapped) return "ignored";

  const admin = createAdminClient();
  if (!admin) return "unavailable";

  const sid = input.messageSid.trim();
  const deliveryId = input.deliveryId?.trim() || "";

  let row: {
    id: string;
    status: string;
    twilio_sid: string | null;
  } | null = null;

  if (deliveryId) {
    const { data } = await admin
      .from("sms_deliveries")
      .select("id, status, twilio_sid")
      .eq("id", deliveryId)
      .maybeSingle();
    row = data;
  }
  if (!row && sid) {
    const { data } = await admin
      .from("sms_deliveries")
      .select("id, status, twilio_sid")
      .eq("twilio_sid", sid)
      .maybeSingle();
    row = data;
  }
  if (!row) return "missing";

  if (row.twilio_sid && sid && row.twilio_sid !== sid) {
    return "ignored";
  }

  const current = (
    ["queued", "sent", "delivered", "failed"] as const
  ).includes(row.status as SmsDeliveryStatus)
    ? (row.status as SmsDeliveryStatus)
    : "queued";

  if (!shouldApplyDeliveryStatus(current, mapped)) return "ignored";

  const errorCode =
    mapped === "failed" ? input.errorCode?.trim() || null : null;

  const { error } = await admin
    .from("sms_deliveries")
    .update({
      status: mapped,
      twilio_status: input.messageStatus.trim().toLowerCase(),
      error_code: errorCode,
      twilio_sid: row.twilio_sid || sid || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);

  if (error) return "unavailable";
  return "updated";
}

export type TrackedTwilioSendInput = {
  to: string;
  body: string;
  organizationId: string;
  kind: string;
  entityId: string;
  callbackOrigin?: string;
};

/**
 * Record the send, attach a StatusCallback, then hand the text to Twilio.
 * Immediate provider failures drop the pending row so they are not shown
 * as carrier rejections.
 */
export async function sendTrackedTwilioSms(
  input: TrackedTwilioSendInput,
): Promise<TwilioSendResult> {
  const pending = await createPendingSmsDelivery({
    organizationId: input.organizationId,
    kind: input.kind,
    entityId: input.entityId,
  });
  if ("error" in pending) {
    return {
      ok: false,
      reason: "delivery_untracked",
      error: pending.error,
    };
  }

  const result = await sendTwilioSms({
    to: input.to,
    body: input.body,
    statusCallback: twilioStatusCallbackUrl(
      twilioCallbackOrigin(input.callbackOrigin),
      pending.id,
    ),
  });

  if (!result.ok) {
    await dropSmsDelivery(pending.id);
    return result;
  }
  if (result.id) await attachSmsDeliverySid(pending.id, result.id);
  return result;
}
