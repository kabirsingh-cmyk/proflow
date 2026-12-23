import {
  addDaysIso,
  jobsOverlap,
  minutesFromMidnight,
  type Job,
} from "@/lib/schedule";
import type { Crew, PreferredShift, TeamMember, WorkDay } from "@/lib/team";

/** Stored preferred shift, used as the hours that tech can take. */
export const SHIFT_WINDOWS: Record<
  PreferredShift,
  { start: string; end: string }
> = {
  morning: { start: "06:00", end: "12:00" },
  day: { start: "08:00", end: "17:00" },
  evening: { start: "14:00", end: "22:00" },
  flexible: { start: "00:00", end: "24:00" },
};

export type PaneSlot = {
  date: string;
  startTime: string;
  durationMinutes: number;
  crewId: string | null;
  jobId: string;
};

/** Dates the pane can offer: 7 days before through 28 days after the job date. */
export function paneAvailabilityRange(jobDate: string): {
  from: string;
  to: string;
} {
  return { from: addDaysIso(jobDate, -7), to: addDaysIso(jobDate, 28) };
}

export function paneScheduleDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  if (year < 2000) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return value;
}

export function paneDurationMinutes(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes < 15) return null;
  return minutes;
}

export function weekdayOf(isoDate: string): WorkDay | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() as WorkDay;
}

function slotFitsWindow(
  startTime: string,
  durationMinutes: number,
  windowStart: string,
  windowEnd: string,
): boolean {
  const start = minutesFromMidnight(startTime);
  const end = start + Math.max(0, durationMinutes || 0);
  const open = minutesFromMidnight(windowStart);
  const close =
    windowEnd === "24:00" ? 24 * 60 : minutesFromMidnight(windowEnd);
  return start >= open && end <= close;
}

function techJobsOnDate(jobs: Job[], techId: string, date: string, jobId: string) {
  return jobs.filter(
    (job) =>
      job.id !== jobId &&
      job.date === date &&
      job.assigneeId === techId &&
      job.status !== "cancelled" &&
      job.status !== "rescheduled" &&
      job.status !== "done",
  );
}

export function crewFitsSlot(crew: Crew, slot: PaneSlot): boolean {
  const weekday = weekdayOf(slot.date);
  if (weekday == null || !crew.workDays.includes(weekday)) return false;
  return slotFitsWindow(
    slot.startTime,
    slot.durationMinutes,
    crew.workStart,
    crew.workEnd,
  );
}

export function techFitsSlot(
  member: TeamMember,
  slot: PaneSlot,
  jobs: Job[],
  crew: Crew | null,
): boolean {
  if (member.status !== "active") return false;
  const weekday = weekdayOf(slot.date);
  if (weekday == null || !member.availabilityDays.includes(weekday)) return false;
  const shift = SHIFT_WINDOWS[member.preferredShift] ?? SHIFT_WINDOWS.flexible;
  if (
    !slotFitsWindow(
      slot.startTime,
      slot.durationMinutes,
      shift.start,
      shift.end,
    )
  ) {
    return false;
  }
  if (crew && !crewFitsSlot(crew, slot)) return false;
  if (crew && !crew.memberIds.includes(member.id)) return false;
  const booked = techJobsOnDate(jobs, member.id, slot.date, slot.jobId);
  if (
    member.maxJobsPerDay != null &&
    booked.length >= member.maxJobsPerDay
  ) {
    return false;
  }
  const source = jobs.find((job) => job.id === slot.jobId);
  const candidate = {
    ...(source ?? {}),
    id: slot.jobId,
    date: slot.date,
    startTime: slot.startTime,
    durationMinutes: slot.durationMinutes,
    assigneeId: member.id,
    status: "scheduled",
  } as Job;
  return !booked.some((job) => jobsOverlap(candidate, job));
}

export function availableStartTimes(
  member: TeamMember,
  slot: PaneSlot,
  jobs: Job[],
  crew: Crew | null,
): string[] {
  const times: string[] = [];
  for (let minute = 0; minute < 24 * 60; minute += 15) {
    const hour = Math.floor(minute / 60);
    const mins = minute % 60;
    const startTime = `${String(hour).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
    if (techFitsSlot(member, { ...slot, startTime }, jobs, crew)) {
      times.push(startTime);
    }
  }
  if (slot.startTime && !times.includes(slot.startTime)) {
    times.unshift(slot.startTime);
  }
  return times;
}

export function availableDates(
  member: TeamMember,
  slot: PaneSlot,
  jobs: Job[],
  crew: Crew | null,
  fromDate: string,
): string[] {
  const dates: string[] = [];
  const range = paneAvailabilityRange(fromDate);
  let date = range.from;
  while (date <= range.to) {
    if (techFitsSlot(member, { ...slot, date }, jobs, crew)) dates.push(date);
    date = addDaysIso(date, 1);
  }
  if (slot.date && !dates.includes(slot.date)) dates.unshift(slot.date);
  return dates;
}
