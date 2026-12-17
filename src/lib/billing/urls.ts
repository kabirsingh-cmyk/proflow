import { getStripeAppUrl } from "../stripe/urls";

export const BILLING_SUCCESS_PATH = "/profile?billing=success#billing";
export const BILLING_CANCEL_PATH = "/profile?billing=cancel#billing";
export const BILLING_PORTAL_RETURN_PATH = "/profile#billing";

function stripTrailingSlash(origin: string): string {
  return origin.replace(/\/+$/, "");
}

export function billingAppUrl(requestOrigin?: string): string {
  return getStripeAppUrl(requestOrigin);
}

export function billingSuccessUrl(appUrl: string): string {
  return `${stripTrailingSlash(appUrl)}${BILLING_SUCCESS_PATH}`;
}

export function billingCancelUrl(appUrl: string): string {
  return `${stripTrailingSlash(appUrl)}${BILLING_CANCEL_PATH}`;
}

export function billingPortalReturnUrl(appUrl: string): string {
  return `${stripTrailingSlash(appUrl)}${BILLING_PORTAL_RETURN_PATH}`;
}
