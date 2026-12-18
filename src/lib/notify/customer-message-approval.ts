/**
 * Customer email is allowed only when org_can_send_customer_messages says
 * the shop is paid or approved. Team invites are not customer mail.
 * The database function is added by PR #204; this branch calls it and tests
 * mock the RPC.
 */

export const MESSAGING_NOT_APPROVED = "messaging_not_approved";
export const MESSAGING_NOT_APPROVED_MESSAGE =
  "Customer messages are turned off until your account is approved — contact support.";

export type MessagingApprovalClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export function emailKindRequiresMessagingApproval(kind: string): boolean {
  return kind !== "team_invite" && kind !== "timesheet_nudge";
}

export function messagingApprovalFromRpc(data: unknown): boolean {
  return data === true;
}

export async function orgCanSendCustomerMessages(
  sb: MessagingApprovalClient,
  orgId: string,
): Promise<{ allowed: true } | { allowed: false } | { error: string }> {
  const { data, error } = await sb.rpc("org_can_send_customer_messages", {
    p_org: orgId,
  });
  if (error) return { error: error.message };
  if (messagingApprovalFromRpc(data)) return { allowed: true };
  return { allowed: false };
}

/** Paid or approved shops may send. Used by tests with a mocked org state. */
export function orgMessagingStateAllowsSend(input: {
  approved: boolean;
  paid: boolean;
}): boolean {
  return input.approved || input.paid;
}
