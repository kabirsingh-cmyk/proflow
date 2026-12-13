/**
 * Intuit / QuickBooks Online env. Names are `INTUIT_*` (see `.env.example`).
 * Do not add another naming scheme (`QUICKBOOKS_CLIENT_*`, `QBO_*`).
 */

export type IntuitEnv = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  environment: "sandbox" | "production";
};

function read(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function getIntuitEnv(): IntuitEnv | null {
  const id = read("INTUIT_CLIENT_ID");
  const secret = read("INTUIT_CLIENT_SECRET");
  const redirectUri = read("INTUIT_REDIRECT_URI");
  const environment =
    (read("INTUIT_ENVIRONMENT") || "sandbox").toLowerCase() === "production"
      ? "production"
      : "sandbox";

  if (!id || !secret || !redirectUri) return null;
  return { clientId: id, clientSecret: secret, redirectUri, environment };
}

export function missingIntuitEnvKeys(): string[] {
  const missing: string[] = [];
  if (!read("INTUIT_CLIENT_ID")) missing.push("INTUIT_CLIENT_ID");
  if (!read("INTUIT_CLIENT_SECRET")) missing.push("INTUIT_CLIENT_SECRET");
  if (!read("INTUIT_REDIRECT_URI")) missing.push("INTUIT_REDIRECT_URI");
  return missing;
}

/**
 * Verifier token from the Intuit app's Webhooks page (Development and
 * Production each have their own; set the one matching INTUIT_ENVIRONMENT).
 */
export function getIntuitWebhookVerifierToken(): string | null {
  return read("INTUIT_WEBHOOK_VERIFIER_TOKEN") ?? null;
}

export function isIntuitConfigured(): boolean {
  return getIntuitEnv() !== null;
}

export function intuitEnvironment(): "sandbox" | "production" {
  return getIntuitEnv()?.environment ??
    ((read("INTUIT_ENVIRONMENT") || "sandbox").toLowerCase() === "production"
      ? "production"
      : "sandbox");
}

/** Token seal key — falls back to the client secret, then a demo-only local secret. */
export function getQuickBooksCookieSecret(): string {
  return (
    read("QUICKBOOKS_COOKIE_SECRET") ||
    read("INTUIT_CLIENT_SECRET") ||
    "proflow-qb-demo-local-secret"
  );
}

/** True when live tokens would be sealed with the hard-coded demo secret. */
export function usingDemoSealSecret(): boolean {
  return !read("QUICKBOOKS_COOKIE_SECRET") && !read("INTUIT_CLIENT_SECRET");
}
