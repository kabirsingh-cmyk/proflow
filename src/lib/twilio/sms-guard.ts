/**
 * Database-backed SMS send claim and per-org hourly cap.
 * The unique claim and the rate-limit insert run in Postgres so two
 * Vercel instances cannot both win.
 * Daily claims apply only to visit reminders, invoice-due scans, and en route.
 * Manual office sends still take a slot in the hourly cap.
 */

export const SMS_RATE_LIMIT = 60;

export const SMS_DAILY_CLAIM_KINDS = [
  "visit_reminder",
  "invoice_due",
  "en_route",
] as const;

export type SmsDailyClaimKind = (typeof SMS_DAILY_CLAIM_KINDS)[number];

const DAILY_CLAIM_KIND_SET = new Set<string>(SMS_DAILY_CLAIM_KINDS);

export function smsKindUsesDailyClaim(kind: string): boolean {
  return DAILY_CLAIM_KIND_SET.has(kind);
}

type RpcError = { message: string } | null;

export type SmsGuardClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: RpcError }>;
};

export type SmsSendHold = {
  claimId: string | null;
  rateEventId: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export async function claimSmsSend(
  sb: SmsGuardClient,
  input: { orgId: string; kind: string; entityId: string; variant?: string },
): Promise<{ claimId: string } | { duplicate: true } | { error: string }> {
  const { data, error } = await sb.rpc("claim_sms_send", {
    p_org: input.orgId,
    p_kind: input.kind,
    p_entity_id: input.entityId,
    p_variant: input.variant ?? "",
  });
  if (error) return { error: error.message };
  if (typeof data !== "string" || !data) return { duplicate: true };
  return { claimId: data };
}

export async function releaseSmsSendClaim(
  sb: SmsGuardClient,
  claimId: string,
): Promise<void> {
  await sb.rpc("release_sms_send_claim", { p_claim_id: claimId });
}

export async function consumeOrgSmsRateLimit(
  sb: SmsGuardClient,
  orgId: string,
): Promise<
  | { ok: true; eventId: string }
  | { ok: false; retryAfterSec: number }
  | { error: string }
> {
  const { data, error } = await sb.rpc("consume_org_sms_rate_limit", {
    p_org: orgId,
  });
  if (error) return { error: error.message };
  const row = asRecord(data);
  if (!row) return { error: "Rate limit check failed" };
  if (row.allowed === true && typeof row.event_id === "string") {
    return { ok: true, eventId: row.event_id };
  }
  const retry =
    typeof row.retry_after_sec === "number" && Number.isFinite(row.retry_after_sec)
      ? Math.max(1, Math.round(row.retry_after_sec))
      : 60;
  return { ok: false, retryAfterSec: retry };
}

export async function releaseOrgSmsRateEvent(
  sb: SmsGuardClient,
  eventId: string,
): Promise<void> {
  await sb.rpc("release_org_sms_rate_event", { p_event_id: eventId });
}

/**
 * Reserve one slot in the hourly cap.
 * Automatic scans and en route also claim one send per org, kind, entity,
 * variant, and America/Los_Angeles day.
 */
export async function holdSmsSend(
  sb: SmsGuardClient,
  input: { orgId: string; kind: string; entityId: string; variant?: string },
): Promise<
  | { ok: true; hold: SmsSendHold }
  | { ok: false; reason: "already_sent" | "rate_limited" | "guard_error"; error: string; retryAfterSec?: number }
> {
  let claimId: string | null = null;
  if (smsKindUsesDailyClaim(input.kind)) {
    const claimed = await claimSmsSend(sb, input);
    if ("error" in claimed) {
      return { ok: false, reason: "guard_error", error: claimed.error };
    }
    if ("duplicate" in claimed) {
      return {
        ok: false,
        reason: "already_sent",
        error: "This text was already sent today",
      };
    }
    claimId = claimed.claimId;
  }

  const limited = await consumeOrgSmsRateLimit(sb, input.orgId);
  if ("error" in limited) {
    if (claimId) await releaseSmsSendClaim(sb, claimId);
    return { ok: false, reason: "guard_error", error: limited.error };
  }
  if (!limited.ok) {
    if (claimId) await releaseSmsSendClaim(sb, claimId);
    return {
      ok: false,
      reason: "rate_limited",
      error: "This shop has reached the text limit of 60 per hour",
      retryAfterSec: limited.retryAfterSec,
    };
  }

  return {
    ok: true,
    hold: { claimId, rateEventId: limited.eventId },
  };
}

/** Drop the claim and the rate slot after a failed provider send. */
export async function releaseSmsSendHold(
  sb: SmsGuardClient,
  hold: SmsSendHold,
): Promise<void> {
  if (hold.claimId) await releaseSmsSendClaim(sb, hold.claimId);
  await releaseOrgSmsRateEvent(sb, hold.rateEventId);
}
