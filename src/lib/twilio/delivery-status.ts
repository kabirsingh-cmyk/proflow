/** Twilio MessageStatus mapping. No path aliases so unit tests can import it. */

export type SmsDeliveryStatus = "queued" | "sent" | "delivered" | "failed";

/** Map a Twilio MessageStatus onto the office-facing delivery status. */
export function mapTwilioDeliveryStatus(
  messageStatus: string,
): SmsDeliveryStatus | null {
  const status = messageStatus.trim().toLowerCase();
  if (status === "delivered") return "delivered";
  if (status === "failed" || status === "undelivered") return "failed";
  if (status === "sent" || status === "sending") return "sent";
  if (status === "queued" || status === "accepted") return "queued";
  return null;
}

function statusRank(status: SmsDeliveryStatus): number {
  if (status === "queued") return 0;
  if (status === "sent") return 1;
  return 2;
}

export function shouldApplyDeliveryStatus(
  current: SmsDeliveryStatus,
  next: SmsDeliveryStatus,
): boolean {
  if (current === "delivered" && next !== "delivered") return false;
  if (current === "failed" && next === "delivered") return true;
  return statusRank(next) >= statusRank(current);
}
