/** Live field statuses — visit is underway; do not drag on the week grid. */
const LIVE_WEEK_DRAG_BLOCKED = new Set([
  "en_route",
  "in_progress",
  "paused",
]);

/** Terminal / ghost statuses already blocked from week-grid drag. */
const TERMINAL_WEEK_DRAG_BLOCKED = new Set([
  "done",
  "cancelled",
  "rescheduled",
]);

/** Visits office can drag on the week time grid (not live / done / cancelled / rescheduled). */
export function canWeekDragJob(job: { status: string }): boolean {
  return (
    !LIVE_WEEK_DRAG_BLOCKED.has(job.status) &&
    !TERMINAL_WEEK_DRAG_BLOCKED.has(job.status)
  );
}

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
