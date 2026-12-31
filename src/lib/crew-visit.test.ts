import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  completeVisit,
  emptyJob,
  getJob,
  pauseVisit,
  resumeVisit,
  startVisit,
  upsertJob,
} from "./schedule.ts";
import { getTimesheetsSnapshot, syncTimesheetFromJob } from "./timesheets.ts";
import { emptyMember } from "./team.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const JOB = "job-crew-visit";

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
  while (Date.now() - start < 4000) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(label);
}

async function settleHours() {
  await syncTimesheetFromJob(JOB);
}

/** A visit completed in the same millisecond as Start has no on-site time, so no hours row is written. */
async function letVisitClockAdvance() {
  const started = Date.now();
  while (Date.now() <= started) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

function member(id: string, userId: string, crewIds: string[] = []) {
  return {
    ...emptyMember(),
    id,
    fullName: id,
    status: "active" as const,
    authUserId: userId,
    crewIds,
    payType: "hourly" as const,
    payRateCents: 4000,
  };
}

function visitRows() {
  return getTimesheetsSnapshot().entries.filter(
    (entry) => entry.source === "visit" && entry.jobId === JOB,
  );
}

function signIn(opts: {
  role: "tech" | "office";
  userId: string;
  members: ReturnType<typeof member>[];
}) {
  setWorkspaceStateForTests({
    ready: true,
    membershipRole: opts.role,
    userId: opts.userId,
    members: opts.members,
  });
}

beforeEach(() => {
  installDom();
  resetWorkspaceSessionForTests();
});

afterEach(async () => {
  resetWorkspaceSessionForTests();
  await browserWindow?.happyDOM.close();
  browserWindow = null;
});

describe("crew visit hours", () => {
  const crew = [
    member("mem-a", "user-a", ["crew-north"]),
    member("mem-b", "user-b", ["crew-north"]),
    member("mem-named", "user-named", ["crew-north"]),
  ];

  it("gives a crew member their hours on a crew job with no named tech", async () => {
    signIn({ role: "tech", userId: "user-a", members: crew });
    upsertJob(
      emptyJob({
        id: JOB,
        title: "Crew visit",
        kind: "job",
        crewId: "crew-north",
        assigneeId: null,
        status: "scheduled",
      }),
      { skipFlow: true },
    );
    startVisit(JOB);
    await letVisitClockAdvance();
    completeVisit(JOB);
    await settleHours();
    await waitFor(() => visitRows().length > 0, "crew visit did not write hours");
    const rows = visitRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.memberId, "mem-a");
    assert.equal(getJob(JOB)?.assigneeId, null);
    assert.equal(getJob(JOB)?.crewId, "crew-north");
  });

  it("gives the running crew member the hours when the job names another tech", async () => {
    signIn({ role: "tech", userId: "user-a", members: crew });
    upsertJob(
      emptyJob({
        id: JOB,
        title: "Named crew visit",
        kind: "job",
        crewId: "crew-north",
        assigneeId: "mem-named",
        status: "scheduled",
      }),
      { skipFlow: true },
    );
    startVisit(JOB);
    await letVisitClockAdvance();
    completeVisit(JOB);
    await settleHours();
    await waitFor(() => visitRows().some((row) => row.memberId === "mem-a"), "crew hours missing");
    const rows = visitRows();
    assert.equal(rows.some((row) => row.memberId === "mem-a"), true);
    assert.equal(rows.some((row) => row.memberId === "mem-named"), false);
    assert.equal(getJob(JOB)?.assigneeId, "mem-named");
  });

  it("gives each crew member their own time when one pauses and the other finishes", async () => {
    signIn({ role: "tech", userId: "user-a", members: crew });
    upsertJob(
      emptyJob({
        id: JOB,
        title: "Shared crew visit",
        kind: "job",
        crewId: "crew-north",
        assigneeId: "mem-named",
        status: "scheduled",
      }),
      { skipFlow: true },
    );
    startVisit(JOB);
    await new Promise((resolve) => setTimeout(resolve, 30));
    pauseVisit(JOB);
    await settleHours();
    await waitFor(
      () => visitRows().some((row) => row.memberId === "mem-a" && row.durationMs > 0),
      "first crew member hours missing",
    );

    signIn({ role: "tech", userId: "user-b", members: crew });
    resumeVisit(JOB);
    await new Promise((resolve) => setTimeout(resolve, 30));
    completeVisit(JOB);
    await settleHours();
    await waitFor(
      () => visitRows().some((row) => row.memberId === "mem-b"),
      "second crew member hours missing",
    );
    const rows = visitRows();
    assert.equal(rows.some((row) => row.memberId === "mem-a"), true);
    assert.equal(rows.some((row) => row.memberId === "mem-b"), true);
    assert.equal(rows.some((row) => row.memberId === "mem-named"), false);
    assert.equal(getJob(JOB)?.status, "done");
    assert.equal(getJob(JOB)?.assigneeId, "mem-named");
  });

  it("still credits the named tech when an office user starts the visit", async () => {
    signIn({ role: "office", userId: "user-office", members: crew });
    upsertJob(
      emptyJob({
        id: JOB,
        title: "Office start",
        kind: "job",
        crewId: "crew-north",
        assigneeId: "mem-named",
        status: "scheduled",
      }),
      { skipFlow: true },
    );
    startVisit(JOB);
    await letVisitClockAdvance();
    completeVisit(JOB);
    await settleHours();
    await waitFor(() => visitRows().length > 0, "office start did not write hours");
    const rows = visitRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.memberId, "mem-named");
  });

  it("keeps solo job hours on the named tech", async () => {
    signIn({
      role: "tech",
      userId: "user-named",
      members: crew,
    });
    upsertJob(
      emptyJob({
        id: JOB,
        title: "Solo visit",
        kind: "job",
        crewId: null,
        assigneeId: "mem-named",
        status: "scheduled",
      }),
      { skipFlow: true },
    );
    startVisit(JOB);
    await letVisitClockAdvance();
    completeVisit(JOB);
    await settleHours();
    await waitFor(() => visitRows().length > 0, "solo visit did not write hours");
    const rows = visitRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.memberId, "mem-named");
  });
});
