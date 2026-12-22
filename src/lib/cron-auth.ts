import { timingSafeEqual } from "node:crypto";

/**
 * Cron routes accept only JOBSFLOW_CRON_SECRET.
 * The Supabase service role key is not a cron credential, even if someone
 * sets the cron secret to that same value.
 */

export function readCronSecret(): string | undefined {
  return process.env.JOBSFLOW_CRON_SECRET?.trim() || undefined;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function cronBearerAuthorized(authorizationHeader: string | null): boolean {
  const secret = readCronSecret();
  if (!secret) return false;
  const header = authorizationHeader ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const given = header.slice("Bearer ".length).trim();
  if (!given) return false;

  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (serviceRole && safeEqual(given, serviceRole)) return false;
  if (safeEqual(secret, serviceRole)) return false;

  return safeEqual(given, secret);
}
