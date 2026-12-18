/**
 * Per-org cap for /api/notify/email. In-process window: 60 sends per hour.
 * A restart clears the count; the limit still stops a burst on one instance.
 */

export const EMAIL_NOTIFY_RATE_LIMIT = 60;
export const EMAIL_NOTIFY_RATE_WINDOW_MS = 60 * 60 * 1000;

const hits = new Map<string, number[]>();

export function consumeEmailNotifyRateLimit(
  organizationId: string,
  now = Date.now(),
): { ok: true } | { ok: false; retryAfterSec: number } {
  const key = organizationId.trim() || "unknown";
  const windowStart = now - EMAIL_NOTIFY_RATE_WINDOW_MS;
  const recent = (hits.get(key) ?? []).filter((at) => at > windowStart);
  if (recent.length >= EMAIL_NOTIFY_RATE_LIMIT) {
    hits.set(key, recent);
    const retryAfterSec = Math.max(
      1,
      Math.ceil((recent[0]! + EMAIL_NOTIFY_RATE_WINDOW_MS - now) / 1000),
    );
    return { ok: false, retryAfterSec };
  }
  recent.push(now);
  hits.set(key, recent);
  return { ok: true };
}

/** Test helper — clears the in-process window. */
export function resetEmailNotifyRateLimit(): void {
  hits.clear();
}
