/**
 * Office invite token reads. After PR #204, organization_invites.token is
 * not selectable. Member lookups use office_invite_link_token(member, email).
 * Invite-id lookups use the invite-id overload.
 */

export type InviteTokenClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export function inviteTokenFromRpc(data: unknown): string | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const token = (row as { token?: unknown }).token;
  if (typeof token !== "string") return null;
  const trimmed = token.trim();
  return trimmed || null;
}

export async function readOfficeInviteToken(
  sb: InviteTokenClient,
  input: { inviteId?: string; memberId?: string; email?: string },
): Promise<{ token: string } | { error: string }> {
  const args = input.inviteId
    ? { p_invite_id: input.inviteId }
    : {
        p_member_id: input.memberId ?? null,
        p_email: input.email ?? null,
      };
  const { data, error } = await sb.rpc("office_invite_link_token", args);
  if (error) return { error: error.message };
  const token = inviteTokenFromRpc(data);
  if (!token) return { error: "Invite is missing an email or token" };
  return { token };
}
