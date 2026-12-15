/** Visits office can drag on the week time grid (not done / cancelled / rescheduled). */
export function canWeekDragJob(job: { status: string }): boolean {
  return (
    job.status !== "done" &&
    job.status !== "cancelled" &&
    job.status !== "rescheduled"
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
