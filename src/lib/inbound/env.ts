/**
 * Resend inbound / webhook env.
 * Prefer UPPER_SNAKE; also accept lowercase Vercel aliases.
 */

export function getResendWebhookSecret(): string | undefined {
  return (
    process.env.RESEND_WEBHOOK_SECRET?.trim() ||
    process.env.resend_webhook_secret?.trim() ||
    undefined
  );
}

/** Receiving subdomain host, e.g. inbound.jobsflow.io (no @). */
export function getResendInboundDomain(): string | undefined {
  const raw =
    process.env.RESEND_INBOUND_DOMAIN?.trim() ||
    process.env.resend_inbound_domain?.trim() ||
    undefined;
  if (!raw) return undefined;
  return raw.replace(/^@/, "").toLowerCase();
}

export function isResendInboundConfigured(): boolean {
  return Boolean(getResendWebhookSecret() && getResendInboundDomain());
}
