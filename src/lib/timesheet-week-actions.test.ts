import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyJob, upsertJob } from "./schedule.ts";
import {
  approveAllSubmitted,
  approveTimesheetPerson,
  buildPayPeriodCsv,
  computeJobCosting,
  getTimesheetsSnapshot,
  getTimesheetsSyncError,
  lockApprovedInPeriod,
  reopenTimesheet,
  rollupPayPeriodByMember,
  setTimesheetRemoteForTests,
  submitTimesheetWeek,
  type TimesheetEntry,
  type TimesheetStatus,
} from "./timesheets.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const period = {
  start: "2026-12-21",
  end: "2026-12-27",
  label: "Dec 21 – Dec 27",
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
let statusSaves: { id: string; status: TimesheetStatus }[][] = [];
let failNext = false;
let failIds = new Set<string>();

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

function row(
  patch: Partial<TimesheetEntry> & Pick<TimesheetEntry, "id" | "memberId">,
): TimesheetEntry {
  return {
    jobId: null,
    visitIndex: null,
    workDate: "2026-12-22",
    startedAt: null,
    endedAt: null,
    durationMs: 7_200_000,
    hours: 2,
    source: "manual",
    status: "draft",
    notes: "Shop",
    costRateCents: 4000,
    billRateCents: 12500,
    createdAt: "2026-12-22T18:00:00.000Z",
    updatedAt: "2026-12-22T18:00:00.000Z",
    ...patch,
  };
}

function seed(entries: TimesheetEntry[]) {
  window.localStorage.setItem(
    "proflow.timesheets.v1",
    JSON.stringify({ entries, updatedAt: "2026-12-22T18:00:00.000Z" }),
  );
}

function installRemote(entries: TimesheetEntry[]) {
  const saved = entries.map((entry) => ({ ...entry }));
  setTimesheetRemoteForTests({
    async loadAll() {
      return saved.map((entry) => ({ ...entry }));
    },
    async loadVisit() {
      return [];
    },
    async saveDraft() {},
    async setStatus(id, status) {
      statusSaves.push([{ id, status }]);
      if (failIds.has(id) || failNext) {
        throw new Error("Timesheet save failed");
      }
      const found = saved.find((entry) => entry.id === id);
      if (found) found.status = status;
    },
    async setStatuses(changes) {
      statusSaves.push(changes.map((change) => ({ ...change })));
      if (failNext) {
        failNext = false;
        throw new Error("Timesheet save failed");
      }
      for (const change of changes) {
        const found = saved.find((entry) => entry.id === change.id);
        if (found) found.status = change.status;
      }
    },
    async reopen(id) {
      const found = saved.find((entry) => entry.id === id);
      if (found) found.status = "draft";
    },
    async remove() {},
  });
}

beforeEach(() => {
  installDom();
  resetWorkspaceSessionForTests();
  statusSaves = [];
  failNext = false;
  failIds = new Set();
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
        status: "active",
      } as never,
      {
        id: "mem-alex",
        fullName: "Alex Kim",
        payType: "hourly",
        payRateCents: null,
        status: "active",
      } as never,
    ],
  });
});

afterEach(async () => {
  setTimesheetRemoteForTests(null);
  resetWorkspaceSessionForTests();
  await browserWindow?.happyDOM.close();
  browserWindow = null;
});

describe("timesheet week saves", () => {
  it("keeps page totals, row totals, and the CSV on the same finished hours", () => {
    upsertJob(
      emptyJob({
        id: "job-open",
        title: "Open visit",
        assigneeId: "mem-jordan",
        status: "in_progress",
        startedAt: "2026-12-22T17:00:00.000Z",
        currentVisitIndex: 1,
      }),
      { skipFlow: true },
    );
    const entries = [
      row({ id: "done", memberId: "mem-jordan", hours: 41, status: "submitted" }),
      row({
        id: "open",
        memberId: "mem-jordan",
        jobId: "job-open",
        visitIndex: 1,
        source: "visit",
        hours: 3,
        status: "draft",
      }),
      row({ id: "alex", memberId: "mem-alex", hours: 4, status: "approved" }),
    ];
    seed(entries);
    const rollups = rollupPayPeriodByMember(entries, period);
    const pageHours = rollups.reduce((sum, item) => sum + item.totalHours, 0);
    const rowHours = rollups.reduce((sum, item) => sum + item.totalHours, 0);
    const csv = buildPayPeriodCsv(entries, period, { includeCostRates: false });
    const csvHours = csv
      .trim()
      .split("\n")
      .slice(1)
      .reduce((sum, line) => sum + Number(line.split(",")[3]), 0);
    assert.equal(pageHours, 45);
    assert.equal(rowHours, pageHours);
    assert.equal(csvHours, pageHours);
    assert.equal(
      rollups.reduce((sum, item) => sum + item.otHours, 0),
      1,
    );
    assert.equal(csv.includes("regular_cost_cents"), false);
    const costing = computeJobCosting("job-open");
    assert.equal(costing.entries.some((entry) => entry.id === "open"), true);
    assert.equal(
      rollups.some((item) => item.entries.some((entry) => entry.id === "open")),
      false,
    );
  });

  it("approves one person's submitted rows and leaves the rest", async () => {
    const entries = [
      row({ id: "j1", memberId: "mem-jordan", status: "submitted", hours: 2 }),
      row({ id: "j2", memberId: "mem-jordan", status: "draft", hours: 1 }),
      row({ id: "a1", memberId: "mem-alex", status: "submitted", hours: 3 }),
    ];
    seed(entries);
    installRemote(entries);
    const result = await approveTimesheetPerson("mem-jordan", period, {
      ids: ["j1"],
      status: "submitted",
    });
    assert.equal(result.ok, true);
    assert.equal(statusSaves.length, 1);
    assert.deepEqual(
      statusSaves[0].map((change) => change.id),
      ["j1"],
    );
    const saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "j1")?.status, "approved");
    assert.equal(saved.find((entry) => entry.id === "j2")?.status, "draft");
    assert.equal(saved.find((entry) => entry.id === "a1")?.status, "submitted");
  });

  it("approves only submitted rows in the week on screen, in one save", async () => {
    const entries = [
      row({ id: "in", memberId: "mem-jordan", status: "submitted" }),
      row({ id: "draft", memberId: "mem-alex", status: "draft" }),
      row({
        id: "other-week",
        memberId: "mem-jordan",
        status: "submitted",
        workDate: "2026-12-15",
      }),
    ];
    seed(entries);
    installRemote(entries);
    const result = await approveAllSubmitted(["in"]);
    assert.equal(result.ok, true);
    assert.equal(statusSaves.length, 1);
    assert.deepEqual(statusSaves[0], [{ id: "in", status: "approved" }]);
  });

  it("submits the week in one save and reports a failed save", async () => {
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const entries = [
      row({ id: "mine", memberId: "mem-jordan", status: "draft", hours: 2 }),
      row({ id: "later", memberId: "mem-jordan", status: "draft", hours: 1.5 }),
      row({ id: "other", memberId: "mem-alex", status: "draft", hours: 4 }),
      row({
        id: "next-week",
        memberId: "mem-jordan",
        status: "draft",
        workDate: "2026-12-29",
      }),
    ];
    seed(entries);
    installRemote(entries);
    const submitted = await submitTimesheetWeek(period);
    assert.equal(submitted.ok, true);
    assert.deepEqual(
      statusSaves.flat().map((change) => change.id).sort(),
      ["later", "mine"],
    );

    seed(entries);
    installRemote(entries);
    failNext = true;
    const failed = await submitTimesheetWeek(period);
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.equal(failed.reason, "0 submitted. 2 did not.");
    assert.equal(getTimesheetsSyncError(), "0 submitted. 2 did not.");
    assert.equal(
      getTimesheetsSnapshot().entries.find((entry) => entry.id === "mine")?.status,
      "draft",
    );
  });

  it("locks approved rows, leaves drafts and open visits, and locks a late approval", async () => {
    upsertJob(
      emptyJob({
        id: "job-open",
        assigneeId: "mem-alex",
        status: "paused",
        currentVisitIndex: 1,
        startedAt: "2026-12-22T17:00:00.000Z",
      }),
      { skipFlow: true },
    );
    const entries = [
      row({ id: "approved", memberId: "mem-jordan", status: "approved", hours: 2 }),
      row({ id: "draft", memberId: "mem-jordan", status: "draft", hours: 1 }),
      row({
        id: "open",
        memberId: "mem-alex",
        jobId: "job-open",
        visitIndex: 1,
        source: "visit",
        status: "approved",
        hours: 3,
      }),
    ];
    seed(entries);
    installRemote(entries);
    const locked = await lockApprovedInPeriod(period);
    assert.equal(locked.ok, true);
    assert.equal(statusSaves.length, 1);
    assert.deepEqual(statusSaves[0], [{ id: "approved", status: "locked" }]);
    let saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "draft")?.status, "draft");
    assert.equal(saved.find((entry) => entry.id === "open")?.status, "approved");

    const approved = await approveTimesheetPerson("mem-jordan", period, {
      ids: ["draft"],
      status: "draft",
    });
    assert.equal(approved.ok, true);
    const lockedAgain = await lockApprovedInPeriod(period);
    assert.equal(lockedAgain.ok, true);
    saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "draft")?.status, "locked");
  });

  it("sends submitted and approved rows back to draft and leaves locked rows", async () => {
    const entries = [
      row({ id: "submitted", memberId: "mem-jordan", status: "submitted" }),
      row({ id: "approved", memberId: "mem-alex", status: "approved" }),
      row({ id: "locked", memberId: "mem-jordan", status: "locked" }),
    ];
    seed(entries);
    installRemote(entries);
    assert.equal(await reopenTimesheet("submitted"), true);
    assert.equal(await reopenTimesheet("approved"), true);
    assert.equal(await reopenTimesheet("locked"), false);
    const saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "submitted")?.status, "draft");
    assert.equal(saved.find((entry) => entry.id === "approved")?.status, "draft");
    assert.equal(saved.find((entry) => entry.id === "locked")?.status, "locked");
  });

  it("leaves drafts alone when the submitted rows are already approved", async () => {
    const entries = [
      row({ id: "j1", memberId: "mem-jordan", status: "approved", hours: 2 }),
      row({ id: "j2", memberId: "mem-jordan", status: "draft", hours: 1 }),
    ];
    seed(entries);
    installRemote(entries);
    const result = await approveTimesheetPerson("mem-jordan", period, {
      ids: ["j1"],
      status: "submitted",
    });
    assert.equal(result.ok, false);
    assert.equal(statusSaves.length, 0);
    const saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "j1")?.status, "approved");
    assert.equal(saved.find((entry) => entry.id === "j2")?.status, "draft");
  });

  it("does not approve drafts on a second click of Approve submitted", async () => {
    const entries = [
      row({ id: "j1", memberId: "mem-jordan", status: "submitted", hours: 2 }),
      row({ id: "j2", memberId: "mem-jordan", status: "draft", hours: 1 }),
    ];
    seed(entries);
    installRemote(entries);
    const shown = { ids: ["j1"], status: "submitted" as const };
    const first = await approveTimesheetPerson("mem-jordan", period, shown);
    const second = await approveTimesheetPerson("mem-jordan", period, shown);
    assert.equal(first.ok, true);
    assert.equal(second.ok, false);
    assert.equal(statusSaves.length, 1);
    const saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "j1")?.status, "approved");
    assert.equal(saved.find((entry) => entry.id === "j2")?.status, "draft");
  });

  it("reports how many tech rows submitted when only some save", async () => {
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const entries = [
      row({ id: "mine", memberId: "mem-jordan", status: "draft", hours: 2 }),
      row({ id: "later", memberId: "mem-jordan", status: "draft", hours: 1.5 }),
    ];
    seed(entries);
    installRemote(entries);
    failIds.add("later");
    const result = await submitTimesheetWeek(period);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "1 submitted. 1 did not.");
    const saved = getTimesheetsSnapshot().entries;
    assert.equal(saved.find((entry) => entry.id === "mine")?.status, "submitted");
    assert.equal(saved.find((entry) => entry.id === "later")?.status, "draft");
  });

  it("shows a tech only their own rows", async () => {
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const { visibleEntriesForRole } = await import("./timesheets.ts");
    const visible = visibleEntriesForRole(
      [
        row({ id: "mine", memberId: "mem-jordan" }),
        row({ id: "other", memberId: "mem-alex" }),
      ],
      { role: "tech", memberId: "mem-jordan" },
    );
    assert.deepEqual(
      visible.map((entry) => entry.id),
      ["mine"],
    );
  });
});
