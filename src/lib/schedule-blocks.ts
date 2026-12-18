import type { Job } from "./schedule";

function minutesFromMidnight(hhmm: string): number {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return 0;
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
}

function isGhostStatus(status: Job["status"]): boolean {
  return status === "cancelled" || status === "rescheduled";
}

function jobsOverlap(a: Job, b: Job): boolean {
  if (a.id === b.id || a.date !== b.date) return false;
  if (isGhostStatus(a.status) || isGhostStatus(b.status)) return false;
  if (a.status === "done" || b.status === "done") return false;
  const aStart = minutesFromMidnight(a.startTime);
  const bStart = minutesFromMidnight(b.startTime);
  return aStart < bStart + b.durationMinutes && bStart < aStart + a.durationMinutes;
}

export const WEEK_START_MINUTES = 7 * 60;
export const WEEK_END_MINUTES = 19 * 60;
export const WEEK_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;

export type WeekBlockLayout = {
  job: Job;
  topPct: number;
  heightPct: number;
  leftPct: number;
  widthPct: number;
};

/** Stable tech colour slot. Unassigned returns null. */
export function techToneIndex(
  assigneeId: string | null | undefined,
  memberIds: readonly string[],
): number | null {
  if (!assigneeId) return null;
  const sorted = [...memberIds].sort();
  const index = sorted.indexOf(assigneeId);
  return (index < 0 ? 0 : index) % 6;
}

export function techColorValue(
  assigneeId: string | null | undefined,
  memberIds: readonly string[],
): string {
  const index = techToneIndex(assigneeId, memberIds);
  return index == null ? "var(--tech-unassigned)" : `var(--tech-${index + 1})`;
}

export function compactTime(hhmm: string): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || "—";
  const [hour, minute] = hhmm.split(":").map(Number);
  const hour12 = hour % 12 || 12;
  return `${hour12}:${String(minute).padStart(2, "0")}`;
}

export function techFirstName(fullName: string | null | undefined): string {
  const first = fullName?.trim().split(/\s+/)[0];
  return first || "Unassigned";
}

export function isUnassignedVisit(job: Job): boolean {
  return !job.assigneeId && !isGhostStatus(job.status) && job.status !== "done";
}

/** Same tech, overlapping time. Done and cancelled visits are ignored. */
export function doubleBookedIds(jobs: readonly Job[]): Set<string> {
  const ids = new Set<string>();
  const active = jobs.filter(
    (job) => job.assigneeId && !isGhostStatus(job.status) && job.status !== "done",
  );
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (a.assigneeId === b.assigneeId && jobsOverlap(a, b)) {
        ids.add(a.id);
        ids.add(b.id);
      }
    }
  }
  return ids;
}

export function scheduleStatusLabel(
  job: Job,
  doubleBooked: boolean,
): string | null {
  if (doubleBooked) return "Double-booked";
  if (isUnassignedVisit(job)) return "Unassigned";
  if (job.status === "in_progress") return "Working";
  if (job.status === "en_route") return "En route";
  return null;
}

function visibleWindow(job: Job): { start: number; end: number } | null {
  const start = minutesFromMidnight(job.startTime);
  const end = start + Math.max(job.durationMinutes || 30, 30);
  const clippedStart = Math.max(start, WEEK_START_MINUTES);
  const clippedEnd = Math.min(end, WEEK_END_MINUTES);
  if (clippedEnd <= clippedStart) return null;
  return { start: clippedStart, end: clippedEnd };
}

/**
 * Place a day's visits on the week timeline.
 * Overlaps share the column side by side. Nothing stacks.
 */
export function layoutWeekDay(jobs: readonly Job[]): WeekBlockLayout[] {
  const placed = jobs
    .map((job) => {
      const window = visibleWindow(job);
      return window ? { job, ...window } : null;
    })
    .filter((item): item is { job: Job; start: number; end: number } => Boolean(item))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.job.id.localeCompare(b.job.id));

  const span = WEEK_END_MINUTES - WEEK_START_MINUTES;
  const layouts: WeekBlockLayout[] = [];
  let cluster: typeof placed = [];
  let clusterEnd = -1;

  function flush() {
    if (!cluster.length) return;
    const columnEnds: number[] = [];
    const columns = new Map<string, number>();
    for (const item of cluster) {
      let column = columnEnds.findIndex((end) => end <= item.start);
      if (column === -1) {
        column = columnEnds.length;
        columnEnds.push(item.end);
      } else {
        columnEnds[column] = item.end;
      }
      columns.set(item.job.id, column);
    }
    const count = Math.max(columnEnds.length, 1);
    for (const item of cluster) {
      const column = columns.get(item.job.id) ?? 0;
      layouts.push({
        job: item.job,
        topPct: ((item.start - WEEK_START_MINUTES) / span) * 100,
        heightPct: ((item.end - item.start) / span) * 100,
        leftPct: (column / count) * 100,
        widthPct: 100 / count,
      });
    }
    cluster = [];
    clusterEnd = -1;
  }

  for (const item of placed) {
    if (cluster.length && item.start >= clusterEnd) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return layouts;
}

export function minutesNowInScheduleTz(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Los_Angeles",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}
