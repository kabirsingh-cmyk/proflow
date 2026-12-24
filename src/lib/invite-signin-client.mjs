/** Test double for `@/lib/supabase/client` used by invite sign-in tests. */
export function createClient() {
  const client = globalThis.__jobsflowTestAuthClient;
  if (!client) {
    throw new Error("Invite sign-in test client is not set");
  }
  return client;
}
