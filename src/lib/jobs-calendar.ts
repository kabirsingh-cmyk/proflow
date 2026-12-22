import type { Job } from "./schedule";
import type { Crew, TeamMember } from "./team";

/** Day resource grid: full day, 12a through 11p (00:00–24:00). */
export const RESOURCE_DAY_HOURS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  22, 23,
] as const;

export const RESOURCE_DAY_START_HOUR = RESOURCE_DAY_HOURS[0];
export const RESOURCE_DAY_END_HOUR =
  RESOURCE_DAY_HOURS[RESOURCE_DAY_HOURS.length - 1] + 1;

export function resourceHourLabel(hour: number): string {
  const hour12 = hour % 12 || 12;
  return `${hour12}${hour >= 12 ? "p" : "a"}`;
}

/** Clock time for the day grid. Allows 00:00–23:45; does not use the week-grid 23:30 cap. */
export function resourceDayClock(totalMinutes: number): string {
  const mins = Math.max(0, Math.min(23 * 60 + 45, Math.round(totalMinutes)));
  const hour = Math.floor(mins / 60);
  const minute = mins % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function resourceDayJobLayout(
  startMinutes: number,
  durationMinutes: number,
): { left: number; width: number } {
  const dayStart = RESOURCE_DAY_START_HOUR * 60;
  const dayEnd = RESOURCE_DAY_END_HOUR * 60;
  const daySpan = dayEnd - dayStart;
  const visStart = Math.max(dayStart, Math.min(dayEnd, startMinutes));
  const visEnd = Math.max(
    visStart,
    Math.min(dayEnd, startMinutes + Math.max(0, durationMinutes)),
  );
  return {
    left: ((visStart - dayStart) / daySpan) * 100,
    width: ((visEnd - visStart) / daySpan) * 100,
  };
}

export type SchedulerRowKind = "unassigned" | "crew" | "solo";

export type SchedulerRow = {
  id: string;
  kind: SchedulerRowKind;
  name: string;
  sub: string;
  color: string;
};

const UNASSIGNED_COLOR = "#9CA3AF";

export function schedulerRows(
  crews: Crew[],
  soloTechs: TeamMember[],
): SchedulerRow[] {
  return [
    {
      id: "unassigned",
      kind: "unassigned",
      name: "Unassigned",
      sub: "Needs a crew or solo tech",
      color: UNASSIGNED_COLOR,
    },
    ...crews.map((crew) => ({
      id: crew.id,
      kind: "crew" as const,
      name: crew.name,
      sub: `Crew · ${crew.workStart}–${crew.workEnd}`,
      color: crew.color,
    })),
    ...soloTechs.map((member) => ({
      id: member.id,
      kind: "solo" as const,
      name: member.fullName.trim() || member.email || "Solo tech",
      sub: member.title || "Solo tech",
      color: UNASSIGNED_COLOR,
    })),
  ];
}

export function schedulerRowIdForJob(
  job: Pick<Job, "crewId" | "assigneeId">,
  soloIds: ReadonlySet<string>,
  crews: ReadonlyArray<{ id: string; memberIds: readonly string[] }> = [],
): string {
  if (job.crewId) return job.crewId;
  if (job.assigneeId && soloIds.has(job.assigneeId)) return job.assigneeId;
  if (job.assigneeId) {
    const crew = crews.find((item) => item.memberIds.includes(job.assigneeId!));
    if (crew) return crew.id;
  }
  return "unassigned";
}

/** Dropping a job back on the row it already occupies must not rewrite assignment. */
export function boardDropKeepsAssignment(
  currentRowId: string,
  targetRowId: string,
): boolean {
  return currentRowId === targetRowId;
}

export const RESOURCE_JOB_HEIGHT_PX = 64;
export const RESOURCE_JOB_STACK_GAP_PX = 6;
export const RESOURCE_JOB_TOP_PAD_PX = 6;
export const RESOURCE_ROW_MIN_HEIGHT_PX = 78;

export type ResourceDayStackItem = {
  id: string;
  startMinutes: number;
  durationMinutes: number;
};

export type ResourceDayStackPlacement = {
  id: string;
  lane: number;
  top: number;
  height: number;
};

/** Stack overlapping day-board jobs so each one stays visible and clickable. */
export function stackResourceDayJobs(jobs: ResourceDayStackItem[]): {
  placements: ResourceDayStackPlacement[];
  laneCount: number;
  rowHeight: number;
} {
  const sorted = [...jobs].sort((a, b) => {
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    return b.durationMinutes - a.durationMinutes;
  });
  const laneEnds: number[] = [];
  const laneById = new Map<string, number>();
  for (const job of sorted) {
    const end = job.startMinutes + Math.max(0, job.durationMinutes);
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= job.startMinutes);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    laneById.set(job.id, lane);
  }
  const laneCount = Math.max(1, laneEnds.length);
  const rowHeight = Math.max(
    RESOURCE_ROW_MIN_HEIGHT_PX,
    RESOURCE_JOB_TOP_PAD_PX * 2 +
      laneCount * RESOURCE_JOB_HEIGHT_PX +
      (laneCount - 1) * RESOURCE_JOB_STACK_GAP_PX,
  );
  const placements = jobs.map((job) => {
    const lane = laneById.get(job.id) ?? 0;
    return {
      id: job.id,
      lane,
      top:
        RESOURCE_JOB_TOP_PAD_PX +
        lane * (RESOURCE_JOB_HEIGHT_PX + RESOURCE_JOB_STACK_GAP_PX),
      height: RESOURCE_JOB_HEIGHT_PX,
    };
  });
  return { placements, laneCount, rowHeight };
}

export function minutesFromHhmm(hhmm: string): number {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return 0;
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
}

export function snapQuarterHour(totalMinutes: number): number {
  return Math.round(totalMinutes / 15) * 15;
}

export function clampDuration(minutes: number): number {
  return Math.max(15, Math.round(minutes));
}
