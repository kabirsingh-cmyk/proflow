/**
 * Stripe platform env (Jobsflow Connect). Names match Vercel Production.
 * The secret key is server-only.
 */

function read(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function getStripeSecretKey(): string | undefined {
  return read("STRIPE_SECRET_KEY");
}

export function isStripeConfigured(): boolean {
  return Boolean(getStripeSecretKey());
}

export function missingStripeEnvKeys(): string[] {
  const missing: string[] = [];
  if (!getStripeSecretKey()) missing.push("STRIPE_SECRET_KEY");
  return missing;
}

/** True when the secret key looks like Stripe test mode (sk_test_…). */
export function isStripeTestMode(): boolean {
  const key = getStripeSecretKey() || "";
  return key.startsWith("sk_test_");
}
