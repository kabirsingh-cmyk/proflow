/**
 * Tech identity colour from CSS tokens `--tech-1..6`.
 * Index is stable: position of `membershipId` in a sorted copy of `allMembershipIds`.
 * Missing / unknown id → `--tech-unassigned`.
 */
export function techColorVar(
  membershipId: string | null | undefined,
  allMembershipIds: readonly string[],
): string {
  if (!membershipId) return "var(--tech-unassigned)";
  const sorted = [...allMembershipIds].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const index = sorted.indexOf(membershipId);
  if (index < 0) return "var(--tech-unassigned)";
  return `var(--tech-${(index % 6) + 1})`;
}
