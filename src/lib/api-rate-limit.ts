import { NextResponse } from "next/server";
import {
  GOOGLE_DAILY_RATE_LIMIT,
  GOOGLE_RATE_LIMIT,
  OPENAI_RATE_LIMIT,
  STRIPE_RATE_LIMIT,
} from "@/lib/rate-limit";
import { consumeSharedRateLimit } from "@/lib/shared-rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

async function signedInUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return "local";
  const sb = await createClient();
  const { data } = await sb.auth.getUser();
  return data.user?.id ?? null;
}

async function enforce(
  family: "google" | "openai" | "stripe",
  limit: { limit: number; windowMs: number },
  extra?: { limit: number; windowMs: number; suffix: string },
): Promise<NextResponse | null> {
  const userId = await signedInUserId();
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required", reason: "not_signed_in" },
      { status: 401 },
    );
  }
  // consume_rate_limit runs through the service-role client.
  const admin = createAdminClient();
  const result = await consumeSharedRateLimit({
    key: `${family}:${userId}`,
    limit: limit.limit,
    windowMs: limit.windowMs,
    admin,
  });
  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "Too many requests. Try again shortly.",
        reason: "rate_limited",
      },
      {
        status: 429,
        headers: { "Retry-After": String(result.retryAfterSec) },
      },
    );
  }
  if (!extra) return null;
  const extraResult = await consumeSharedRateLimit({
    key: `${family}:${userId}:${extra.suffix}`,
    limit: extra.limit,
    windowMs: extra.windowMs,
    admin,
  });
  if (extraResult.ok) return null;
  return NextResponse.json(
    {
      ok: false,
      error: "Too many requests. Try again shortly.",
      reason: "rate_limited",
    },
    {
      status: 429,
      headers: { "Retry-After": String(extraResult.retryAfterSec) },
    },
  );
}

export function enforceGoogleRateLimit() {
  return enforce("google", GOOGLE_RATE_LIMIT, {
    ...GOOGLE_DAILY_RATE_LIMIT,
    suffix: "day",
  });
}

export function enforceOpenAiRateLimit() {
  return enforce("openai", OPENAI_RATE_LIMIT);
}

export function enforceStripeRateLimit() {
  return enforce("stripe", STRIPE_RATE_LIMIT);
}
