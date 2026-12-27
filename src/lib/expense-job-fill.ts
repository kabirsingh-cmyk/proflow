/** Pick the job a receipt belongs to from the person's visits that day. */

export type ExpenseFillJob = {
  id: string;
  assigneeId: string | null;
  status: string;
  date: string;
  visits?: Array<{ date?: string | null }> | null;
};

export function fillJobForExpense(opts: {
  memberId: string | null;
  expenseDate: string;
  today: string;
  jobs: ExpenseFillJob[];
}): string | null {
  if (!opts.memberId || !opts.expenseDate) return null;
  const matches = opts.jobs.filter((job) => {
    if (job.assigneeId !== opts.memberId) return false;
    if (job.status === "cancelled") return false;
    if (job.date === opts.expenseDate) return true;
    return (job.visits || []).some((visit) => visit.date === opts.expenseDate);
  });
  if (opts.expenseDate === opts.today) {
    const running = matches.filter((job) => job.status === "in_progress");
    if (running.length === 1) return running[0].id;
  }
  if (matches.length === 1) return matches[0].id;
  return null;
}

export function expenseAddedByName(
  createdByUserId: string | null | undefined,
  members: Array<{ authUserId: string | null; fullName: string }>,
): string {
  if (!createdByUserId) return "–";
  const member = members.find((row) => row.authUserId === createdByUserId);
  const name = member?.fullName.trim();
  return name || "–";
}
