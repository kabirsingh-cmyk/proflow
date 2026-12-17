/** Joined workspace members only. Pending invites are not billed. */
export function joinedSeatCount(memberCount: number): number {
  const count = Number.isFinite(memberCount) ? Math.floor(memberCount) : 0;
  return Math.max(1, count);
}
