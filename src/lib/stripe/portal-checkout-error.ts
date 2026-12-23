export const PORTAL_CHECKOUT_GENERIC_ERROR =
  "Could not start card payment. Try again.";

export function portalCheckoutFailureLog(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "unknown_checkout_error";
}
