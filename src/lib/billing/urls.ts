import { getStripeAppUrl } from "../stripe/urls";

export const BILLING_PORTAL_RETURN_PATH = "/profile#billing";

function stripTrailingSlash(origin: string): string {
  return origin.replace(/\/+$/, "");
}

export function billingAppUrl(requestOrigin?: string): string {
  return getStripeAppUrl(requestOrigin);
}

export function billingPortalReturnUrl(appUrl: string): string {
  return `${stripTrailingSlash(appUrl)}${BILLING_PORTAL_RETURN_PATH}`;
}
