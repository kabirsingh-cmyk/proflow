/** Classify Stripe events so Connect payments never update SaaS billing. */

export function stripeEventAccountId(account: unknown): string | null {
  return typeof account === "string" && account.trim() ? account.trim() : null;
}

export function isConnectStripeEvent(account: unknown): boolean {
  return stripeEventAccountId(account) !== null;
}

export function isSubscriptionCheckoutSession(session: {
  mode?: string | null;
  metadata?: { type?: string | null } | null;
}): boolean {
  return (
    session.mode === "subscription" &&
    session.metadata?.type === "subscription"
  );
}

export function subscriptionWorkspaceId(metadata: {
  workspace_id?: string | null;
  type?: string | null;
} | null | undefined): string | null {
  if (metadata?.type && metadata.type !== "subscription") return null;
  const id = metadata?.workspace_id?.trim();
  return id || null;
}
