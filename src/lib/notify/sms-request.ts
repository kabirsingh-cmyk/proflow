/**
 * POST /api/notify/sms request rules.
 * The browser may name the kind and the job, invoice, or quote.
 * Recipient and template fields are built on the server.
 */

export const SMS_NOTIFY_KINDS = [
  "visit_reminder",
  "en_route",
  "invoice_due",
  "invoice_sent",
  "quote_sent",
  "service_report",
] as const;

export type SmsNotifyKind = (typeof SMS_NOTIFY_KINDS)[number];

const KIND_SET = new Set<string>(SMS_NOTIFY_KINDS);

export type SmsNotifyRequest = {
  kind: SmsNotifyKind;
  entityId: string;
  /** en_route only. Distinguishes the first on-my-way text from a later late update. */
  variant?: "standard" | "late_update";
};

export function isSmsNotifyKind(kind: string): kind is SmsNotifyKind {
  return KIND_SET.has(kind);
}

/** Job kinds vs invoice kinds vs quote kinds. */
export function smsEntityTable(
  kind: SmsNotifyKind,
): "jobs" | "invoices" | "quotes" {
  if (
    kind === "visit_reminder" ||
    kind === "en_route" ||
    kind === "service_report"
  ) {
    return "jobs";
  }
  if (kind === "quote_sent") return "quotes";
  return "invoices";
}

/**
 * Send a text only when the customer prefers text.
 * "calls", "none", and an unset preference all block SMS.
 */
export function contactPreferenceAllowsText(
  preference: string | null | undefined,
): boolean {
  return preference === "text";
}

/**
 * Accept only kind + entityId. Reject client-supplied recipient, template
 * fields, and free-form subject/body.
 */
export function parseSmsNotifyRequest(
  body: Record<string, unknown>,
): SmsNotifyRequest | { error: string } {
  if (body.to !== undefined) {
    return { error: "Client-supplied recipient is not accepted" };
  }
  if (body.fields !== undefined) {
    return { error: "Client-supplied template fields are not accepted" };
  }
  if (body.subject !== undefined || body.body !== undefined) {
    return { error: "Free-form subject/body are not accepted" };
  }
  if (body.customerId !== undefined) {
    return { error: "Client-supplied customer id is not accepted" };
  }

  const kind = typeof body.kind === "string" ? body.kind.trim() : "";
  if (!isSmsNotifyKind(kind)) {
    return { error: "Invalid notify kind" };
  }
  if (body.channel !== undefined && body.channel !== "sms") {
    return { error: "This endpoint only sends SMS" };
  }

  const entityId =
    typeof body.entityId === "string" ? body.entityId.trim() : "";
  if (!entityId) {
    return { error: "Missing entity id" };
  }

  if (body.variant !== undefined && body.variant !== null && body.variant !== "") {
    if (kind !== "en_route") {
      return { error: "Variant is only accepted for en route texts" };
    }
    if (body.variant !== "standard" && body.variant !== "late_update") {
      return { error: "Invalid en_route variant" };
    }
    return { kind, entityId, variant: body.variant };
  }

  return kind === "en_route"
    ? { kind, entityId, variant: "standard" }
    : { kind, entityId };
}
