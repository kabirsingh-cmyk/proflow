/** Public StatusCallback URL Twilio posts delivery status to. */

const JOBSFLOW_PRODUCTION_ORIGIN = "https://www.jobsflow.io";

export const TWILIO_STATUS_PATH = "/api/integrations/twilio/status";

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

/**
 * Public origin Twilio should call back. Prefer the sending request so a
 * preview deploy receives its own callbacks.
 */
export function twilioCallbackOrigin(requestOrigin?: string): string {
  const request = originFromEnv(requestOrigin);
  if (request) return request;

  const fromApp = originFromEnv(process.env.NEXT_PUBLIC_APP_URL);
  if (fromApp) return fromApp;

  const fromSite = originFromEnv(process.env.NEXT_PUBLIC_SITE_URL);
  if (fromSite) return fromSite;

  const fromVercel = originFromEnv(process.env.VERCEL_URL);
  if (fromVercel) return fromVercel;

  return JOBSFLOW_PRODUCTION_ORIGIN;
}

export function twilioStatusCallbackUrl(
  origin: string,
  deliveryId?: string,
): string {
  const url = new URL(TWILIO_STATUS_PATH, `${stripTrailingSlash(origin)}/`);
  if (deliveryId) url.searchParams.set("delivery", deliveryId);
  return url.toString();
}
