import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  cancelThisVisit,
  closeVisitPartsNeeded,
  completeVisit,
  dispatchJobs,
  emptyJob,
  getJob,
  pauseVisit,
  resumeVisit,
  scheduleReturnVisitOnJob,
  setJobStatus,
  startVisit,
  upsertJob,
} from "./schedule.ts";
import {
  approveTimesheet,
  computeJobCosting,
  ensureTimesheetsHydrated,
  getTimesheetsSnapshot,
  lockTimesheet,
  saveTimesheetRowsSeparately,
  submitTimesheet,
  syncTimesheetFromJob,
  visitTimesheetReviewReady,
  visitTimerIsRunning,
  type TimesheetEntry,
} from "./timesheets.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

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
  while (Date.now() - start < 1500) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(label);
}

function visitEntry() {
  return getTimesheetsSnapshot().entries.find(
    (entry) => entry.id === "ts-visit-job-live-v1",
  );
}

beforeEach(() => {
  installDom();
  resetWorkspaceSessionForTests();
  setWorkspaceStateForTests({
    ready: true,
    membershipRole: "office",
    jobs: [],
    members: [
      {
        id: "mem-jordan",
        fullName: "Jordan Lee",
        payType: "hourly",
        payRateCents: 4000,
      } as never,
      {
        id: "mem-alex",
        fullName: "Alex Kim",
        payType: "hourly",
        payRateCents: 4000,
      } as never,
    ],
  });
  upsertJob(
    emptyJob({
      id: "job-live",
      title: "Chiller winterization check",
      kind: "job",
      assigneeId: "mem-jordan",
      status: "scheduled",
    }),
    { skipFlow: true },
  );
});

afterEach(async () => {
  resetWorkspaceSessionForTests();
  await browserWindow?.happyDOM.close();
  browserWindow = null;
});

describe("visit clock writes the timesheet", () => {
  it("writes a draft row on Start and keeps the same id through Pause, Resume, and Complete", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    const started = visitEntry()!;
    assert.equal(started.status, "draft");
    assert.equal(started.source, "visit");
    assert.equal(visitTimerIsRunning(started), true);
    assert.equal(await submitTimesheet(started.id), false);

    const runningCost = computeJobCosting("job-live");
    assert.equal(runningCost.laborHeld, true);
    assert.equal(runningCost.laborCostCents, 0);

    pauseVisit("job-live");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Pause did not freeze the timesheet row",
    );
    const paused = visitEntry()!;
    assert.equal(paused.id, started.id);
    assert.equal(visitTimerIsRunning(paused), false);
    assert.ok(paused.durationMs >= 0);
    assert.equal(computeJobCosting("job-live").laborHeld, false);
    assert.equal(await submitTimesheet(paused.id), false);

    resumeVisit("job-live");
    await waitFor(
      () => visitEntry()?.endedAt == null,
      "Resume did not reopen the same timesheet row",
    );
    assert.equal(visitEntry()?.id, started.id);
    assert.equal(visitTimerIsRunning(visitEntry()), true);

    completeVisit("job-live");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Complete did not write the finished duration",
    );
    const done = visitEntry()!;
    assert.equal(done.id, started.id);
    assert.ok(done.durationMs >= paused.durationMs);
    assert.equal(visitTimerIsRunning(done), false);
    assert.equal(await submitTimesheet(done.id), true);
  });

  it("does not create a timesheet row just because an open clock is loaded", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    window.localStorage.removeItem("proflow.timesheets.v1");
    await ensureTimesheetsHydrated();
    assert.equal(visitEntry(), undefined);
  });
});

function seedEntry(patch: Partial<TimesheetEntry> & Pick<TimesheetEntry, "id" | "status">) {
  const entry: TimesheetEntry = {
    memberId: "mem-jordan",
    jobId: "job-live",
    visitIndex: 1,
    workDate: "2026-12-02",
    startedAt: "2026-12-02T20:00:00.000Z",
    endedAt: "2026-12-02T21:00:00.000Z",
    durationMs: 3_600_000,
    hours: 1,
    source: "visit",
    notes: "On-site",
    costRateCents: 4000,
    billRateCents: 12500,
    createdAt: "2026-12-02T21:00:00.000Z",
    updatedAt: "2026-12-02T21:00:00.000Z",
    ...patch,
  };
  window.localStorage.setItem(
    "proflow.timesheets.v1",
    JSON.stringify({ entries: [entry], updatedAt: entry.updatedAt }),
  );
  return entry;
}

describe("timesheet save guards", () => {
  it("leaves approved and locked rows alone when a stale tab sees a job update", async () => {
    const approved = seedEntry({
      id: "ts-visit-job-live-v1",
      status: "approved",
      durationMs: 3_600_000,
      hours: 1,
    });
    upsertJob(
      emptyJob({
        id: "job-live",
        title: "Chiller winterization check",
        kind: "job",
        assigneeId: "mem-alex",
        status: "done",
        startedAt: "2026-12-02T20:00:00.000Z",
        completedAt: "2026-12-02T22:00:00.000Z",
        onSiteAccumulatedMs: 7_200_000,
      }),
      { skipFlow: true },
    );
    const synced = await syncTimesheetFromJob("job-live");
    assert.equal(synced?.status, "approved");
    assert.equal(synced?.durationMs, approved.durationMs);
    assert.equal(synced?.memberId, "mem-jordan");
    assert.equal(await lockTimesheet(approved.id), true);

    upsertJob(
      emptyJob({
        id: "job-live",
        title: "Chiller winterization check",
        kind: "job",
        assigneeId: "mem-alex",
        status: "done",
        startedAt: "2026-12-02T20:00:00.000Z",
        completedAt: "2026-12-02T23:00:00.000Z",
        onSiteAccumulatedMs: 9_000_000,
      }),
      { skipFlow: true },
    );
    const locked = await syncTimesheetFromJob("job-live");
    assert.equal(locked?.status, "locked");
    assert.equal(locked?.durationMs, approved.durationMs);
    assert.equal(locked?.memberId, "mem-jordan");
  });

  it("keeps approved rows when a fresh browser loads them", async () => {
    const approved = seedEntry({
      id: "ts-visit-job-live-v1",
      status: "approved",
    });
    upsertJob(
      emptyJob({
        id: "job-live",
        kind: "job",
        assigneeId: "mem-jordan",
        status: "done",
        onSiteAccumulatedMs: 9_000_000,
        completedAt: "2026-12-02T23:00:00.000Z",
      }),
      { skipFlow: true },
    );
    await ensureTimesheetsHydrated();
    const loaded = getTimesheetsSnapshot().entries.find(
      (entry) => entry.id === approved.id,
    );
    assert.equal(loaded?.status, "approved");
    assert.equal(loaded?.durationMs, approved.durationMs);
    assert.equal(loaded?.hours, approved.hours);
  });

  it("dates a new visit row by the shop-local day the clock started", async () => {
    upsertJob(
      emptyJob({
        id: "job-live",
        kind: "job",
        date: "2026-12-01",
        assigneeId: "mem-jordan",
        status: "paused",
        startedAt: "2026-12-03T08:30:00.000Z",
        pausedAt: "2026-12-03T09:00:00.000Z",
        onSiteAccumulatedMs: 1_800_000,
      }),
      { skipFlow: true },
    );
    const row = await syncTimesheetFromJob("job-live");
    assert.equal(row?.workDate, "2026-12-03");
  });

  it("saves a clock older than 25 days beside a normal row", async () => {
    const oldMs = 26 * 24 * 60 * 60 * 1000;
    const saved: string[] = [];
    const result = await saveTimesheetRowsSeparately(
      [
        {
          id: "ts-old",
          memberId: "mem-jordan",
          jobId: "job-old",
          visitIndex: 1,
          workDate: "2026-11-01",
          startedAt: "2026-11-01T00:00:00.000Z",
          endedAt: null,
          durationMs: oldMs,
          hours: 1,
          source: "visit",
          status: "draft",
          notes: "",
          costRateCents: 4000,
          billRateCents: null,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
        {
          id: "ts-normal",
          memberId: "mem-jordan",
          jobId: "job-live",
          visitIndex: 1,
          workDate: "2026-12-02",
          startedAt: "2026-12-02T20:00:00.000Z",
          endedAt: "2026-12-02T21:00:00.000Z",
          durationMs: 3_600_000,
          hours: 1,
          source: "visit",
          status: "draft",
          notes: "",
          costRateCents: 4000,
          billRateCents: null,
          createdAt: "2026-12-02T21:00:00.000Z",
          updatedAt: "2026-12-02T21:00:00.000Z",
        },
      ],
      async (row) => {
        if (row.id === "ts-old" && row.durationMs > 2_147_483_647) {
          saved.push(row.id);
          return;
        }
        if (row.durationMs < 0) throw new Error("bad row");
        saved.push(row.id);
      },
    );
    assert.deepEqual(result.saved, ["ts-old", "ts-normal"]);
    assert.deepEqual(saved, ["ts-old", "ts-normal"]);

    const blocked = await saveTimesheetRowsSeparately(
      [
        { id: "bad" } as TimesheetEntry,
        { id: "good" } as TimesheetEntry,
      ],
      async (row) => {
        if (row.id === "bad") throw new Error("bad row");
      },
    );
    assert.deepEqual(blocked.saved, ["good"]);
    assert.deepEqual(blocked.failed, ["bad"]);
  });

  it("splits hours at reassignment and keeps the visit clock total", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    pauseVisit("job-live");
    await waitFor(
      () => visitEntry()?.endedAt != null,
      "Pause did not freeze the first tech",
    );
    const firstHoursMs = 7_200_000;
    upsertJob(
      emptyJob({
        id: "job-live",
        title: "Chiller winterization check",
        kind: "job",
        assigneeId: "mem-jordan",
        status: "paused",
        startedAt: visitEntry()?.startedAt ?? "2026-12-02T16:00:00.000Z",
        pausedAt: "2026-12-02T18:00:00.000Z",
        onSiteAccumulatedMs: firstHoursMs,
        date: "2026-12-02",
      }),
      { skipFlow: true },
    );
    await syncTimesheetFromJob("job-live");
    assert.equal(visitEntry()?.durationMs, firstHoursMs);

    dispatchJobs(["job-live"], {
      date: "2026-12-02",
      mode: "solo",
      assigneeId: "mem-alex",
    });
    await waitFor(
      () =>
        getTimesheetsSnapshot().entries.some(
          (entry) => entry.memberId === "mem-alex",
        ),
      "Reassignment did not open a row for the new tech",
    );
    const first = getTimesheetsSnapshot().entries.find(
      (entry) => entry.memberId === "mem-jordan" && entry.jobId === "job-live",
    );
    assert.equal(first?.durationMs, firstHoursMs);

    const visitMs = 14_400_000;
    upsertJob(
      emptyJob({
        id: "job-live",
        title: "Chiller winterization check",
        kind: "job",
        assigneeId: "mem-alex",
        status: "done",
        startedAt: "2026-12-02T18:00:00.000Z",
        completedAt: "2026-12-02T20:00:00.000Z",
        onSiteAccumulatedMs: visitMs,
        date: "2026-12-02",
      }),
      { skipFlow: true },
    );
    await syncTimesheetFromJob("job-live");
    const rows = getTimesheetsSnapshot().entries.filter(
      (entry) => entry.jobId === "job-live",
    );
    const total = rows.reduce((sum, entry) => sum + entry.durationMs, 0);
    const second = rows.find((entry) => entry.memberId === "mem-alex");
    assert.equal(first?.memberId, "mem-jordan");
    assert.equal(second?.durationMs, visitMs - firstHoursMs);
    assert.equal(total, visitMs);
  });

  it("saves visit time when parts are needed and when status is set to done", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    closeVisitPartsNeeded("job-live");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Parts-needed close did not save visit time",
    );
    assert.equal(getJob("job-live")?.status, "done");

    upsertJob(
      emptyJob({
        id: "job-live",
        title: "Chiller winterization check",
        kind: "job",
        assigneeId: "mem-jordan",
        status: "in_progress",
        startedAt: new Date(Date.now() - 3_600_000).toISOString(),
        onSiteAccumulatedMs: 0,
      }),
      { skipFlow: true },
    );
    window.localStorage.removeItem("proflow.timesheets.v1");
    setJobStatus("job-live", "done");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Setting the job done did not save visit time",
    );
    assert.ok((visitEntry()?.durationMs ?? 0) > 0);
  });

  it("keeps a finished visit reviewable after a return visit is scheduled", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    completeVisit("job-live");
    await waitFor(
      () => getJob("job-live")?.status === "done",
      "Complete did not finish the visit",
    );
    const scheduled = scheduleReturnVisitOnJob({
      jobId: "job-live",
      date: "2026-12-04",
      startTime: "09:00",
    });
    assert.equal(scheduled.ok, true);
    const row = visitEntry()!;
    assert.equal(visitTimesheetReviewReady(row), true);
    assert.equal(await submitTimesheet(row.id), true);
    assert.equal(await approveTimesheet(row.id), true);
  });

  it("does not erase recorded hours when Start is pressed on a finished visit", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    completeVisit("job-live");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Complete did not write the finished duration",
    );
    const before = visitEntry()!;
    const jobBefore = getJob("job-live")!;
    startVisit("job-live");
    assert.equal(getJob("job-live")?.status, "done");
    assert.equal(getJob("job-live")?.onSiteAccumulatedMs, jobBefore.onSiteAccumulatedMs);
    assert.equal(visitEntry()?.durationMs, before.durationMs);
    assert.equal(visitEntry()?.status, before.status);
  });

  it("approves the stored hours after a stale office row is refreshed", async () => {
    const stale = seedEntry({
      id: "ts-visit-job-live-v1",
      status: "draft",
      durationMs: 1_800_000,
      hours: 0.5,
    });
    upsertJob(
      emptyJob({
        id: "job-live",
        kind: "job",
        assigneeId: "mem-jordan",
        status: "done",
        onSiteAccumulatedMs: 14_400_000,
        completedAt: "2026-12-02T22:00:00.000Z",
        visits: [
          {
            index: 1,
            kind: "diagnose",
            status: "done",
            date: "2026-12-02",
            startTime: "09:00",
            durationMinutes: 60,
            completedAt: "2026-12-02T22:00:00.000Z",
            outcome: "repaired",
            notes: "",
            invoiceId: null,
          },
        ],
      }),
      { skipFlow: true },
    );
    window.localStorage.setItem(
      "proflow.timesheets.v1",
      JSON.stringify({
        entries: [{ ...stale, durationMs: 14_400_000, hours: 4 }],
        updatedAt: stale.updatedAt,
      }),
    );
    assert.equal(await approveTimesheet(stale.id), true);
    const approved = visitEntry()!;
    assert.equal(approved.status, "approved");
    assert.equal(approved.durationMs, 14_400_000);
    assert.equal(approved.hours, 4);
  });

  it("freezes cancelled visit time for office review", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    cancelThisVisit("job-live");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Cancel did not freeze the timesheet row",
    );
    const row = visitEntry()!;
    assert.equal(row.status, "draft");
    assert.equal(visitTimerIsRunning(row), false);
    assert.ok(row.endedAt);
    assert.equal(await submitTimesheet(row.id), true);
    assert.equal(await approveTimesheet(row.id), true);
  });

  it("keeps recorded hours when a finished job is moved back to Scheduled and started again", async () => {
    startVisit("job-live");
    await waitFor(() => Boolean(visitEntry()), "Start did not write a timesheet row");
    completeVisit("job-live");
    await waitFor(
      () => Boolean(visitEntry()?.endedAt),
      "Complete did not write the finished duration",
    );
    const recorded = visitEntry()!.durationMs;
    const accumulated = getJob("job-live")?.onSiteAccumulatedMs ?? 0;
    setJobStatus("job-live", "scheduled");
    startVisit("job-live");
    assert.equal(getJob("job-live")?.status, "in_progress");
    assert.equal(getJob("job-live")?.onSiteAccumulatedMs, accumulated);
    await waitFor(
      () => (visitEntry()?.durationMs ?? 0) >= recorded,
      "Restarting the visit erased recorded hours",
    );
    assert.ok((visitEntry()?.durationMs ?? 0) >= recorded);
    assert.equal(visitTimesheetReviewReady(visitEntry()), false);
    assert.equal(await approveTimesheet(visitEntry()!.id), false);
  });
});
