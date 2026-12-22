/** Public Supabase env — never put the service role here. */

export function getSupabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || undefined;
}

export function getSupabaseAnonKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    undefined
  );
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

/**
 * Local demo without Supabase stays available only behind this flag, and
 * never in production.
 */
export function isLocalDemoEnabled(): boolean {
  if (isProductionRuntime()) return false;
  return process.env.JOBSFLOW_LOCAL_DEMO === "1";
}

export function missingSupabaseEnvNames(): string[] {
  const missing: string[] = [];
  if (!getSupabaseUrl()) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!getSupabaseAnonKey()) {
    missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }
  return missing;
}

/**
 * Production must have the public Supabase URL and anon/publishable key.
 * The error names the missing variables and never includes secret values.
 */
export function assertRequiredSupabaseEnv(): void {
  if (isSupabaseConfigured()) return;
  if (isLocalDemoEnabled()) return;
  if (!isProductionRuntime()) return;
  const missing = missingSupabaseEnvNames();
  throw new Error(
    `Required Supabase env is unset: ${missing.join(", ")}`,
  );
}

/**
 * Missing URL or anon key must not skip the login redirect, except when
 * the explicit local demo flag is on.
 */
export function shouldSkipAuthForMissingSupabase(): boolean {
  return !isSupabaseConfigured() && isLocalDemoEnabled();
}
