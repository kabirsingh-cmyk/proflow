export type IntuitEnv = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  environment: "sandbox" | "production";
};

export function getIntuitEnv(): IntuitEnv | null {
  const clientId = process.env.INTUIT_CLIENT_ID?.trim();
  const clientSecret = process.env.INTUIT_CLIENT_SECRET?.trim();
  const redirectUri = process.env.INTUIT_REDIRECT_URI?.trim();
  const environmentRaw = (
    process.env.INTUIT_ENVIRONMENT?.trim() || "sandbox"
  ).toLowerCase();
  const environment =
    environmentRaw === "production" ? "production" : "sandbox";

  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }

  return { clientId, clientSecret, redirectUri, environment };
}

export function missingIntuitEnvKeys(): string[] {
  const missing: string[] = [];
  if (!process.env.INTUIT_CLIENT_ID?.trim()) missing.push("INTUIT_CLIENT_ID");
  if (!process.env.INTUIT_CLIENT_SECRET?.trim()) {
    missing.push("INTUIT_CLIENT_SECRET");
  }
  if (!process.env.INTUIT_REDIRECT_URI?.trim()) {
    missing.push("INTUIT_REDIRECT_URI");
  }
  return missing;
}

export function isIntuitConfigured(): boolean {
  return getIntuitEnv() !== null;
}

/** Cookie encryption key — falls back to a demo-only local secret. */
export function getQuickBooksCookieSecret(): string {
  return (
    process.env.QUICKBOOKS_COOKIE_SECRET?.trim() ||
    process.env.INTUIT_CLIENT_SECRET?.trim() ||
    "proflow-qb-demo-local-secret"
  );
}
