/** Live field statuses — visit is underway; do not move on calendars. */
const LIVE_RESCHEDULE_BLOCKED = new Set([
  "en_route",
  "in_progress",
  "paused",
]);

/** Terminal / ghost statuses — do not move on calendars. */
const TERMINAL_RESCHEDULE_BLOCKED = new Set([
  "done",
  "cancelled",
  "rescheduled",
]);

/**
 * Whether office may move a visit (week slot or month day).
 * Blocks live + done / cancelled / rescheduled.
 */
export function canRescheduleVisit(job: { status: string }): boolean {
  return (
    !LIVE_RESCHEDULE_BLOCKED.has(job.status) &&
    !TERMINAL_RESCHEDULE_BLOCKED.has(job.status)
  );
}

export function normalizeHhmm(hhmm: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (h > 23 || m > 59) return null;
  return hhmm;
}
