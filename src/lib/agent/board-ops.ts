import type {
  AgentBoard,
  AgentConflict,
  AgentCrew,
  AgentJob,
  AgentJobStatus,
  AgentLane,
  AgentTech,
  AssignMode,
} from "@/lib/agent/types";

function minutesFromMidnight(time: string): number {
  const [h, m] = time.split(":").map((part) => Number(part));
  return (h || 0) * 60 + (m || 0);
}

function jobsOverlap(a: AgentJob, b: AgentJob): boolean {
  if (a.id === b.id || a.date !== b.date) return false;
  if (
    a.status === "done" ||
    b.status === "done" ||
    a.status === "cancelled" ||
    b.status === "cancelled"
  ) {
    return false;
  }
  const aStart = minutesFromMidnight(a.startTime);
  const aEnd = aStart + Math.max(0, a.durationMinutes);
  const bStart = minutesFromMidnight(b.startTime);
  const bEnd = bStart + Math.max(0, b.durationMinutes);
  return aStart < bEnd && bStart < aEnd;
}

export function previewAssignConflicts(
  dayJobs: AgentJob[],
  jobId: string,
  target: { crewId: string | null; assigneeId: string | null },
): AgentConflict[] {
  const moving = dayJobs.find((job) => job.id === jobId);
  if (!moving) return [];

  const laneJobs = dayJobs.filter((job) => {
    if (job.id === jobId) return true;
    if (target.crewId && job.crewId === target.crewId) return true;
    if (target.assigneeId && job.assigneeId === target.assigneeId) return true;
    return false;
  });

  const projected = laneJobs.map((job) =>
    job.id === jobId
      ? {
          ...job,
          crewId: target.crewId,
          assigneeId: target.assigneeId,
        }
      : job,
  );

  const warnings: AgentConflict[] = [];
  const self = projected.find((job) => job.id === jobId)!;
  for (const other of projected) {
    if (other.id === self.id) continue;
    if (!jobsOverlap(self, other)) continue;
    const kind =
      self.assigneeId && self.assigneeId === other.assigneeId
        ? "double_book"
        : "overlap";
    warnings.push({
      jobId: self.id,
      otherJobId: other.id,
      kind,
      message: `${kind === "double_book" ? "Double-book" : "Overlap"}: ${self.title} ↔ ${other.title}`,
    });
  }
  return warnings;
}

export function buildLanes(
  jobs: AgentJob[],
  crews: AgentCrew[],
  techs: AgentTech[],
  date: string,
): AgentLane[] {
  const dayJobs = jobs
    .filter((job) => job.date === date)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.startTime.localeCompare(b.startTime) ||
        a.id.localeCompare(b.id),
    );

  const crewMemberIds = new Set(crews.flatMap((crew) => crew.memberIds));
  const soloTechs = techs.filter(
    (tech) =>
      tech.status === "active" &&
      !crewMemberIds.has(tech.id) &&
      (tech.roleId === "crew_standard" ||
        tech.roleId === "crew_chief" ||
        tech.roleId === "crew_limited" ||
        tech.roleId === "manager"),
  );

  const claimed = new Set<string>();
  const lanes: AgentLane[] = [];

  const unassigned = dayJobs.filter((job) => !job.crewId && !job.assigneeId);
  unassigned.forEach((job) => claimed.add(job.id));
  lanes.push({
    id: "unassigned",
    kind: "unassigned",
    label: "Unassigned",
    jobIds: unassigned.map((job) => job.id),
    jobs: unassigned,
  });

  for (const crew of crews) {
    const laneJobs = dayJobs.filter(
      (job) => job.crewId === crew.id && !claimed.has(job.id),
    );
    laneJobs.forEach((job) => claimed.add(job.id));
    lanes.push({
      id: crew.id,
      kind: "crew",
      label: crew.name,
      jobIds: laneJobs.map((job) => job.id),
      jobs: laneJobs,
    });
  }

  for (const tech of soloTechs) {
    const laneJobs = dayJobs.filter(
      (job) =>
        !job.crewId && job.assigneeId === tech.id && !claimed.has(job.id),
    );
    laneJobs.forEach((job) => claimed.add(job.id));
    if (!laneJobs.length) continue;
    lanes.push({
      id: tech.id,
      kind: "solo",
      label: tech.fullName,
      jobIds: laneJobs.map((job) => job.id),
      jobs: laneJobs,
    });
  }

  // Orphan assigned jobs (tech not in solo list) still surface.
  const leftovers = dayJobs.filter((job) => !claimed.has(job.id));
  if (leftovers.length) {
    lanes.push({
      id: "other",
      kind: "solo",
      label: "Other assigned",
      jobIds: leftovers.map((job) => job.id),
      jobs: leftovers,
    });
  }

  return lanes;
}

export function applyAssign(
  job: AgentJob,
  opts: {
    date: string;
    mode: AssignMode;
    crewId?: string | null;
    assigneeId?: string | null;
  },
): AgentJob {
  const now = new Date().toISOString();
  let crewId = job.crewId;
  let assigneeId = job.assigneeId;
  if (opts.mode === "unassign") {
    crewId = null;
    assigneeId = null;
  } else if (opts.mode === "solo") {
    crewId = null;
    assigneeId = opts.assigneeId ?? null;
  } else {
    crewId = opts.crewId ?? null;
    assigneeId =
      opts.assigneeId !== undefined ? opts.assigneeId ?? null : job.assigneeId;
  }
  return {
    ...job,
    date: opts.date,
    crewId,
    assigneeId,
    status: "scheduled",
    onDemand: false,
    updatedAt: now,
    internalNotes: job.internalNotes.includes("via Becca")
      ? job.internalNotes
      : `${job.internalNotes ? `${job.internalNotes} · ` : ""}Assigned via Becca agent API`,
  };
}

export function applyStatus(job: AgentJob, status: AgentJobStatus): AgentJob {
  const now = new Date().toISOString();
  const next: AgentJob = {
    ...job,
    status,
    updatedAt: now,
  };
  if (status === "scheduled" || status === "en_route") {
    return next;
  }
  return next;
}

export function toBoard(
  date: string,
  mode: "live" | "demo",
  org: AgentBoard["org"],
  jobs: AgentJob[],
  crews: AgentCrew[],
  techs: AgentTech[],
): AgentBoard {
  const dayJobs = jobs.filter((job) => job.date === date);
  return {
    date,
    mode,
    org,
    lanes: buildLanes(jobs, crews, techs, date),
    jobs: dayJobs,
    crews,
    techs,
  };
}
