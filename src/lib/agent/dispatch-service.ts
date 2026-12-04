import {
  applyAssign,
  applyStatus,
  previewAssignConflicts,
  toBoard,
} from "@/lib/agent/board-ops";
import { DEMO_API_KEY, isDemoKey } from "@/lib/agent/crypto";
import {
  DEMO_CREWS,
  DEMO_ORG,
  DEMO_TECHS,
  demoGetJob,
  demoHasKey,
  demoListJobs,
  demoUpsertJob,
  isAgentStatus,
} from "@/lib/agent/demo-store";
import { createAgentRpcClient } from "@/lib/agent/supabase-anon";
import type {
  AgentBoard,
  AgentConflict,
  AgentCrew,
  AgentJob,
  AgentJobStatus,
  AgentTech,
  AssignMode,
  AssignRequest,
  StatusRequest,
} from "@/lib/agent/types";
import {
  crewFromRow,
  jobFromRow,
  memberFromRow,
} from "@/lib/workspace/mappers";

export type AgentAuth =
  | { ok: true; mode: "demo"; apiKey: string }
  | { ok: true; mode: "live"; apiKey: string; orgId: string }
  | { ok: false; status: number; error: string };

function mapJobRow(row: Record<string, unknown>): AgentJob {
  const job = jobFromRow(row);
  return {
    id: job.id,
    title: job.title,
    service: job.service,
    status: job.status,
    priority: job.priority,
    date: job.date,
    startTime: job.startTime,
    durationMinutes: job.durationMinutes,
    crewId: job.crewId,
    assigneeId: job.assigneeId,
    address: job.address,
    customerId: job.customerId,
    siteId: job.siteId,
    onDemand: job.onDemand,
    sortOrder: job.sortOrder,
    internalNotes: job.internalNotes,
    updatedAt: job.updatedAt,
  };
}

function mapCrewRow(row: Record<string, unknown>): AgentCrew {
  const crew = crewFromRow(row);
  return {
    id: crew.id,
    name: crew.name,
    color: crew.color,
    memberIds: crew.memberIds,
    workStart: crew.workStart,
    workEnd: crew.workEnd,
  };
}

function mapTechRow(row: Record<string, unknown>): AgentTech {
  const member = memberFromRow(row);
  return {
    id: member.id,
    fullName: member.fullName,
    roleId: member.roleId,
    status: member.status,
    crewIds: member.crewIds,
  };
}

export async function authenticateAgent(
  apiKey: string | null,
): Promise<AgentAuth> {
  if (!apiKey) {
    return { ok: false, status: 401, error: "Missing Bearer token" };
  }

  if (isDemoKey(apiKey) || demoHasKey(apiKey)) {
    return { ok: true, mode: "demo", apiKey };
  }

  const sb = createAgentRpcClient();
  if (!sb) {
    return {
      ok: false,
      status: 401,
      error: `Unknown key. Use demo key ${DEMO_API_KEY} or connect Becca in Integrations.`,
    };
  }

  const { data, error } = await sb.rpc("agent_auth_org", { p_key: apiKey });
  if (error) {
    // Migration not applied yet — fall through with clear message if not demo.
    return {
      ok: false,
      status: 401,
      error:
        error.message.includes("Could not find the function") ||
        error.code === "PGRST202"
          ? `Live agent RPCs not migrated yet. Use demo key ${DEMO_API_KEY}.`
          : "Invalid or revoked agent API key",
    };
  }
  if (!data) {
    return { ok: false, status: 401, error: "Invalid or revoked agent API key" };
  }

  return { ok: true, mode: "live", apiKey, orgId: String(data) };
}

async function loadLiveBoard(
  apiKey: string,
  date: string,
): Promise<AgentBoard> {
  const sb = createAgentRpcClient();
  if (!sb) throw new Error("Supabase not configured");

  const [orgRes, jobsRes, crewsRes, membersRes] = await Promise.all([
    sb.rpc("agent_org_meta", { p_key: apiKey }),
    sb.rpc("agent_jobs_for_date", { p_key: apiKey, p_date: date }),
    sb.rpc("agent_list_crews", { p_key: apiKey }),
    sb.rpc("agent_list_members", { p_key: apiKey }),
  ]);

  for (const res of [orgRes, jobsRes, crewsRes, membersRes]) {
    if (res.error) throw new Error(res.error.message);
  }

  const orgRow = Array.isArray(orgRes.data) ? orgRes.data[0] : orgRes.data;
  const org = {
    id: String((orgRow as { id: string }).id),
    name: String((orgRow as { name: string }).name ?? "Organization"),
    slug: String((orgRow as { slug: string }).slug ?? ""),
  };

  const jobs = ((jobsRes.data as Record<string, unknown>[]) ?? []).map(mapJobRow);
  const crews = ((crewsRes.data as Record<string, unknown>[]) ?? []).map(
    mapCrewRow,
  );
  const techs = ((membersRes.data as Record<string, unknown>[]) ?? []).map(
    mapTechRow,
  );

  return toBoard(date, "live", org, jobs, crews, techs);
}

function loadDemoBoard(date: string): AgentBoard {
  return toBoard(
    date,
    "demo",
    DEMO_ORG,
    demoListJobs(),
    DEMO_CREWS,
    DEMO_TECHS,
  );
}

export async function getDispatchBoard(
  auth: Extract<AgentAuth, { ok: true }>,
  date: string,
): Promise<AgentBoard> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw Object.assign(new Error("date must be YYYY-MM-DD"), { status: 400 });
  }
  if (auth.mode === "demo") return loadDemoBoard(date);
  return loadLiveBoard(auth.apiKey, date);
}

export async function assignDispatchJob(
  auth: Extract<AgentAuth, { ok: true }>,
  body: AssignRequest,
): Promise<{ job: AgentJob; conflicts: AgentConflict[]; boardDate: string }> {
  const mode: AssignMode = body.mode;
  if (mode !== "crew" && mode !== "solo" && mode !== "unassign") {
    throw Object.assign(new Error("mode must be crew|solo|unassign"), {
      status: 400,
    });
  }
  if (!body.jobId) {
    throw Object.assign(new Error("jobId is required"), { status: 400 });
  }

  if (auth.mode === "demo") {
    const existing = demoGetJob(body.jobId);
    if (!existing) {
      throw Object.assign(new Error("job_not_found"), { status: 404 });
    }
    const date = body.date || existing.date;
    const target = {
      crewId: mode === "crew" ? body.crewId ?? null : null,
      assigneeId:
        mode === "unassign"
          ? null
          : mode === "solo"
            ? body.assigneeId ?? null
            : body.assigneeId !== undefined
              ? body.assigneeId ?? null
              : existing.assigneeId,
    };
    if (mode === "crew" && !target.crewId) {
      throw Object.assign(new Error("crewId required for mode=crew"), {
        status: 400,
      });
    }
    if (mode === "solo" && !target.assigneeId) {
      throw Object.assign(new Error("assigneeId required for mode=solo"), {
        status: 400,
      });
    }
    const dayJobs = demoListJobs(date);
    const conflicts = previewAssignConflicts(dayJobs, body.jobId, target);
    if (conflicts.length && !body.force) {
      throw Object.assign(
        new Error("conflicts_detected"),
        { status: 409, conflicts },
      );
    }
    const next = applyAssign(existing, {
      date,
      mode,
      crewId: target.crewId,
      assigneeId: target.assigneeId,
    });
    demoUpsertJob(next);
    return { job: next, conflicts, boardDate: date };
  }

  const sb = createAgentRpcClient();
  if (!sb) throw new Error("Supabase not configured");

  const boardDate = body.date;
  const jobsRes = await sb.rpc("agent_jobs_for_date", {
    p_key: auth.apiKey,
    p_date: boardDate || new Date().toISOString().slice(0, 10),
  });
  if (jobsRes.error) throw new Error(jobsRes.error.message);
  const jobs = ((jobsRes.data as Record<string, unknown>[]) ?? []).map(mapJobRow);
  const existing = jobs.find((job) => job.id === body.jobId);
  if (!existing) {
    // Job may be on another date — try patch date from body after fetch all via date param.
    throw Object.assign(new Error("job_not_found"), { status: 404 });
  }
  const date = body.date || existing.date;
  const target = {
    crewId: mode === "crew" ? body.crewId ?? null : null,
    assigneeId:
      mode === "unassign"
        ? null
        : mode === "solo"
          ? body.assigneeId ?? null
          : body.assigneeId !== undefined
            ? body.assigneeId ?? null
            : existing.assigneeId,
  };
  if (mode === "crew" && !target.crewId) {
    throw Object.assign(new Error("crewId required for mode=crew"), {
      status: 400,
    });
  }
  if (mode === "solo" && !target.assigneeId) {
    throw Object.assign(new Error("assigneeId required for mode=solo"), {
      status: 400,
    });
  }

  const dayJobs =
    date === existing.date
      ? jobs
      : (
          (
            await sb.rpc("agent_jobs_for_date", {
              p_key: auth.apiKey,
              p_date: date,
            })
          ).data as Record<string, unknown>[] | null
        )?.map(mapJobRow) ?? [];

  const conflicts = previewAssignConflicts(
    dayJobs.length ? dayJobs : jobs,
    body.jobId,
    target,
  );
  if (conflicts.length && !body.force) {
    throw Object.assign(new Error("conflicts_detected"), {
      status: 409,
      conflicts,
    });
  }

  const note = existing.internalNotes.includes("via Becca")
    ? existing.internalNotes
    : `${existing.internalNotes ? `${existing.internalNotes} · ` : ""}Assigned via Becca agent API`;

  const { data, error } = await sb.rpc("agent_patch_job", {
    p_key: auth.apiKey,
    p_job_id: body.jobId,
    p_crew_id: mode === "crew" ? target.crewId : null,
    p_assignee_id: mode === "unassign" ? null : target.assigneeId,
    p_clear_crew: mode !== "crew",
    p_clear_assignee: mode === "unassign",
    p_date: date,
    p_status: "scheduled",
    p_on_demand: false,
    p_internal_notes: note,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    job: mapJobRow(row as Record<string, unknown>),
    conflicts,
    boardDate: date,
  };
}

export async function setDispatchStatus(
  auth: Extract<AgentAuth, { ok: true }>,
  body: StatusRequest,
): Promise<{ job: AgentJob }> {
  if (!body.jobId) {
    throw Object.assign(new Error("jobId is required"), { status: 400 });
  }
  if (!isAgentStatus(body.status)) {
    throw Object.assign(new Error("invalid status"), { status: 400 });
  }

  if (auth.mode === "demo") {
    const existing = demoGetJob(body.jobId);
    if (!existing) {
      throw Object.assign(new Error("job_not_found"), { status: 404 });
    }
    const next = applyStatus(existing, body.status);
    demoUpsertJob(next);
    return { job: next };
  }

  const sb = createAgentRpcClient();
  if (!sb) throw new Error("Supabase not configured");

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    p_key: auth.apiKey,
    p_job_id: body.jobId,
    p_status: body.status as AgentJobStatus,
  };
  if (body.status === "in_progress") {
    patch.p_started_at = now;
    patch.p_paused_at = null;
  } else if (body.status === "paused") {
    patch.p_paused_at = now;
  } else if (body.status === "done") {
    patch.p_completed_at = now;
  }

  const { data, error } = await sb.rpc("agent_patch_job", patch);
  if (error) {
    if (error.message.includes("job_not_found")) {
      throw Object.assign(new Error("job_not_found"), { status: 404 });
    }
    throw new Error(error.message);
  }
  const row = Array.isArray(data) ? data[0] : data;
  return { job: mapJobRow(row as Record<string, unknown>) };
}
