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

/** Token seal key. Production and local both need QUICKBOOKS_COOKIE_SECRET. */
export function getQuickBooksCookieSecret(): string {
  const secret = read("QUICKBOOKS_COOKIE_SECRET");
  if (!secret) {
    throw new Error("QUICKBOOKS_COOKIE_SECRET is not set");
  }
  return secret;
}
