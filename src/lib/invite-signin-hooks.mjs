/** Point AuthForm and the confirm page at the invite sign-in test client. */
export async function resolve(specifier, context, nextResolve) {
  if (
    specifier === "@/lib/supabase/client" ||
    specifier.endsWith("/lib/supabase/client") ||
    specifier.endsWith("/lib/supabase/client.ts")
  ) {
    return {
      url: new URL("./invite-signin-client.mjs", import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
