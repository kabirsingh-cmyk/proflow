import { scheduleTimeZone, type Job } from "./schedule";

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

export function minutesNowInScheduleTz(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: scheduleTimeZone(),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}
