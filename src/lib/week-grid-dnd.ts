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

/** @deprecated Prefer canRescheduleVisit — same rule for week + month. */
export const canWeekDragJob = canRescheduleVisit;

export function minutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 30, Math.floor(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Snap a week-cell Y ratio (0–1) to :00 or :30 within that hour. */
export function halfHourSlotFromHourAndRatio(
  hour: number,
  yRatio: number,
): string {
  const safeHour = Math.max(0, Math.min(23, Math.floor(hour)));
  const half = yRatio >= 0.5 ? 30 : 0;
  return minutesToHhmm(safeHour * 60 + half);
}

export function normalizeHhmm(hhmm: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (h > 23 || m > 59) return null;
  return hhmm;
}
