/**
 * Stripe platform env (Jobsflow Connect). Names match Vercel Production.
 * Publishable key is browser-safe; secret + webhook signing secret are server-only.
 */

function read(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function getStripeSecretKey(): string | undefined {
  return read("STRIPE_SECRET_KEY");
}

export function getStripePublishableKey(): string | undefined {
  return read("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY");
}

export function getStripeWebhookSecret(): string | undefined {
  return read("STRIPE_WEBHOOK_SECRET");
}

/** Connected-account event destination signing secret (event.account set). */
export function getStripeConnectWebhookSecret(): string | undefined {
  return read("STRIPE_CONNECT_WEBHOOK_SECRET");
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
