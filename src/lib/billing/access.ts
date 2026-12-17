/** Server-side subscription access. The client never decides this. */

export const BILLING_ACCESS_STATUSES = [
  "none",
  "active",
  "trialing",
  "past_due",
] as const;

export type WorkspaceSubscriptionStatus =
  | "none"
  | "incomplete"
  | "incomplete_expired"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused";

/**
 * No subscription row, or status none: grandfathered access for shops that
 * have not subscribed yet. Once billing records a terminal status, access stops.
 */
export function subscriptionAllowsAccess(
  status: string | null | undefined,
): boolean {
  if (!status) return true;
  return (BILLING_ACCESS_STATUSES as readonly string[]).includes(status);
}

export function subscriptionShowsPastDueBanner(
  status: string | null | undefined,
): boolean {
  return status === "past_due";
}

export function normalizeSubscriptionStatus(
  status: string | null | undefined,
): WorkspaceSubscriptionStatus {
  switch (status) {
    case "incomplete":
    case "incomplete_expired":
    case "trialing":
    case "active":
    case "past_due":
    case "canceled":
    case "unpaid":
    case "paused":
    case "none":
      return status;
    default:
      return "none";
  }
}
