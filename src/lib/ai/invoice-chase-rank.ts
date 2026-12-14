/** Client-safe AR chase ranking (#14.1) — no server imports. */

/**
 * Rules rank — higher = chase first.
 * Days overdue + balance (log-ish) + stage bump − prior reminder fatigue.
 */
export function chasePriorityScore(ctx: {
  daysOverdue: number;
  balanceCents: number;
  stage: number;
  priorReminders?: number;
}): number {
  const days = Math.max(0, ctx.daysOverdue);
  const balance = Math.max(0, ctx.balanceCents) / 100;
  const stageBump =
    ctx.stage >= 30 ? 40 : ctx.stage >= 14 ? 25 : ctx.stage >= 7 ? 12 : 5;
  const fatigue = Math.min(30, (ctx.priorReminders ?? 0) * 8);
  return days * 2 + Math.log10(balance + 10) * 15 + stageBump - fatigue;
}
