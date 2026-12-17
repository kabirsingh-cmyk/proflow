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
  "/api/integrations/stripe/webhook",
  "/api/integrations/quickbooks/webhook",
  "/api/integrations/quickbooks/callback",
  "/api/integrations/quickbooks/cron",
  "/api/integrations/resend/inbound",
  "/api/backoffice/cron",
];

export function isBillingGateExempt(pathname: string): boolean {
  return EXEMPT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
