import type { Job } from "./schedule";
import type { Crew, TeamMember } from "./team";

/** Day resource grid: 6a–6p like the approved mock. */
export const RESOURCE_DAY_HOURS = [
  6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
] as const;

export const RESOURCE_DAY_START_HOUR = RESOURCE_DAY_HOURS[0];
export const RESOURCE_DAY_END_HOUR =
  RESOURCE_DAY_HOURS[RESOURCE_DAY_HOURS.length - 1] + 1;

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
): string {
  if (job.crewId) return job.crewId;
  if (job.assigneeId && soloIds.has(job.assigneeId)) return job.assigneeId;
  return "unassigned";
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
