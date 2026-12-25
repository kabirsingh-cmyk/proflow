import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  completeVisit,
  emptyJob,
  pauseVisit,
  resumeVisit,
  startVisit,
  upsertJob,
} from "./schedule.ts";
import {
  computeJobCosting,
  getTimesheetsSnapshot,
  submitTimesheet,
  syncTimesheetFromJob,
  visitTimerIsRunning,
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
    assert.equal(submitTimesheet(started.id), false);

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
    assert.equal(submitTimesheet(paused.id), true);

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
  });

  it("backfills an open visit clock that never opened Timesheets", () => {
    startVisit("job-live");
    const synced = syncTimesheetFromJob("job-live");
    assert.ok(synced);
    assert.equal(synced?.id, "ts-visit-job-live-v1");
  });
});
