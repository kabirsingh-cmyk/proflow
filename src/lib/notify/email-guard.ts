/**
 * Database-backed email send claim and per-org hourly cap.
 * The unique claim and the rate-limit insert run in Postgres so two
 * Vercel instances cannot both win. This cap is separate from SMS.
 */

export const EMAIL_NOTIFY_RATE_LIMIT = 60;

/** Calendar day used by claim_email_send: America/Los_Angeles. */
export function emailSendDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

type RpcError = { message: string } | null;

export type EmailGuardClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: RpcError }>;
};

export type EmailSendHold = {
  claimId: string | null;
  rateEventId: string;
};

const DAILY_CLAIM_KINDS = new Set(["visit_reminder", "invoice_due", "en_route"]);

/** Automatic customer mail uses the day claim. Manual office sends do not. */
export function emailKindUsesDailyClaim(kind: string): boolean {
  return DAILY_CLAIM_KINDS.has(kind);
}

export function emailClaimVariant(
  kind: string,
  variant?: string | null,
): string {
  if (kind !== "en_route") return "";
  return variant === "late_update" ? "late_update" : "standard";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export async function claimEmailSend(
  sb: EmailGuardClient,
  input: { orgId: string; kind: string; entityId: string; variant?: string },
): Promise<{ claimId: string } | { duplicate: true } | { error: string }> {
  const { data, error } = await sb.rpc("claim_email_send", {
    p_org: input.orgId,
    p_kind: input.kind,
    p_entity_id: input.entityId,
    p_variant: emailClaimVariant(input.kind, input.variant),
  });
  if (error) return { error: error.message };
  if (typeof data !== "string" || !data) return { duplicate: true };
  return { claimId: data };
}

export async function releaseEmailSendClaim(
  sb: EmailGuardClient,
  claimId: string,
): Promise<void> {
  await sb.rpc("release_email_send_claim", { p_claim_id: claimId });
}

export async function consumeOrgEmailRateLimit(
  sb: EmailGuardClient,
  orgId: string,
): Promise<
  | { ok: true; eventId: string }
  | { ok: false; retryAfterSec: number }
  | { error: string }
> {
  const { data, error } = await sb.rpc("consume_org_email_rate_limit", {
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

export async function releaseOrgEmailRateEvent(
  sb: EmailGuardClient,
  eventId: string,
): Promise<void> {
  await sb.rpc("release_org_email_rate_event", { p_event_id: eventId });
}

/**
 * Reserve one slot in the hourly cap. Visit reminder, invoice due, and
 * en route also claim the America/Los_Angeles day first.
 */
export async function holdEmailSend(
  sb: EmailGuardClient,
  input: { orgId: string; kind: string; entityId: string; variant?: string },
): Promise<
  | { ok: true; hold: EmailSendHold }
  | {
      ok: false;
      reason: "already_sent" | "rate_limited" | "guard_error";
      error: string;
      retryAfterSec?: number;
    }
> {
  let claimId: string | null = null;
  if (emailKindUsesDailyClaim(input.kind)) {
    const claimed = await claimEmailSend(sb, input);
    if ("error" in claimed) {
      return { ok: false, reason: "guard_error", error: claimed.error };
    }
    if ("duplicate" in claimed) {
      return {
        ok: false,
        reason: "already_sent",
        error: "This email was already sent today",
      };
    }
    claimId = claimed.claimId;
  }

  const limited = await consumeOrgEmailRateLimit(sb, input.orgId);
  if ("error" in limited) {
    if (claimId) await releaseEmailSendClaim(sb, claimId);
    return { ok: false, reason: "guard_error", error: limited.error };
  }
  if (!limited.ok) {
    if (claimId) await releaseEmailSendClaim(sb, claimId);
    return {
      ok: false,
      reason: "rate_limited",
      error: "Email limit reached for this shop — try again later",
      retryAfterSec: limited.retryAfterSec,
    };
  }

  return {
    ok: true,
    hold: { claimId, rateEventId: limited.eventId },
  };
}

/** Drop the claim and the rate slot after a failed provider send. */
export async function releaseEmailSendHold(
  sb: EmailGuardClient,
  hold: EmailSendHold,
): Promise<void> {
  if (hold.claimId) await releaseEmailSendClaim(sb, hold.claimId);
  await releaseOrgEmailRateEvent(sb, hold.rateEventId);
}
