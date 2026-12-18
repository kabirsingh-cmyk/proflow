/**
 * Per-org outbound SMS cap. 60 texts per rolling hour.
 * In-process: each server instance keeps its own window.
 */

export const SMS_RATE_LIMIT = 60;
export const SMS_RATE_WINDOW_MS = 60 * 60 * 1000;

const sendsByOrg = new Map<string, number[]>();

export function resetSmsRateLimitForTests(): void {
  sendsByOrg.clear();
}

export function consumeSmsRateLimit(
  orgId: string,
  now = Date.now(),
): { ok: true } | { ok: false; retryAfterSec: number } {
  const key = orgId.trim();
  if (!key) return { ok: false, retryAfterSec: 60 };

  const windowStart = now - SMS_RATE_WINDOW_MS;
  const recent = (sendsByOrg.get(key) ?? []).filter((at) => at > windowStart);
  if (recent.length >= SMS_RATE_LIMIT) {
    sendsByOrg.set(key, recent);
    const retryAfterSec = Math.max(
      1,
      Math.ceil((recent[0]! + SMS_RATE_WINDOW_MS - now) / 1000),
    );
    return { ok: false, retryAfterSec };
  }
  recent.push(now);
  sendsByOrg.set(key, recent);
  return { ok: true };
}
