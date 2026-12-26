import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  completeVisit,
  dispatchJobs,
  emptyJob,
  getJob,
  pauseVisit,
  setJobStatus,
  startVisit,
  upsertJob,
} from "./schedule.ts";
import {
  approveAllSubmitted,
  getTimesheetsSnapshot,
  getTimesheetsSyncError,
  lockApprovedInPeriod,
  setTimesheetRemoteForTests,
  submitTimesheet,
  type TimesheetEntry,
  type TimesheetStatus,
} from "./timesheets.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const FOUR_HOURS = 14_400_000;
const THREE_HOURS = 10_800_000;
const FIVE_HOURS = 18_000_000;

function dbReady(): boolean {
  const result = spawnSync(
    "sudo",
    ["-u", "postgres", "psql", "-d", "proflow_mig", "-tAc", "select 1"],
    { encoding: "utf8" },
  );
  return result.status === 0 && result.stdout.trim() === "1";
}

const ready = dbReady();

function sqlLiteral(value: string | number | null | undefined): string {
  if (value == null) return "null";
  if (typeof value === "number") return String(value);
  if (value.includes("$q$")) throw new Error("unsafe SQL value");
  return `$q$${value}$q$`;
}

function runSql(sql: string): string {
  const result = spawnSync(
    "sudo",
    [
      "-u",
      "postgres",
      "psql",
      "-d",
      "proflow_mig",
      "-v",
      "ON_ERROR_STOP=1",
      "-tA",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "psql failed");
  }
  return result.stdout.trim();
}

type Shop = {
  orgId: string;
  officeUser: string;
  alUser: string;
  boUser: string;
  alId: string;
  boId: string;
  jobId: string;
  secondJobId: string;
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
let shop: Shop | null = null;
let online = true;
let loadAllCalls = 0;

function installDom() {
  browserWindow = new Window({ url: "http://localhost/" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
}

async function waitFor(check: () => boolean, label: string) {
  const start = Date.now();
  while (Date.now() - start < 12000) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(label);
}

function clearLocalTimesheets() {
  const orgId = shop?.orgId;
  window.localStorage.removeItem("proflow.timesheets.v1");
  window.localStorage.removeItem("proflow.timesheets.pending.v1");
  if (orgId) {
    window.localStorage.removeItem(`proflow.timesheets.v1:${orgId}`);
    window.localStorage.removeItem(`proflow.timesheets.pending.v1:${orgId}`);
  }
}

function member(id: string, name: string, userId: string) {
  return {
    id,
    fullName: name,
    payType: "hourly",
    payRateCents: 4000,
    authUserId: userId,
    status: "active",
  } as never;
}

function setRole(role: "office" | "tech", userId: string) {
  if (!shop) return;
  setWorkspaceStateForTests({
    ready: true,
    orgId: shop.orgId,
    userId,
    membershipRole: role,
    jobs: getWorkspaceJobs(),
    members: [
      member(shop.alId, "Al", shop.alUser),
      member(shop.boId, "Bo", shop.boUser),
    ],
  });
}

function getWorkspaceJobs() {
  const first = shop ? getJob(shop.jobId) : undefined;
  const second = shop ? getJob(shop.secondJobId) : undefined;
  return [first, second].filter(Boolean);
}

function syncJob(jobId: string) {
  if (!shop) throw new Error("shop missing");
  const job = getJob(jobId);
  if (!job) throw new Error(`job ${jobId} missing`);
  runSql(`
    insert into public.jobs (
      id, organization_id, title, date, status, assignee_id,
      current_visit_index, visits, on_site_accumulated_ms, started_at, paused_at, completed_at
    ) values (
      ${sqlLiteral(job.id)}, ${sqlLiteral(shop.orgId)}::uuid, ${sqlLiteral(job.title)},
      ${sqlLiteral(job.date)}::date, ${sqlLiteral(job.status)}, ${sqlLiteral(job.assigneeId)},
      ${job.currentVisitIndex || 1}, ${sqlLiteral(JSON.stringify(job.visits ?? []))}::jsonb,
      ${Math.max(0, Math.round(job.onSiteAccumulatedMs || 0))},
      ${sqlLiteral(job.startedAt)}, ${sqlLiteral(job.pausedAt)}, ${sqlLiteral(job.completedAt)}
    )
    on conflict (id) do update set
      status = excluded.status,
      assignee_id = excluded.assignee_id,
      current_visit_index = excluded.current_visit_index,
      visits = excluded.visits,
      on_site_accumulated_ms = excluded.on_site_accumulated_ms,
      started_at = excluded.started_at,
      paused_at = excluded.paused_at,
      completed_at = excluded.completed_at;
  `);
}

function actAsSql(userId: string): string {
  return `
    select set_config('request.jwt.claims',
      json_build_object('sub', ${sqlLiteral(userId)}, 'role', 'authenticated', 'aal', 'aal1')::text, false);
    select set_config('request.jwt.claim.sub', ${sqlLiteral(userId)}, false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `;
}

function rowFromDb(raw: Record<string, unknown>): TimesheetEntry {
  return {
    id: String(raw.id),
    memberId: (raw.member_id as string | null) ?? null,
    jobId: (raw.job_id as string | null) ?? null,
    visitIndex: raw.visit_index == null ? null : Number(raw.visit_index),
    workDate: String(raw.work_date),
    startedAt: (raw.started_at as string | null) ?? null,
    endedAt: (raw.ended_at as string | null) ?? null,
    durationMs: Number(raw.duration_ms),
    hours: Number(raw.hours),
    source: raw.source === "manual" ? "manual" : "visit",
    status: raw.status as TimesheetStatus,
    notes: String(raw.notes ?? ""),
    costRateCents:
      raw.cost_rate_cents == null ? null : Number(raw.cost_rate_cents),
    billRateCents:
      raw.bill_rate_cents == null ? null : Number(raw.bill_rate_cents),
    createdAt: String(raw.created_at),
    updatedAt: String(raw.updated_at),
  };
}

function loadRows(where: string): TimesheetEntry[] {
  const raw = runSql(
    `select coalesce(json_agg(t), '[]'::json) from public.timesheet_entries t where ${where};`,
  );
  const parsed = JSON.parse(raw || "[]") as Record<string, unknown>[];
  return parsed.map(rowFromDb);
}

function dbRows(jobId: string): TimesheetEntry[] {
  if (!shop) return [];
  return loadRows(
    `organization_id = ${sqlLiteral(shop.orgId)}::uuid and job_id = ${sqlLiteral(jobId)}`,
  );
}

function installRemote() {
  setTimesheetRemoteForTests({
    async loadAll() {
      loadAllCalls += 1;
      if (!shop) return [];
      return loadRows(`organization_id = ${sqlLiteral(shop.orgId)}::uuid`);
    },
    async loadVisit(jobId, visitIndex) {
      if (!shop) return [];
      return loadRows(
        `organization_id = ${sqlLiteral(shop.orgId)}::uuid and job_id = ${sqlLiteral(jobId)} and coalesce(visit_index, 1) = ${visitIndex}`,
      );
    },
    async saveDraft(entry) {
      if (!online) throw new Error("Timesheet hours could not be saved");
      if (!shop || !entry.jobId) throw new Error("Timesheet row is missing a job");
      syncJob(entry.jobId);
      const role = (
        await import("./workspace/store.ts")
      ).getWorkspaceState().membershipRole;
      if (role === "tech") {
        const userId =
          entry.memberId === shop.boId ? shop.boUser : shop.alUser;
        const payload = JSON.stringify([
          {
            id: entry.id,
            member_id: entry.memberId,
            job_id: entry.jobId,
            visit_index: entry.visitIndex,
            work_date: entry.workDate,
            started_at: entry.startedAt,
            ended_at: entry.endedAt,
            duration_ms: entry.durationMs,
            hours: entry.hours,
            source: entry.source,
            status: "draft",
            notes: entry.notes,
            created_at: entry.createdAt,
          },
        ]);
        const result = runSql(`
          ${actAsSql(userId)}
          select public.save_tech_timesheet_entries(${sqlLiteral(shop.orgId)}::uuid, ${sqlLiteral(payload)}::jsonb);
        `)
          .split("\n")
          .filter(Boolean)
          .at(-1)!;
        const refused = JSON.parse(result).refused as { id?: string; reason?: string }[];
        const hit = refused.find((item) => item.id === entry.id);
        if (hit) throw new Error(hit.reason || "This timesheet row was not saved");
        return;
      }
      runSql(`
        insert into public.timesheet_entries (
          id, organization_id, member_id, job_id, visit_index, work_date, started_at,
          ended_at, duration_ms, hours, source, status, notes, cost_rate_cents,
          bill_rate_cents, created_at, updated_at
        ) values (
          ${sqlLiteral(entry.id)}, ${sqlLiteral(shop.orgId)}::uuid, ${sqlLiteral(entry.memberId)},
          ${sqlLiteral(entry.jobId)}, ${entry.visitIndex ?? 1}, ${sqlLiteral(entry.workDate)}::date,
          ${sqlLiteral(entry.startedAt)}, ${sqlLiteral(entry.endedAt)}, ${entry.durationMs},
          ${entry.hours}, ${sqlLiteral(entry.source)}, 'draft', ${sqlLiteral(entry.notes)},
          ${sqlLiteral(entry.costRateCents)}, ${sqlLiteral(entry.billRateCents)},
          ${sqlLiteral(entry.createdAt)}, ${sqlLiteral(entry.updatedAt)}
        )
        on conflict (id) do update set
          job_id = excluded.job_id,
          visit_index = excluded.visit_index,
          work_date = excluded.work_date,
          started_at = excluded.started_at,
          ended_at = excluded.ended_at,
          duration_ms = excluded.duration_ms,
          hours = excluded.hours,
          notes = excluded.notes,
          updated_at = excluded.updated_at
        where public.timesheet_entries.organization_id = excluded.organization_id
          and public.timesheet_entries.status = 'draft'
          and public.timesheet_entries.member_id is not distinct from excluded.member_id;
      `);
    },
    async setStatus(id, status) {
      if (!shop) throw new Error("shop missing");
      const row = loadRows(`id = ${sqlLiteral(id)}`)[0];
      if (row?.jobId) syncJob(row.jobId);
      const state = (await import("./workspace/store.ts")).getWorkspaceState();
      const userId =
        state.membershipRole === "tech"
          ? state.userId || shop.alUser
          : shop.officeUser;
      runSql(`
        ${actAsSql(userId)}
        select public.set_timesheet_entry_status(${sqlLiteral(shop.orgId)}::uuid, ${sqlLiteral(id)}, ${sqlLiteral(status)});
      `);
    },
    async reopen(id) {
      if (!shop) return;
      runSql(`
        ${actAsSql(shop.officeUser)}
        select public.reopen_timesheet_entry(${sqlLiteral(shop.orgId)}::uuid, ${sqlLiteral(id)});
      `);
    },
    async remove(id) {
      if (!shop) return;
      runSql(
        `delete from public.timesheet_entries where id = ${sqlLiteral(id)} and organization_id = ${sqlLiteral(shop.orgId)}::uuid;`,
      );
    },
  });
}

function seedShop(): Shop {
  const next: Shop = {
    orgId: randomUUID(),
    officeUser: randomUUID(),
    alUser: randomUUID(),
    boUser: randomUUID(),
    alId: `al-${randomUUID()}`,
    boId: `bo-${randomUUID()}`,
    jobId: `job-${randomUUID()}`,
    secondJobId: `job-${randomUUID()}`,
  };
  const slug = `ts-${next.orgId.slice(0, 8)}`;
  runSql(`
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values
      (${sqlLiteral(next.officeUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-office@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (${sqlLiteral(next.alUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-al@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (${sqlLiteral(next.boUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-bo@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
    insert into public.organizations (id, name, slug)
    values (${sqlLiteral(next.orgId)}::uuid, 'Timesheet Shop', ${sqlLiteral(slug)});
    insert into public.organization_members (organization_id, user_id, role)
    values
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.officeUser)}::uuid, 'office'),
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.alUser)}::uuid, 'tech'),
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.boUser)}::uuid, 'tech');
    insert into public.team_members (id, organization_id, full_name, pay_type, pay_rate_cents, auth_user_id)
    values
      (${sqlLiteral(next.alId)}, ${sqlLiteral(next.orgId)}::uuid, 'Al', 'hourly', 4000, ${sqlLiteral(next.alUser)}::uuid),
      (${sqlLiteral(next.boId)}, ${sqlLiteral(next.orgId)}::uuid, 'Bo', 'hourly', 4000, ${sqlLiteral(next.boUser)}::uuid);
  `);
  return next;
}

function openJob(jobId: string, assigneeId: string) {
  upsertJob(
    emptyJob({
      id: jobId,
      title: "Visit",
      kind: "job",
      assigneeId,
      status: "scheduled",
      date: "2026-12-02",
    }),
    { skipFlow: true },
  );
}

async function finishAt(jobId: string, durationMs: number) {
  startVisit(jobId);
  await waitFor(() => getJob(jobId)?.status === "in_progress", "Start did not begin the visit");
  const job = getJob(jobId)!;
  upsertJob(
    {
      ...job,
      startedAt: new Date(Date.now() - durationMs).toISOString(),
      onSiteAccumulatedMs: 0,
    },
    { skipFlow: true },
  );
  completeVisit(jobId);
}

describe("timesheet screen functions against Postgres", { skip: !ready }, () => {
  beforeEach(() => {
    installDom();
    resetWorkspaceSessionForTests();
    online = true;
    loadAllCalls = 0;
    shop = seedShop();
    setWorkspaceStateForTests({
      ready: true,
      orgId: shop.orgId,
      userId: shop.alUser,
      membershipRole: "tech",
      jobs: [],
      members: [
        member(shop.alId, "Al", shop.alUser),
        member(shop.boId, "Bo", shop.boUser),
      ],
    });
    openJob(shop.jobId, shop.alId);
    openJob(shop.secondJobId, shop.alId);
    syncJob(shop.jobId);
    syncJob(shop.secondJobId);
    installRemote();
    clearLocalTimesheets();
  });

  afterEach(async () => {
    setTimesheetRemoteForTests(null);
    if (shop) {
      runSql(`delete from public.organizations where id = ${sqlLiteral(shop.orgId)}::uuid;`);
      runSql(`
        delete from auth.users where id in (
          ${sqlLiteral(shop.officeUser)}::uuid,
          ${sqlLiteral(shop.alUser)}::uuid,
          ${sqlLiteral(shop.boUser)}::uuid
        );
      `);
    }
    shop = null;
    resetWorkspaceSessionForTests();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("submits 4h after a failed save once the connection is back", async () => {
    online = false;
    await finishAt(shop!.jobId, FOUR_HOURS);
    await waitFor(
      () =>
        getTimesheetsSnapshot().entries.some(
          (entry) => entry.jobId === shop!.jobId && entry.durationMs >= FOUR_HOURS - 5_000,
        ),
      "Complete did not keep the 4h draft",
    );
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Failed timesheet save did not report an error",
    );
    const draft = getTimesheetsSnapshot().entries.find(
      (entry) => entry.jobId === shop!.jobId,
    )!;
    assert.equal(await submitTimesheet(draft.id), false);
    assert.equal(
      getTimesheetsSnapshot().entries.find((entry) => entry.id === draft.id)?.status,
      "draft",
    );
    assert.equal(dbRows(shop!.jobId).length, 0);
    assert.ok(getTimesheetsSyncError());

    online = true;
    assert.equal(await submitTimesheet(draft.id), true);
    const saved = dbRows(shop!.jobId);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].status, "submitted");
    assert.ok(saved[0].durationMs >= FOUR_HOURS - 5_000);
    assert.equal(saved[0].hours, 4);
  });

  it("keeps Al at 3h and Bo at 2h when the office reassigns from an empty timesheet load", async () => {
    startVisit(shop!.jobId);
    const started = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...started,
        startedAt: new Date(Date.now() - THREE_HOURS).toISOString(),
        onSiteAccumulatedMs: 0,
      },
      { skipFlow: true },
    );
    pauseVisit(shop!.jobId);
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.alId && row.durationMs >= THREE_HOURS - 5_000),
      "Al's 3h row was not saved",
    );

    clearLocalTimesheets();
    setRole("office", shop!.officeUser);
    dispatchJobs([shop!.jobId], {
      date: "2026-12-02",
      mode: "solo",
      assigneeId: shop!.boId,
    });
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.boId),
      "Dispatch did not open Bo's row",
    );

    const paused = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...paused,
        status: "paused",
        assigneeId: shop!.boId,
        onSiteAccumulatedMs: FIVE_HOURS,
        pausedAt: new Date().toISOString(),
      },
      { skipFlow: true },
    );
    clearLocalTimesheets();
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    await waitFor(
      () => {
        const rows = dbRows(shop!.jobId);
        const al = rows.find((row) => row.memberId === shop!.alId);
        const bo = rows.find((row) => row.memberId === shop!.boId);
        return Boolean(al && bo && al.durationMs >= THREE_HOURS - 5_000 && bo.durationMs >= 7_200_000 - 5_000);
      },
      "Bo completing from an empty timesheet load did not save 3h and 2h",
    );
    const rows = dbRows(shop!.jobId);
    const al = rows.find((row) => row.memberId === shop!.alId)!;
    const bo = rows.find((row) => row.memberId === shop!.boId)!;
    assert.ok(al.durationMs >= THREE_HOURS - 5_000 && al.durationMs < THREE_HOURS + 60_000);
    assert.ok(bo.durationMs >= 7_200_000 - 5_000 && bo.durationMs < 7_200_000 + 60_000);
    assert.equal(al.hours, 3);
    assert.equal(bo.hours, 2);
  });

  it("splits the same way when the job Edit save changes the assignee", async () => {
    startVisit(shop!.jobId);
    const started = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...started,
        startedAt: new Date(Date.now() - THREE_HOURS).toISOString(),
        onSiteAccumulatedMs: 0,
      },
      { skipFlow: true },
    );
    pauseVisit(shop!.jobId);
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.alId),
      "Al's row was not saved",
    );
    clearLocalTimesheets();
    setRole("office", shop!.officeUser);
    const latest = getJob(shop!.jobId)!;
    upsertJob({ ...latest, assigneeId: shop!.boId, crewId: null });
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.boId),
      "Job edit did not split the visit",
    );
    const paused = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...paused,
        status: "paused",
        assigneeId: shop!.boId,
        onSiteAccumulatedMs: FIVE_HOURS,
        pausedAt: new Date().toISOString(),
      },
      { skipFlow: true },
    );
    clearLocalTimesheets();
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    await waitFor(() => {
      const rows = dbRows(shop!.jobId);
      return (
        rows.some((row) => row.memberId === shop!.alId && row.hours === 3) &&
        rows.some((row) => row.memberId === shop!.boId && row.hours === 2)
      );
    }, "Edit-page reassignment did not save 3h and 2h");
  });

  it("refreshes once before and once after bulk approve and bulk lock", async () => {
    setRole("office", shop!.officeUser);
    for (const jobId of [shop!.jobId, shop!.secondJobId]) {
      await finishAt(jobId, FOUR_HOURS);
      await waitFor(
        () => dbRows(jobId).some((row) => row.durationMs >= FOUR_HOURS - 5_000),
        "Complete did not save visit hours",
      );
      const row = dbRows(jobId)[0];
      assert.equal(await submitTimesheet(row.id), true);
    }
    clearLocalTimesheets();
    loadAllCalls = 0;
    const approved = await approveAllSubmitted();
    assert.equal(approved.ok, true);
    assert.equal(loadAllCalls, 2);
    assert.equal(dbRows(shop!.jobId)[0]?.status, "approved");
    assert.equal(dbRows(shop!.secondJobId)[0]?.status, "approved");

    clearLocalTimesheets();
    loadAllCalls = 0;
    const locked = await lockApprovedInPeriod({
      start: "2026-12-01",
      end: "2026-12-31",
      label: "December",
    });
    assert.equal(locked.ok, true);
    assert.equal(loadAllCalls, 2);
    assert.equal(dbRows(shop!.jobId)[0]?.status, "locked");
    assert.equal(dbRows(shop!.secondJobId)[0]?.status, "locked");
  });

  it("keeps recorded hours after a finished job is moved back to Scheduled and started again", async () => {
    await finishAt(shop!.jobId, FOUR_HOURS);
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.durationMs >= FOUR_HOURS - 5_000),
      "Complete did not save visit hours",
    );
    const recorded = dbRows(shop!.jobId)[0].durationMs;
    setJobStatus(shop!.jobId, "scheduled");
    startVisit(shop!.jobId);
    assert.ok((getJob(shop!.jobId)?.onSiteAccumulatedMs ?? 0) >= FOUR_HOURS - 5_000);
    await waitFor(
      () => (dbRows(shop!.jobId)[0]?.durationMs ?? 0) >= recorded,
      "Starting the visit again erased recorded hours",
    );
    assert.ok(dbRows(shop!.jobId)[0].durationMs >= recorded);
  });
});
