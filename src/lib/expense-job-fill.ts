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
  return expenseJobFill(opts).jobId;
}

/** Same choice as fillJobForExpense, and whether a running visit is why. */
export function expenseJobFill(opts: {
  memberId: string | null;
  expenseDate: string;
  today: string;
  jobs: ExpenseFillJob[];
}): { jobId: string | null; running: boolean } {
  if (!opts.memberId || !opts.expenseDate) return { jobId: null, running: false };
  const matches = opts.jobs.filter((job) => {
    if (job.assigneeId !== opts.memberId) return false;
    if (job.status === "cancelled") return false;
    if (job.date === opts.expenseDate) return true;
    return (job.visits || []).some((visit) => visit.date === opts.expenseDate);
  });
  if (opts.expenseDate === opts.today) {
    const running = matches.filter((job) => job.status === "in_progress");
    if (running.length === 1) return { jobId: running[0].id, running: true };
  }
  if (matches.length === 1) return { jobId: matches[0].id, running: false };
  return { jobId: null, running: false };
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
