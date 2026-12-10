/**
 * Intuit / QuickBooks Online env.
 *
 * Canonical names are `INTUIT_*` (see `.env.example`). `QUICKBOOKS_CLIENT_ID`
 * and `QUICKBOOKS_CLIENT_SECRET` are read as a TEMPORARY fallback only, because
 * Vercel Production was provisioned with those names. Migrate Vercel to
 * `INTUIT_CLIENT_ID` / `INTUIT_CLIENT_SECRET` and then delete the aliases.
 * Do not add a third naming scheme.
 */

export type IntuitEnv = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  environment: "sandbox" | "production";
};

type EnvSource = "canonical" | "legacy_alias" | null;

function read(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

function clientId(): { value?: string; source: EnvSource } {
  const canonical = read("INTUIT_CLIENT_ID");
  if (canonical) return { value: canonical, source: "canonical" };
  const legacy = read("QUICKBOOKS_CLIENT_ID");
  return legacy ? { value: legacy, source: "legacy_alias" } : { source: null };
}

function clientSecret(): { value?: string; source: EnvSource } {
  const canonical = read("INTUIT_CLIENT_SECRET");
  if (canonical) return { value: canonical, source: "canonical" };
  const legacy = read("QUICKBOOKS_CLIENT_SECRET");
  return legacy ? { value: legacy, source: "legacy_alias" } : { source: null };
}

export function getIntuitEnv(): IntuitEnv | null {
  const id = clientId().value;
  const secret = clientSecret().value;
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
  if (!clientId().value) missing.push("INTUIT_CLIENT_ID");
  if (!clientSecret().value) missing.push("INTUIT_CLIENT_SECRET");
  if (!read("INTUIT_REDIRECT_URI")) missing.push("INTUIT_REDIRECT_URI");
  return missing;
}

/** Names of legacy aliases currently being used — surfaced in status so we migrate. */
export function legacyIntuitEnvAliasesInUse(): string[] {
  const used: string[] = [];
  if (clientId().source === "legacy_alias") used.push("QUICKBOOKS_CLIENT_ID");
  if (clientSecret().source === "legacy_alias") {
    used.push("QUICKBOOKS_CLIENT_SECRET");
  }
  return used;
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
    clientSecret().value ||
    "proflow-qb-demo-local-secret"
  );
}

/** True when live tokens would be sealed with the hard-coded demo secret. */
export function usingDemoSealSecret(): boolean {
  return !read("QUICKBOOKS_COOKIE_SECRET") && !clientSecret().value;
}
