export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertRequiredSupabaseEnv } = await import("@/lib/supabase/env");
    assertRequiredSupabaseEnv();
  }
}
