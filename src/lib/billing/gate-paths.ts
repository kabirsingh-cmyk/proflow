const EXEMPT_PREFIXES = [
  "/profile",
  "/settings",
  "/god",
  "/portal",
  "/onboarding",
  "/help",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/mfa",
  "/auth",
  "/legal",
  "/api/billing",
  "/api/account",
  "/api/portal",
  "/api/integrations/stripe",
  "/api/integrations/quickbooks/webhook",
  "/api/integrations/quickbooks/callback",
  "/api/integrations/quickbooks/cron",
  "/api/integrations/resend/inbound",
  "/api/integrations/twilio/status",
  "/api/backoffice/cron",
];

export function isBillingGateExempt(pathname: string): boolean {
  return EXEMPT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isBillingReadMethod(method: string): boolean {
  const verb = method.toUpperCase();
  return verb === "GET" || verb === "HEAD" || verb === "OPTIONS";
}
