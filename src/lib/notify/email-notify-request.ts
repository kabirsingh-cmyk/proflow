/**
 * Request gate for POST /api/notify/email.
 * The caller names the kind and the row to load. Recipient and template
 * copy come from that row, not from the JSON body.
 */

import type { NotifyEventKind } from "@/lib/notify/types";

export const EMAIL_NOTIFY_KINDS = new Set<NotifyEventKind>([
  "visit_reminder",
  "en_route",
  "invoice_due",
  "invoice_sent",
  "portal_invite",
  "team_invite",
  "invoice_followup",
  "quote_followup",
  "quote_sent",
  "timesheet_nudge",
  "service_report",
]);

const FOLLOWUP_KINDS = new Set<NotifyEventKind>([
  "invoice_followup",
  "quote_followup",
]);

const FOLLOWUP_FIELD_KEYS = new Set(["customSubject", "customBody"]);

const MAX_CHASE_SUBJECT = 180;
const MAX_CHASE_BODY = 4000;

export type TrustedEmailRequest = {
  kind: NotifyEventKind;
  entityId: string;
  dedupeKey?: string;
  /** en_route only. Late ETA copy is computed from the job row. */
  variant?: "standard" | "late_update";
  /** timesheet_nudge only. Hours are recounted from draft entries. */
  periodStart?: string;
  periodEnd?: string;
  /** Follow-up kinds only. Office-edited chase copy. */
  customSubject?: string;
  customBody?: string;
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function chaseText(
  value: unknown,
  max: number,
  label: string,
): string | { error: string } | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return { error: `Invalid ${label}` };
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > max) return { error: `Invalid ${label}` };
  return trimmed;
}

function readFollowupCopy(
  body: Record<string, unknown>,
): { customSubject?: string; customBody?: string } | { error: string } {
  let customSubject = chaseText(
    body.customSubject,
    MAX_CHASE_SUBJECT,
    "customSubject",
  );
  let customBody = chaseText(body.customBody, MAX_CHASE_BODY, "customBody");
  if (customSubject && typeof customSubject === "object") return customSubject;
  if (customBody && typeof customBody === "object") return customBody;

  if (body.fields !== undefined) {
    if (!isPlainObject(body.fields)) {
      return { error: "Client-supplied template fields are not accepted" };
    }
    const keys = Object.keys(body.fields);
    if (keys.some((key) => !FOLLOWUP_FIELD_KEYS.has(key))) {
      return {
        error:
          "Client-supplied template fields are not accepted; the server builds them from the loaded record",
      };
    }
    if (customSubject === undefined) {
      customSubject = chaseText(
        body.fields.customSubject,
        MAX_CHASE_SUBJECT,
        "customSubject",
      );
      if (customSubject && typeof customSubject === "object") return customSubject;
    }
    if (customBody === undefined) {
      customBody = chaseText(
        body.fields.customBody,
        MAX_CHASE_BODY,
        "customBody",
      );
      if (customBody && typeof customBody === "object") return customBody;
    }
  }

  const subject = typeof customSubject === "string" ? customSubject : undefined;
  const text = typeof customBody === "string" ? customBody : undefined;
  if ((subject && !text) || (!subject && text)) {
    return { error: "customSubject and customBody must both be set" };
  }
  if (text && /<\/?[a-z][\s\S]*>/i.test(text)) {
    return { error: "customBody must be plain text" };
  }
  return {
    ...(subject && text ? { customSubject: subject, customBody: text } : {}),
  };
}

/**
 * Parse a live email notify body. Rejects client `to`, template `fields`
 * (except follow-up chase copy), and free-form subject/body.
 */
export function parseTrustedEmailRequest(
  raw: unknown,
): TrustedEmailRequest | { error: string } {
  if (!isPlainObject(raw)) return { error: "Invalid JSON" };
  const body = raw;

  if (body.subject !== undefined || body.body !== undefined) {
    return {
      error:
        "Free-form subject/body are not accepted; the server renders the template",
    };
  }
  if (body.to !== undefined) {
    return {
      error:
        "Client-supplied recipient is not accepted; the server uses the loaded record",
    };
  }

  const kind = asString(body.kind) as NotifyEventKind;
  if (!EMAIL_NOTIFY_KINDS.has(kind)) {
    return { error: "Invalid notify kind" };
  }
  const channel = asString(body.channel) || "email";
  if (channel !== "email") {
    return { error: "This endpoint only sends email" };
  }

  const entityId = asString(body.entityId).trim();
  if (!entityId) {
    return { error: "Missing entity id for this email" };
  }

  if (!FOLLOWUP_KINDS.has(kind)) {
    if (body.fields !== undefined) {
      return {
        error:
          "Client-supplied template fields are not accepted; the server builds them from the loaded record",
      };
    }
    if (body.customSubject !== undefined || body.customBody !== undefined) {
      return { error: "customSubject and customBody are only accepted on follow-up emails" };
    }
  }

  const request: TrustedEmailRequest = {
    kind,
    entityId,
    dedupeKey: asString(body.dedupeKey).trim() || undefined,
  };

  if (kind === "en_route" && body.variant !== undefined && body.variant !== null) {
    if (body.variant !== "standard" && body.variant !== "late_update") {
      return { error: "Invalid en_route variant" };
    }
    request.variant = body.variant;
  }

  if (kind === "timesheet_nudge") {
    const periodStart = asString(body.periodStart).trim();
    const periodEnd = asString(body.periodEnd).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) {
      return { error: "Timesheet nudge needs periodStart and periodEnd" };
    }
    if (periodEnd < periodStart) {
      return { error: "Timesheet period end is before the start" };
    }
    request.periodStart = periodStart;
    request.periodEnd = periodEnd;
  }

  if (FOLLOWUP_KINDS.has(kind)) {
    const copy = readFollowupCopy(body);
    if ("error" in copy) return copy;
    request.customSubject = copy.customSubject;
    request.customBody = copy.customBody;
  }

  return request;
}

/** `none` is an explicit do-not-contact. Other values still allow email. */
export function customerContactAllowsEmail(
  preference: string | null | undefined,
): boolean {
  return preference !== "none";
}
