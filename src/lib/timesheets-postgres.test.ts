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
  ensureTimesheetsHydrated,
  getTimesheetsSnapshot,
  getTimesheetsSyncError,
  lockApprovedInPeriod,
  setTimesheetRemoteForTests,
  submitTimesheet,
  syncTimesheetFromJob,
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
const TWO_HOURS = 7_200_000;
const FIVE_HOURS = 18_000_000;
const SIX_HOURS = 21_600_000;
const SEVEN_HOURS = 25_200_000;

function psqlArgs(extra: string[]): string[] {
  const database = process.env.PGDATABASE || "proflow_mig";
  if (process.env.PGHOST || process.env.PGUSER || process.env.CI) {
    return ["psql", "-d", database, ...extra];
  }
  return ["sudo", "-u", "postgres", "psql", "-d", database, ...extra];
}

function dbReady(): boolean {
  const [command, ...args] = psqlArgs(["-tAc", "select 1"]);
  const result = spawnSync(command, args, { encoding: "utf8" });
  return result.status === 0 && result.stdout.trim() === "1";
}

const ready = dbReady();
if (process.env.CI && !ready) {
  throw new Error("Postgres timesheet tests must run in CI and were not skipped.");
}

function sqlLiteral(value: string | number | null | undefined): string {
  if (value == null) return "null";
  if (typeof value === "number") return String(value);
  if (value.includes("$q$")) throw new Error("unsafe SQL value");
  return `$q$${value}$q$`;
}

function runSql(sql: string): string {
  const [command, ...args] = psqlArgs([
    "-v",
    "ON_ERROR_STOP=1",
    "-tA",
    "-c",
    sql,
  ]);
  const result = spawnSync(command, args, { encoding: "utf8" });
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
  cyUser: string;
  alId: string;
  boId: string;
  cyId: string;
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
  const rows = shop
    ? dbRows(shop.jobId)
        .map((row) => `${row.memberId}:${row.hours}:${row.durationMs}`)
        .join(",")
    : "";
  const local = getTimesheetsSnapshot()
    .entries.filter((entry) => entry.jobId === shop?.jobId)
    .map((entry) => `${entry.memberId}:${entry.hours}:${entry.durationMs}`)
    .join(",");
  throw new Error(
    `${label} db[${rows}] local[${local}] err[${getTimesheetsSyncError() ?? ""}] pending[${window.localStorage.getItem(`proflow.timesheets.pending.v1:${shop?.orgId}`) ?? ""}] handoff[${window.localStorage.getItem(`proflow.timesheets.visit-pending.v1:${shop?.orgId}`) ?? ""}] cursor[${window.localStorage.getItem(`proflow.timesheets.visit-handoff.v1:${shop?.orgId}`) ?? ""}]`,
  );
}

function clearLocalTimesheets() {
  const orgId = shop?.orgId;
  window.localStorage.removeItem("proflow.timesheets.v1");
  window.localStorage.removeItem("proflow.timesheets.pending.v1");
  window.localStorage.removeItem("proflow.timesheets.visit-pending.v1");
  window.localStorage.removeItem("proflow.timesheets.visit-handoff.v1");
  if (orgId) {
    window.localStorage.removeItem(`proflow.timesheets.v1:${orgId}`);
    window.localStorage.removeItem(`proflow.timesheets.pending.v1:${orgId}`);
    window.localStorage.removeItem(`proflow.timesheets.visit-pending.v1:${orgId}`);
    window.localStorage.removeItem(`proflow.timesheets.visit-handoff.v1:${orgId}`);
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
      member(shop.cyId, "Cy", shop.cyUser),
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
      if (!online) throw new Error("Timesheet rows could not be read");
      if (!shop) return [];
      return loadRows(`organization_id = ${sqlLiteral(shop.orgId)}::uuid`);
    },
    async loadVisit(jobId, visitIndex) {
      if (!online) throw new Error("Timesheet rows could not be read");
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
          entry.memberId === shop.cyId
            ? shop.cyUser
            : entry.memberId === shop.boId
              ? shop.boUser
              : shop.alUser;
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
    async setStatuses(entries) {
      if (!shop || entries.length === 0) return;
      const status = entries[0]?.status;
      if (!status || entries.some((entry) => entry.status !== status)) {
        throw new Error("Timesheet status change failed");
      }
      for (const entry of entries) {
        const row = loadRows(`id = ${sqlLiteral(entry.id)}`)[0];
        if (row?.jobId) syncJob(row.jobId);
      }
      const ids = entries.map((entry) => sqlLiteral(entry.id)).join(", ");
      runSql(`
        ${actAsSql(shop.officeUser)}
        update public.timesheet_entries
        set status = ${sqlLiteral(status)}, updated_at = now()
        where organization_id = ${sqlLiteral(shop.orgId)}::uuid
          and id in (${ids});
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
    cyUser: randomUUID(),
    alId: `al-${randomUUID()}`,
    boId: `bo-${randomUUID()}`,
    cyId: `cy-${randomUUID()}`,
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
      (${sqlLiteral(next.boUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-bo@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (${sqlLiteral(next.cyUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-cy@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
    insert into public.organizations (id, name, slug)
    values (${sqlLiteral(next.orgId)}::uuid, 'Timesheet Shop', ${sqlLiteral(slug)});
    insert into public.organization_members (organization_id, user_id, role)
    values
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.officeUser)}::uuid, 'office'),
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.alUser)}::uuid, 'tech'),
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.boUser)}::uuid, 'tech'),
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.cyUser)}::uuid, 'tech');
    insert into public.team_members (id, organization_id, full_name, pay_type, pay_rate_cents, auth_user_id)
    values
      (${sqlLiteral(next.alId)}, ${sqlLiteral(next.orgId)}::uuid, 'Al', 'hourly', 4000, ${sqlLiteral(next.alUser)}::uuid),
      (${sqlLiteral(next.boId)}, ${sqlLiteral(next.orgId)}::uuid, 'Bo', 'hourly', 4000, ${sqlLiteral(next.boUser)}::uuid),
      (${sqlLiteral(next.cyId)}, ${sqlLiteral(next.orgId)}::uuid, 'Cy', 'hourly', 4000, ${sqlLiteral(next.cyUser)}::uuid);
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
        member(shop.cyId, "Cy", shop.cyUser),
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
          ${sqlLiteral(shop.boUser)}::uuid,
          ${sqlLiteral(shop.cyUser)}::uuid
        );
      `);
    }
    shop = null;
    resetWorkspaceSessionForTests();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("lets an office user update visits and keeps stretches an older copy left out", () => {
    const saved = [
      {
        index: 1,
        kind: "diagnose",
        status: "paused",
        stretches: [
          {
            id: "stretch-keep",
            memberId: shop!.alId,
            fromMs: 0,
            toMs: 3_600_000,
          },
        ],
      },
    ];
    runSql(`
      update public.jobs
      set visits = ${sqlLiteral(JSON.stringify(saved))}::jsonb
      where id = ${sqlLiteral(shop!.jobId)};
    `);
    const older = [{ index: 1, kind: "diagnose", status: "paused" }];
    // The billing policy reads support_sessions. This test database does not
    // grant that read, and the office update has to reach the stretch trigger.
    runSql(`grant select on public.support_sessions to authenticated;`);
    try {
      runSql(`
        ${actAsSql(shop!.officeUser)}
        set role authenticated;
        update public.jobs
        set visits = ${sqlLiteral(JSON.stringify(older))}::jsonb
        where id = ${sqlLiteral(shop!.jobId)};
        reset role;
      `);
    } finally {
      runSql(`reset role;`);
      runSql(`revoke select on public.support_sessions from authenticated;`);
    }
    const visits = JSON.parse(
      runSql(
        `select visits::text from public.jobs where id = ${sqlLiteral(shop!.jobId)};`,
      ),
    ) as Array<{ stretches?: Array<{ id: string }> }>;
    assert.equal(visits[0]?.stretches?.[0]?.id, "stretch-keep");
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
    const workDates = [
      dbRows(shop!.jobId)[0]?.workDate,
      dbRows(shop!.secondJobId)[0]?.workDate,
    ]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.slice(0, 10))
      .sort();
    assert.equal(workDates.length, 2);
    const locked = await lockApprovedInPeriod({
      start: workDates[0],
      end: workDates[workDates.length - 1],
      label: "Work dates",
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

  async function reconnectTimesheets() {
    online = true;
    await ensureTimesheetsHydrated();
  }

  function localVisitRows() {
    return getTimesheetsSnapshot().entries.filter(
      (entry) => entry.jobId === shop!.jobId,
    );
  }

  it("saves 4h after signal drops before complete and returns", async () => {
    startVisit(shop!.jobId);
    await waitFor(() => getJob(shop!.jobId)?.status === "in_progress", "Start did not begin the visit");
    online = false;
    const job = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...job,
        startedAt: new Date(Date.now() - FOUR_HOURS).toISOString(),
        onSiteAccumulatedMs: 0,
      },
      { skipFlow: true },
    );
    completeVisit(shop!.jobId);
    await waitFor(
      () =>
        localVisitRows().some((entry) => entry.durationMs >= FOUR_HOURS - 5_000),
      "Offline complete did not keep the 4h draft",
    );
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Offline complete did not report a sync error",
    );
    await reconnectTimesheets();
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.hours === 4),
      "Reconnect did not save 4h",
    );
  });

  it("saves 4h after a whole visit starts and completes with no signal", async () => {
    online = false;
    await finishAt(shop!.jobId, FOUR_HOURS);
    await waitFor(
      () =>
        localVisitRows().some((entry) => entry.durationMs >= FOUR_HOURS - 5_000),
      "Offline visit did not keep the 4h draft",
    );
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Offline visit did not report a sync error",
    );
    assert.equal(dbRows(shop!.jobId).length, 0);
    await reconnectTimesheets();
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.hours === 4),
      "Reconnect did not save the offline 4h visit",
    );
  });

  it("keeps Al at 3h and Bo at 2h when the office reassigns with no signal", async () => {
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
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.alId && row.hours === 3),
      "Al's 3h row was not saved",
    );

    online = false;
    clearLocalTimesheets();
    setRole("office", shop!.officeUser);
    dispatchJobs([shop!.jobId], {
      date: "2026-12-02",
      mode: "solo",
      assigneeId: shop!.boId,
    });
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Offline reassignment did not report a sync error",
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
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    await waitFor(
      () =>
        localVisitRows().some(
          (entry) => entry.memberId === shop!.boId && entry.durationMs >= TWO_HOURS - 5_000,
        ),
      "Offline complete did not keep Bo's 2h draft",
    );
    await reconnectTimesheets();
    await waitFor(() => {
      const rows = dbRows(shop!.jobId);
      return (
        rows.some((row) => row.memberId === shop!.alId && row.hours === 3) &&
        rows.some((row) => row.memberId === shop!.boId && row.hours === 2)
      );
    }, "Reconnect did not save 3h and 2h");
    const rows = dbRows(shop!.jobId);
    assert.equal(rows.find((row) => row.memberId === shop!.alId)?.hours, 3);
    assert.equal(rows.find((row) => row.memberId === shop!.boId)?.hours, 2);
    assert.equal(rows.some((row) => !row.memberId), false);
  });

  async function splitAfterClearingTech(
    label: string,
    clearTech: () => void,
    pauseFirst: boolean,
  ) {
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
    if (pauseFirst) pauseVisit(shop!.jobId);
    else await syncTimesheetFromJob(shop!.jobId);
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.alId && row.hours === 3),
      `${label}: Al's 3h row was not saved`,
    );

    setRole("office", shop!.officeUser);
    clearTech();
    await waitFor(
      () => getJob(shop!.jobId)?.assigneeId == null,
      `${label}: tech was not cleared`,
    );
    await waitFor(
      () =>
        dbRows(shop!.jobId).some(
          (row) => row.memberId === shop!.alId && row.hours === 3,
        ),
      `${label}: unassign dropped Al's hours`,
    );
    const nobodyAfterClear = dbRows(shop!.jobId).find((row) => !row.memberId);
    if (pauseFirst) {
      assert.equal(
        Boolean(nobodyAfterClear),
        false,
        `${label}: unassign created a row with no tech`,
      );
    } else if (nobodyAfterClear) {
      assert.ok(
        nobodyAfterClear.durationMs < 60_000,
        `${label}: unassigned time was given to a tech`,
      );
    }

    dispatchJobs([shop!.jobId], {
      date: "2026-12-02",
      mode: "solo",
      assigneeId: shop!.boId,
    });
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.boId),
      `${label}: Bo did not get a row`,
    );
    const current = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...current,
        status: current.status === "paused" ? "paused" : current.status,
        assigneeId: shop!.boId,
        onSiteAccumulatedMs: pauseFirst ? FIVE_HOURS : THREE_HOURS,
        startedAt: pauseFirst
          ? current.startedAt
          : new Date(Date.now() - TWO_HOURS).toISOString(),
        pausedAt: pauseFirst ? new Date().toISOString() : null,
      },
      { skipFlow: true },
    );
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    await waitFor(() => {
      const rows = dbRows(shop!.jobId);
      return (
        rows.some((row) => row.memberId === shop!.alId && row.hours === 3) &&
        rows.some((row) => row.memberId === shop!.boId && row.hours === 2)
      );
    }, `${label}: expected Al 3h and Bo 2h`);
    const nobody = dbRows(shop!.jobId).find((row) => !row.memberId);
    if (nobody) {
      assert.ok(
        nobody.durationMs < 60_000,
        `${label}: unassigned time was given to the next tech`,
      );
    }
    assert.equal(hoursFor(shop!.alId), 3, label);
    assert.equal(hoursFor(shop!.boId), 2, label);
  }

  it("keeps Al at 3h when a running visit is unassigned, then Bo works 2h", async () => {
    await splitAfterClearingTech(
      "running unassign",
      () =>
        dispatchJobs([shop!.jobId], {
          date: "2026-12-02",
          mode: "unassign",
        }),
      false,
    );
  });

  it("keeps Al at 3h when a paused visit is unassigned, then Bo works 2h", async () => {
    await splitAfterClearingTech(
      "paused unassign",
      () =>
        dispatchJobs([shop!.jobId], {
          date: "2026-12-02",
          mode: "unassign",
        }),
      true,
    );
  });

  it("keeps Al at 3h when a crew change clears the tech, then Bo works 2h", async () => {
    await splitAfterClearingTech(
      "crew change",
      () =>
        dispatchJobs([shop!.jobId], {
          date: "2026-12-02",
          mode: "crew",
          crewId: "crew-1",
          assigneeId: null,
        }),
      true,
    );
  });

  it("shows an error and changes nothing when bulk approve or lock has no connection", async () => {
    setRole("office", shop!.officeUser);
    for (const jobId of [shop!.jobId, shop!.secondJobId]) {
      await finishAt(jobId, FOUR_HOURS);
      await waitFor(
        () => dbRows(jobId).some((row) => row.durationMs >= FOUR_HOURS - 5_000),
        "Complete did not save visit hours",
      );
      assert.equal(await submitTimesheet(dbRows(jobId)[0].id), true);
    }
    await ensureTimesheetsHydrated();
    online = false;
    const approved = await approveAllSubmitted();
    assert.equal(approved.ok, false);
    assert.ok(!approved.ok && approved.reason);
    assert.equal(dbRows(shop!.jobId)[0]?.status, "submitted");
    assert.equal(dbRows(shop!.secondJobId)[0]?.status, "submitted");
    assert.equal(
      getTimesheetsSnapshot().entries.every((entry) => entry.status === "submitted"),
      true,
    );

    online = true;
    assert.equal((await approveAllSubmitted()).ok, true);
    await ensureTimesheetsHydrated();
    online = false;
    const locked = await lockApprovedInPeriod({
      start: "2026-12-01",
      end: "2026-12-31",
      label: "December",
    });
    assert.equal(locked.ok, false);
    assert.ok(!locked.ok && locked.reason);
    assert.equal(dbRows(shop!.jobId)[0]?.status, "approved");
    assert.equal(dbRows(shop!.secondJobId)[0]?.status, "approved");
    assert.equal(
      getTimesheetsSnapshot().entries.every((entry) => entry.status === "approved"),
      true,
    );
  });

  async function openTimesheetsTwice() {
    await ensureTimesheetsHydrated();
    await ensureTimesheetsHydrated();
  }

  function hoursFor(memberId: string): number | undefined {
    return dbRows(shop!.jobId).find((row) => row.memberId === memberId)?.hours;
  }

  async function expectHours(expected: Record<string, number>, label: string) {
    await waitFor(() => {
      const rows = dbRows(shop!.jobId);
      return Object.entries(expected).every(([memberId, hours]) =>
        rows.some((row) => row.memberId === memberId && row.hours === hours),
      );
    }, label);
    for (const [memberId, hours] of Object.entries(expected)) {
      assert.equal(hoursFor(memberId), hours, label);
    }
    assert.equal(
      dbRows(shop!.jobId).some((row) => !row.memberId),
      false,
      `${label}: a row was left under nobody`,
    );
    const before = dbRows(shop!.jobId)
      .map((row) => `${row.memberId}:${row.hours}:${row.durationMs}`)
      .sort()
      .join("|");
    await openTimesheetsTwice();
    const after = dbRows(shop!.jobId)
      .map((row) => `${row.memberId}:${row.hours}:${row.durationMs}`)
      .sort()
      .join("|");
    assert.equal(after, before, `${label}: opening Timesheets changed saved hours`);
  }

  async function setPausedClock(durationMs: number, assigneeId: string | null) {
    const job = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...job,
        status: "paused",
        assigneeId,
        onSiteAccumulatedMs: durationMs,
        pausedAt: new Date().toISOString(),
      },
      { skipFlow: true },
    );
  }

  async function handOff(
    assigneeId: string | null,
    outgoingMemberId: string,
    outgoingHours: number,
  ) {
    setRole("office", shop!.officeUser);
    dispatchJobs([shop!.jobId], {
      date: "2026-12-02",
      mode: assigneeId ? "solo" : "unassign",
      assigneeId,
    });
    await waitFor(
      () => getJob(shop!.jobId)?.assigneeId === assigneeId,
      "Assignee did not change",
    );
    await waitFor(
      () =>
        getTimesheetsSnapshot().entries.some(
          (entry) =>
            entry.jobId === shop!.jobId &&
            entry.memberId === outgoingMemberId &&
            entry.hours === outgoingHours,
        ),
      "Outgoing hours were not frozen",
    );
    if (online) {
      await waitFor(
        () => hoursFor(outgoingMemberId) === outgoingHours,
        "Outgoing hours were not saved",
      );
      await waitFor(
        () =>
          (window.localStorage.getItem(
            `proflow.timesheets.visit-pending.v1:${shop!.orgId}`,
          ) ?? "[]") === "[]",
        "Saved handoff was still waiting",
      );
    }
  }

  async function runAlBo(offline: boolean) {
    if (offline) online = false;
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await setPausedClock(THREE_HOURS, shop!.alId);
    pauseVisit(shop!.jobId);
    if (!offline) {
      await waitFor(
        () => hoursFor(shop!.alId) === 3,
        "Al's 3h row was not saved",
      );
    }
    await handOff(shop!.boId, shop!.alId, 3);
    await setPausedClock(FIVE_HOURS, shop!.boId);
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    if (offline) {
      setRole("office", shop!.officeUser);
      await reconnectTimesheets();
    }
    await expectHours(
      { [shop!.alId]: 3, [shop!.boId]: 2 },
      offline ? "offline Al 3 Bo 2" : "online Al 3 Bo 2",
    );
  }

  it("splits Al 3h and Bo 2h while online", async () => {
    await runAlBo(false);
  });

  it("splits Al 3h and Bo 2h after an offline visit reconnects", async () => {
    await runAlBo(true);
  });

  async function runReturnToAl(offline: boolean) {
    if (offline) online = false;
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await setPausedClock(THREE_HOURS, shop!.alId);
    pauseVisit(shop!.jobId);
    if (!offline) {
      await waitFor(
        () => hoursFor(shop!.alId) === 3,
        "Al's 3h row was not saved",
      );
    }
    await handOff(shop!.boId, shop!.alId, 3);
    await setPausedClock(FIVE_HOURS, shop!.boId);
    pauseVisit(shop!.jobId);
    await handOff(shop!.alId, shop!.boId, 2);
    await setPausedClock(SIX_HOURS, shop!.alId);
    setRole("tech", shop!.alUser);
    completeVisit(shop!.jobId);
    if (offline) {
      setRole("office", shop!.officeUser);
      await reconnectTimesheets();
    }
    await expectHours(
      { [shop!.alId]: 4, [shop!.boId]: 2 },
      offline ? "offline Al 4 Bo 2" : "online Al 4 Bo 2",
    );
  }

  it("adds Al's later hour after Bo while online", async () => {
    await runReturnToAl(false);
  });

  it("adds Al's later hour after Bo when the visit reconnects", async () => {
    await runReturnToAl(true);
  });

  async function runThreeTechs(offline: boolean) {
    if (offline) online = false;
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await setPausedClock(THREE_HOURS, shop!.alId);
    pauseVisit(shop!.jobId);
    if (!offline) {
      await waitFor(
        () => hoursFor(shop!.alId) === 3,
        "Al's 3h row was not saved",
      );
    }
    await handOff(shop!.boId, shop!.alId, 3);
    await setPausedClock(FIVE_HOURS, shop!.boId);
    pauseVisit(shop!.jobId);
    await handOff(shop!.cyId, shop!.boId, 2);
    await setPausedClock(SIX_HOURS, shop!.cyId);
    setRole("tech", shop!.cyUser);
    completeVisit(shop!.jobId);
    if (offline) {
      setRole("office", shop!.officeUser);
      await reconnectTimesheets();
    }
    await expectHours(
      { [shop!.alId]: 3, [shop!.boId]: 2, [shop!.cyId]: 1 },
      offline ? "offline Al 3 Bo 2 Cy 1" : "online Al 3 Bo 2 Cy 1",
    );
  }

  it("splits Al 3h, Bo 2h, and Cy 1h while online", async () => {
    await runThreeTechs(false);
  });

  it("splits Al 3h, Bo 2h, and Cy 1h after reconnect", async () => {
    await runThreeTechs(true);
  });

  async function runUnassign(offline: boolean) {
    if (offline) online = false;
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await setPausedClock(THREE_HOURS, shop!.alId);
    pauseVisit(shop!.jobId);
    if (!offline) {
      await waitFor(
        () => hoursFor(shop!.alId) === 3,
        "Al's 3h row was not saved",
      );
    }
    await handOff(null, shop!.alId, 3);
    await handOff(shop!.boId, shop!.alId, 3);
    await setPausedClock(FIVE_HOURS, shop!.boId);
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    if (offline) {
      setRole("office", shop!.officeUser);
      await reconnectTimesheets();
    }
    await expectHours(
      { [shop!.alId]: 3, [shop!.boId]: 2 },
      offline ? "offline unassign" : "online unassign",
    );
  }

  it("keeps Al 3h and Bo 2h across unassign while online", async () => {
    await runUnassign(false);
  });

  it("keeps Al 3h and Bo 2h across unassign after reconnect", async () => {
    await runUnassign(true);
  });

  async function runFreshOfficeComplete(offline: boolean) {
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await setPausedClock(THREE_HOURS, shop!.alId);
    pauseVisit(shop!.jobId);
    await waitFor(
      () => hoursFor(shop!.alId) === 3,
      "Al's 3h row was not saved",
    );
    await handOff(shop!.boId, shop!.alId, 3);
    await setPausedClock(FIVE_HOURS, shop!.boId);
    pauseVisit(shop!.jobId);
    await waitFor(
      () => hoursFor(shop!.boId) === 2,
      "Bo's 2h row was not saved",
    );
    clearLocalTimesheets();
    setRole("office", shop!.officeUser);
    if (offline) online = false;
    completeVisit(shop!.jobId);
    if (offline) await reconnectTimesheets();
    await expectHours(
      { [shop!.alId]: 3, [shop!.boId]: 2 },
      offline ? "offline fresh office complete" : "online fresh office complete",
    );
  }

  it("lets the office complete Bo's visit on a fresh device", async () => {
    await runFreshOfficeComplete(false);
  });

  it("lets the office complete Bo's visit on a fresh device after reconnect", async () => {
    await runFreshOfficeComplete(true);
  });

  async function runChangedDraft(offline: boolean) {
    await finishAt(shop!.jobId, FOUR_HOURS);
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.hours === 4),
      "Complete did not save 4h",
    );
    await waitFor(
      () =>
        (window.localStorage.getItem(`proflow.timesheets.pending.v1:${shop!.orgId}`) ?? "[]") === "[]",
      "Completed visit was still waiting to save",
    );
    const row = dbRows(shop!.jobId)[0];
    runSql(`
      update public.timesheet_entries
      set duration_ms = ${THREE_HOURS}, hours = 3, updated_at = now()
      where id = ${sqlLiteral(row.id)};
    `);
    clearLocalTimesheets();
    if (offline) {
      online = false;
      await ensureTimesheetsHydrated();
      assert.equal(dbRows(shop!.jobId)[0]?.hours, 3);
      online = true;
    }
    await openTimesheetsTwice();
    assert.equal(dbRows(shop!.jobId)[0]?.hours, 3);
    assert.equal(
      getTimesheetsSnapshot().entries.find((entry) => entry.id === row.id)?.hours,
      3,
    );
  }

  it("keeps hours changed on another device", async () => {
    await runChangedDraft(false);
  });

  it("keeps hours changed on another device after reconnect", async () => {
    await runChangedDraft(true);
  });

  function timesheetDeviceKeys() {
    const orgId = shop!.orgId;
    return [
      `proflow.timesheets.v1:${orgId}`,
      `proflow.timesheets.pending.v1:${orgId}`,
      `proflow.timesheets.visit-pending.v1:${orgId}`,
      `proflow.timesheets.visit-handoff.v1:${orgId}`,
    ];
  }

  function takeTimesheetDevice() {
    return timesheetDeviceKeys().map(
      (key) => [key, window.localStorage.getItem(key)] as const,
    );
  }

  function putTimesheetDevice(snapshot: ReadonlyArray<readonly [string, string | null]>) {
    clearLocalTimesheets();
    for (const [key, value] of snapshot) {
      if (value != null) window.localStorage.setItem(key, value);
    }
  }

  function assertClockAddsUp(clockMs: number, label: string) {
    const total = dbRows(shop!.jobId).reduce(
      (sum, row) => sum + row.durationMs,
      0,
    );
    assert.equal(total, clockMs, `${label}: hours do not add up to the visit clock`);
  }

  async function startAlVisit() {
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await setPausedClock(THREE_HOURS, shop!.alId);
    pauseVisit(shop!.jobId);
    await waitFor(
      () => hoursFor(shop!.alId) === 3,
      "Al's 3h row was not saved",
    );
  }

  it("keeps Al 3h, Bo 2h, and Cy 1h when another device hands Bo to Cy", async () => {
    await startAlVisit();
    await handOff(shop!.boId, shop!.alId, 3);
    const deviceA = takeTimesheetDevice();
    clearLocalTimesheets();
    await setPausedClock(FIVE_HOURS, shop!.boId);
    await handOff(shop!.cyId, shop!.boId, 2);
    putTimesheetDevice(deviceA);
    await setPausedClock(SIX_HOURS, shop!.cyId);
    setRole("tech", shop!.cyUser);
    completeVisit(shop!.jobId);
    await expectHours(
      { [shop!.alId]: 3, [shop!.boId]: 2, [shop!.cyId]: 1 },
      "two devices Al Bo Cy",
    );
    assertClockAddsUp(SIX_HOURS, "two devices Al Bo Cy");
  });

  it("keeps Al 3h, Bo 2h, and Cy 1h when device A finishes offline", async () => {
    await startAlVisit();
    await handOff(shop!.boId, shop!.alId, 3);
    const deviceA = takeTimesheetDevice();
    clearLocalTimesheets();
    await setPausedClock(FIVE_HOURS, shop!.boId);
    await handOff(shop!.cyId, shop!.boId, 2);
    putTimesheetDevice(deviceA);
    online = false;
    await setPausedClock(SIX_HOURS, shop!.cyId);
    setRole("tech", shop!.cyUser);
    completeVisit(shop!.jobId);
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Offline complete did not report a sync error",
    );
    setRole("office", shop!.officeUser);
    await reconnectTimesheets();
    await expectHours(
      { [shop!.alId]: 3, [shop!.boId]: 2, [shop!.cyId]: 1 },
      "two devices Al Bo Cy offline",
    );
    assertClockAddsUp(SIX_HOURS, "two devices Al Bo Cy offline");
  });

  it("adds Al's later hour when another device hands Bo back to Al", async () => {
    await startAlVisit();
    await handOff(shop!.boId, shop!.alId, 3);
    const deviceA = takeTimesheetDevice();
    clearLocalTimesheets();
    await setPausedClock(FIVE_HOURS, shop!.boId);
    await handOff(shop!.alId, shop!.boId, 2);
    putTimesheetDevice(deviceA);
    await setPausedClock(SIX_HOURS, shop!.alId);
    setRole("tech", shop!.alUser);
    completeVisit(shop!.jobId);
    await expectHours(
      { [shop!.alId]: 4, [shop!.boId]: 2 },
      "two devices return to Al",
    );
    assertClockAddsUp(SIX_HOURS, "two devices return to Al");
  });

  it("adds Al's later hour when device A finishes the return offline", async () => {
    await startAlVisit();
    await handOff(shop!.boId, shop!.alId, 3);
    const deviceA = takeTimesheetDevice();
    clearLocalTimesheets();
    await setPausedClock(FIVE_HOURS, shop!.boId);
    await handOff(shop!.alId, shop!.boId, 2);
    putTimesheetDevice(deviceA);
    online = false;
    await setPausedClock(SIX_HOURS, shop!.alId);
    setRole("tech", shop!.alUser);
    completeVisit(shop!.jobId);
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Offline complete did not report a sync error",
    );
    setRole("office", shop!.officeUser);
    await reconnectTimesheets();
    await expectHours(
      { [shop!.alId]: 4, [shop!.boId]: 2 },
      "two devices return to Al offline",
    );
    assertClockAddsUp(SIX_HOURS, "two devices return to Al offline");
  });

  it("keeps Al 4h, Bo 2h, and Cy 1h when device A takes the visit back", async () => {
    await startAlVisit();
    await handOff(shop!.boId, shop!.alId, 3);
    const deviceA = takeTimesheetDevice();
    clearLocalTimesheets();
    await setPausedClock(FIVE_HOURS, shop!.boId);
    await handOff(shop!.cyId, shop!.boId, 2);
    putTimesheetDevice(deviceA);
    await setPausedClock(SIX_HOURS, shop!.cyId);
    await handOff(shop!.alId, shop!.cyId, 1);
    await setPausedClock(SEVEN_HOURS, shop!.alId);
    setRole("tech", shop!.alUser);
    completeVisit(shop!.jobId);
    await expectHours(
      { [shop!.alId]: 4, [shop!.boId]: 2, [shop!.cyId]: 1 },
      "two devices Al back at 7h",
    );
    assertClockAddsUp(SEVEN_HOURS, "two devices Al back at 7h");
  });

  it("keeps Al 4h, Bo 2h, and Cy 1h when device A takes the visit back offline", async () => {
    await startAlVisit();
    await handOff(shop!.boId, shop!.alId, 3);
    const deviceA = takeTimesheetDevice();
    clearLocalTimesheets();
    await setPausedClock(FIVE_HOURS, shop!.boId);
    await handOff(shop!.cyId, shop!.boId, 2);
    putTimesheetDevice(deviceA);
    online = false;
    await setPausedClock(SIX_HOURS, shop!.cyId);
    setRole("office", shop!.officeUser);
    dispatchJobs([shop!.jobId], {
      date: "2026-12-02",
      mode: "solo",
      assigneeId: shop!.alId,
    });
    await waitFor(
      () => getJob(shop!.jobId)?.assigneeId === shop!.alId,
      "Assignee did not change",
    );
    await setPausedClock(SEVEN_HOURS, shop!.alId);
    setRole("tech", shop!.alUser);
    completeVisit(shop!.jobId);
    await waitFor(
      () => Boolean(getTimesheetsSyncError()),
      "Offline complete did not report a sync error",
    );
    setRole("office", shop!.officeUser);
    await reconnectTimesheets();
    await expectHours(
      { [shop!.alId]: 4, [shop!.boId]: 2, [shop!.cyId]: 1 },
      "two devices Al back at 7h offline",
    );
    assertClockAddsUp(SEVEN_HOURS, "two devices Al back at 7h offline");
  });

  it("keeps unassigned visit time off the next tech and shows it to the office", async () => {
    await startAlVisit();
    await handOff(null, shop!.alId, 3);
    await setPausedClock(FOUR_HOURS, null);
    pauseVisit(shop!.jobId);
    await handOff(shop!.boId, shop!.alId, 3);
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => !row.memberId && row.hours === 1),
      "Office did not save the unassigned hour",
    );
    await setPausedClock(SIX_HOURS, shop!.boId);
    setRole("tech", shop!.boUser);
    completeVisit(shop!.jobId);
    await waitFor(() => {
      const rows = dbRows(shop!.jobId);
      return (
        rows.some((row) => row.memberId === shop!.alId && row.hours === 3) &&
        rows.some((row) => row.memberId === shop!.boId && row.hours === 2) &&
        rows.some((row) => !row.memberId && row.hours === 1)
      );
    }, "Unassigned hour was not kept off Bo");
    const rows = dbRows(shop!.jobId);
    assert.equal(rows.find((row) => row.memberId === shop!.alId)?.hours, 3);
    assert.equal(rows.find((row) => row.memberId === shop!.boId)?.hours, 2);
    assert.equal(rows.find((row) => !row.memberId)?.hours, 1);
    assertClockAddsUp(SIX_HOURS, "unassigned hour");
  });

  it("keeps 4h after an offline complete when the server row has a later updated_at", async () => {
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      "Start did not begin the visit",
    );
    await waitFor(
      () => dbRows(shop!.jobId).some((row) => row.memberId === shop!.alId),
      "Start did not save Al's row",
    );
    online = false;
    const job = getJob(shop!.jobId)!;
    upsertJob(
      {
        ...job,
        startedAt: new Date(Date.now() - FOUR_HOURS).toISOString(),
        onSiteAccumulatedMs: 0,
      },
      { skipFlow: true },
    );
    completeVisit(shop!.jobId);
    await waitFor(
      () =>
        localVisitRows().some(
          (entry) => entry.memberId === shop!.alId && entry.durationMs >= FOUR_HOURS - 5_000,
        ),
      "Offline complete did not keep the 4h draft",
    );
    const saved = dbRows(shop!.jobId)[0];
    assert.ok(saved, "Server row was missing");
    runSql(`
      update public.timesheet_entries
      set updated_at = now() + interval '1 hour'
      where id = ${sqlLiteral(saved.id)};
    `);
    await reconnectTimesheets();
    await waitFor(
      () =>
        dbRows(shop!.jobId).some(
          (row) => row.memberId === shop!.alId && row.hours === 4,
        ),
      "Reconnect dropped the unsaved 4h",
    );
    const draft = dbRows(shop!.jobId).find((row) => row.memberId === shop!.alId)!;
    assert.equal(draft.hours, 4);
    assert.equal(await submitTimesheet(draft.id), true);
    const submitted = dbRows(shop!.jobId).find((row) => row.id === draft.id)!;
    assert.equal(submitted.status, "submitted");
    assert.equal(submitted.hours, 4);
    assert.ok(submitted.durationMs >= FOUR_HOURS - 5_000);
  });

  it("matches worked hours across random handoffs", async () => {
    const base = Date.now() % 1_000_000_000;
    for (let run = 0; run < 200; run += 1) {
      const seed = (base + run * 9973) >>> 0;
      try {
        await runRandomHandoffs(seed);
      } catch (err) {
        console.error(`random handoff seed ${seed}`);
        throw err;
      }
      runSql(`
        delete from public.timesheet_entries
        where organization_id = ${sqlLiteral(shop!.orgId)}::uuid
          and job_id = ${sqlLiteral(shop!.jobId)};
      `);
      clearLocalTimesheets();
      online = true;
      setRole("tech", shop!.alUser);
      shop!.jobId = `job-${randomUUID()}`;
      openJob(shop!.jobId, shop!.alId);
      syncJob(shop!.jobId);
    }
  });

  function randomFrom(seed: number) {
    let state = seed || 1;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x1_0000_0000;
    };
  }

  async function runRandomHandoffs(seed: number) {
    const rand = randomFrom(seed);
    const techs = [shop!.alId, shop!.boId, shop!.cyId];
    const users: Record<string, string> = {
      [shop!.alId]: shop!.alUser,
      [shop!.boId]: shop!.boUser,
      [shop!.cyId]: shop!.cyUser,
    };
    const worked = new Map<string, number>(techs.map((id) => [id, 0]));
    let nobody = 0;
    let clock = 0;
    let assignee: string | null = shop!.alId;
    const twoDevices = rand() < 0.5;
    const handoffs = 2 + Math.floor(rand() * 4);
    let deviceA: ReturnType<typeof takeTimesheetDevice> | null = null;

    setRole("tech", shop!.alUser);
    startVisit(shop!.jobId);
    await waitFor(
      () => getJob(shop!.jobId)?.status === "in_progress",
      `seed ${seed}: start`,
    );

    const advance = async (ms: number) => {
      clock += ms;
      if (assignee) worked.set(assignee, (worked.get(assignee) ?? 0) + ms);
      else nobody += ms;
      await setPausedClock(clock, assignee);
      pauseVisit(shop!.jobId);
    };

    for (let step = 0; step < handoffs; step += 1) {
      await advance(rand() < 0.5 ? 3_600_000 : 7_200_000);
      if (rand() < 0.35) online = false;
      const outgoing = assignee;
      let next: string | null = techs[Math.floor(rand() * techs.length)]!;
      if (rand() < 0.25) next = null;
      if (next === assignee) next = techs.find((id) => id !== assignee) ?? null;
      setRole("office", shop!.officeUser);
      dispatchJobs([shop!.jobId], {
        date: "2026-12-02",
        mode: next ? "solo" : "unassign",
        assigneeId: next,
      });
      await waitFor(
        () => getJob(shop!.jobId)?.assigneeId === next,
        `seed ${seed}: handoff ${step}`,
      );
      if (outgoing && online) {
        await syncTimesheetFromJob(shop!.jobId);
      }
      assignee = next;
      if (twoDevices && step === 0) {
        deviceA = takeTimesheetDevice();
        clearLocalTimesheets();
      }
      if (!online && rand() < 0.5) {
        online = true;
        await reconnectTimesheets();
      }
    }

    if (deviceA && rand() < 0.5) putTimesheetDevice(deviceA);
    await advance(3_600_000);
    if (assignee) setRole("tech", users[assignee]!);
    else setRole("office", shop!.officeUser);
    completeVisit(shop!.jobId);
    setRole("office", shop!.officeUser);
    if (!online) await reconnectTimesheets();
    await syncTimesheetFromJob(shop!.jobId);

    await waitFor(() => {
      const rows = dbRows(shop!.jobId);
      return techs.every((id) => {
        const expected = worked.get(id) ?? 0;
        if (expected <= 0) return !rows.some((row) => row.memberId === id);
        return rows.some(
          (row) =>
            row.memberId === id && Math.abs(row.durationMs - expected) <= 5_000,
        );
      });
    }, `seed ${seed}: tech hours`);

    const rows = dbRows(shop!.jobId);
    for (const id of techs) {
      const row = rows.find((entry) => entry.memberId === id);
      const expected = worked.get(id) ?? 0;
      if (expected <= 0) {
        assert.equal(row, undefined, `seed ${seed}: ${id} had hours`);
        continue;
      }
      assert.ok(row, `seed ${seed}: missing ${id}`);
      assert.ok(
        Math.abs(row.durationMs - expected) <= 5_000,
        `seed ${seed}: ${id} worked ${expected} got ${row.durationMs}`,
      );
    }
    const nobodyRow = rows.find((row) => !row.memberId);
    if (nobody > 0) {
      assert.ok(nobodyRow, `seed ${seed}: unassigned time was not shown`);
      assert.ok(
        Math.abs(nobodyRow.durationMs - nobody) <= 5_000,
        `seed ${seed}: unassigned ${nobody} got ${nobodyRow.durationMs}`,
      );
    } else {
      assert.equal(nobodyRow, undefined, `seed ${seed}: nobody row`);
    }
    const total = rows.reduce((sum, row) => sum + row.durationMs, 0);
    assert.ok(
      Math.abs(total - clock) <= 5_000,
      `seed ${seed}: hours ${total} do not add up to clock ${clock}`,
    );
  }
});
