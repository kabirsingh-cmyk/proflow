/** Canonical production origin — same value as JOBSFLOW_PRODUCTION_ORIGIN. */
const JOBSFLOW_PRODUCTION_ORIGIN = "https://www.jobsflow.io";

/** Payments settings live on Profile, not /settings. */
export const STRIPE_PAYMENTS_PATH = "/profile?stripe=connected#payments";
export const STRIPE_REFRESH_PATH = "/profile?stripe=refresh#payments";

function stripTrailingSlash(origin: string): string {
  return origin.replace(/\/+$/, "");
}

function originFromEnv(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    return stripTrailingSlash(new URL(withProtocol).origin);
  } catch {
    return undefined;
  }
}

function vercelEnv(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_VERCEL_ENV?.trim() ||
    process.env.VERCEL_ENV?.trim() ||
    undefined
  );
}

/**
 * Origin for Stripe Account Link return/refresh URLs.
 * Preview deploys keep their own host so onboarding does not bounce to production.
 * Falls back to https://www.jobsflow.io when nothing else is set.
 */
export function getStripeAppUrl(requestOrigin?: string): string {
  const fromApp = originFromEnv(process.env.NEXT_PUBLIC_APP_URL);
  if (fromApp) return fromApp;

  const request = originFromEnv(requestOrigin);

  // Preview / local: return to this deploy, even if production SITE_URL exists.
  if (vercelEnv() === "preview" && request) return request;

  const fromSite = originFromEnv(process.env.NEXT_PUBLIC_SITE_URL);
  if (fromSite) return fromSite;

  if (request) return request;

  const fromVercel = originFromEnv(process.env.VERCEL_URL);
  if (fromVercel) return fromVercel;

  return JOBSFLOW_PRODUCTION_ORIGIN;
}

export function stripeConnectReturnUrl(appUrl: string): string {
  return `${stripTrailingSlash(appUrl)}${STRIPE_PAYMENTS_PATH}`;
}

export function stripeConnectRefreshUrl(appUrl: string): string {
  return `${stripTrailingSlash(appUrl)}${STRIPE_REFRESH_PATH}`;
}
