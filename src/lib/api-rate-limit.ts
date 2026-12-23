import { NextResponse } from "next/server";
import {
  consumeRateLimit,
  GOOGLE_RATE_LIMIT,
  OPENAI_RATE_LIMIT,
  STRIPE_RATE_LIMIT,
} from "@/lib/rate-limit";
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
): Promise<NextResponse | null> {
  const userId = await signedInUserId();
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required", reason: "not_signed_in" },
      { status: 401 },
    );
  }
  const result = consumeRateLimit({
    key: `${family}:${userId}`,
    limit: limit.limit,
    windowMs: limit.windowMs,
  });
  if (result.ok) return null;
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

export function enforceGoogleRateLimit() {
  return enforce("google", GOOGLE_RATE_LIMIT);
}

export function enforceOpenAiRateLimit() {
  return enforce("openai", OPENAI_RATE_LIMIT);
}

export function enforceStripeRateLimit() {
  return enforce("stripe", STRIPE_RATE_LIMIT);
}
