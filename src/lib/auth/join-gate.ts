/** Workspace join requires a real invite. A slug alone is not enough. */

export const INVITE_REQUIRED_ERROR = "A workspace invite is required.";

export function joinRequestError(input: {
  inviteToken?: string | null;
  joinSlug?: string | null;
}): string | null {
  const invite = input.inviteToken?.trim() || "";
  const slug = input.joinSlug?.trim() || "";
  if (invite) return null;
  if (slug) return INVITE_REQUIRED_ERROR;
  return "Invite is required.";
}
