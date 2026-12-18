/**
 * Customer texts go out only for a paid or approved org.
 * The server asks Postgres via org_can_send_customer_messages.
 */

export const MESSAGING_NOT_APPROVED_REASON = "messaging_not_approved";

export const MESSAGING_NOT_APPROVED_MESSAGE =
  "Customer messages are turned off until your account is approved — contact support.";

const PAID_STATUSES = new Set(["active", "trialing", "past_due"]);

export type MessagingApprovalInput = {
  approved: boolean;
  subscriptionStatus: string | null | undefined;
  stripeSubscriptionId: string | null | undefined;
};

export function isMessagingNotApproved(
  reason: string | null | undefined,
): boolean {
  return (
    reason === MESSAGING_NOT_APPROVED_REASON ||
    reason === MESSAGING_NOT_APPROVED_MESSAGE
  );
}

/** Same rule as org_can_send_customer_messages. */
export function orgCanSendCustomerMessages(
  input: MessagingApprovalInput,
): boolean {
  if (input.approved) return true;
  const status = input.subscriptionStatus ?? "";
  const subscriptionId = input.stripeSubscriptionId?.trim() ?? "";
  return PAID_STATUSES.has(status) && subscriptionId.length > 0;
}

type RpcError = { message: string } | null;

export type MessagingApprovalClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: RpcError }>;
};

export async function checkOrgCanSendCustomerMessages(
  sb: MessagingApprovalClient,
  orgId: string,
): Promise<{ allowed: true } | { allowed: false; error?: string }> {
  const { data, error } = await sb.rpc("org_can_send_customer_messages", {
    p_org: orgId,
  });
  if (error) return { allowed: false, error: error.message };
  return data === true ? { allowed: true } : { allowed: false };
}
