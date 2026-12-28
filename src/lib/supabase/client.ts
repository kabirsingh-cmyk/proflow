import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/supabase/env";

const REST_TIMEOUT_MS = 30_000;
let restTimeoutMs = REST_TIMEOUT_MS;

/** Test hook: shorten the database call limit, or pass null to restore 30s. */
export function setRestTimeoutMsForTests(ms: number | null) {
  restTimeoutMs = ms ?? REST_TIMEOUT_MS;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Abort a stuck PostgREST call so later saves are not blocked. */
export function fetchWithRestTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if (!requestUrl(input).includes("/rest/v1/")) return fetch(input, init);
  const timeout = AbortSignal.timeout(restTimeoutMs);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
}

export function createClient() {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key) {
    throw new Error("Supabase is not configured");
  }
  return createBrowserClient(url, key, {
    global: { fetch: fetchWithRestTimeout },
  });
}
