/**
 * Simple per-user sliding window. Enough to stop an unbounded Google or
 * OpenAI loop from one signed-in account. Process memory only.
 */

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();

export const GOOGLE_RATE_LIMIT = { limit: 180, windowMs: 10 * 60 * 1000 };
export const GOOGLE_DAILY_RATE_LIMIT = {
  limit: 1000,
  windowMs: 24 * 60 * 60 * 1000,
};
export const OPENAI_RATE_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };
export const STRIPE_RATE_LIMIT = { limit: 60, windowMs: 10 * 60 * 1000 };
export const CONTACT_FORM_RATE_LIMIT = { limit: 8, windowMs: 10 * 60 * 1000 };
export const PHOTO_LINK_RATE_LIMIT = { limit: 8, windowMs: 10 * 60 * 1000 };
export const CUSTOMER_LINK_RATE_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };
export const CUSTOMER_LINK_OPEN_RATE_LIMIT = { limit: 120, windowMs: 10 * 60 * 1000 };

export function consumeRateLimit(input: {
  key: string;
  limit: number;
  windowMs: number;
  now?: number;
}): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = input.now ?? Date.now();
  const bucket = buckets.get(input.key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((at) => now - at < input.windowMs);
  if (bucket.hits.length >= input.limit) {
    buckets.set(input.key, bucket);
    const oldest = bucket.hits[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((input.windowMs - (now - oldest)) / 1000),
    );
    return { ok: false, retryAfterSec };
  }
  bucket.hits.push(now);
  buckets.set(input.key, bucket);
  return { ok: true };
}

export function resetRateLimitForTests() {
  buckets.clear();
}
