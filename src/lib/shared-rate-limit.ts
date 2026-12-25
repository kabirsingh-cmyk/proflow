/**
 * Shared rate limit. Prefer the database counter so two server instances
 * share one count. If that call fails, fall back to the in-memory limiter.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export type SharedRateLimitResult =
  | { ok: true }
  | { ok: false; retryAfterSec: number };

export type SharedRateLimitStore = {
  consume(input: {
    key: string;
    limit: number;
    windowSeconds: number;
  }): Promise<SharedRateLimitResult>;
};

let storeOverride: SharedRateLimitStore | null = null;

export function setSharedRateLimitStoreForTests(
  store: SharedRateLimitStore | null,
) {
  storeOverride = store;
}

export function resetSharedRateLimitForTests() {
  storeOverride = null;
}

export function createMemorySharedRateLimitStore(): SharedRateLimitStore {
  const hits = new Map<string, number[]>();
  return {
    async consume(input) {
      const now = Date.now();
      const windowMs = input.windowSeconds * 1000;
      const current = (hits.get(input.key) ?? []).filter(
        (at) => now - at < windowMs,
      );
      if (current.length >= input.limit) {
        hits.set(input.key, current);
        const oldest = current[0] ?? now;
        return {
          ok: false,
          retryAfterSec: Math.max(
            1,
            Math.ceil((windowMs - (now - oldest)) / 1000),
          ),
        };
      }
      current.push(now);
      hits.set(input.key, current);
      return { ok: true };
    },
  };
}

function parseRpcResult(data: unknown): SharedRateLimitResult | null {
  if (!data || typeof data !== "object") return null;
  const row = data as { allowed?: unknown; retry_after_seconds?: unknown };
  if (row.allowed === true) return { ok: true };
  if (row.allowed === false) {
    const raw = row.retry_after_seconds;
    const retryNumber =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && /^-?\d+(\.\d+)?$/.test(raw)
          ? Number(raw)
          : 1;
    const retry = Number.isFinite(retryNumber)
      ? Math.max(1, Math.ceil(retryNumber))
      : 1;
    return { ok: false, retryAfterSec: retry };
  }
  return null;
}

export async function consumeSharedRateLimit(input: {
  key: string;
  limit: number;
  windowMs: number;
  store?: SharedRateLimitStore;
  admin?: SupabaseClient | null;
}): Promise<SharedRateLimitResult> {
  const windowSeconds = Math.max(1, Math.ceil(input.windowMs / 1000));
  const store = input.store ?? storeOverride;
  if (store) {
    return store.consume({
      key: input.key,
      limit: input.limit,
      windowSeconds,
    });
  }

  const admin = input.admin === undefined ? createAdminClient() : input.admin;
  if (admin) {
    try {
      const { data, error } = await admin.rpc("consume_rate_limit", {
        p_key: input.key,
        p_limit: input.limit,
        p_window_seconds: windowSeconds,
      });
      const parsed = error ? null : parseRpcResult(data);
      if (parsed) return parsed;
    } catch {
      // Fall through to the process-local limiter.
    }
  }

  return consumeRateLimit({
    key: input.key,
    limit: input.limit,
    windowMs: input.windowMs,
  });
}
