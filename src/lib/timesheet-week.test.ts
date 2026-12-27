import assert from "node:assert/strict";
import { register } from "node:module";
import { describe, it } from "node:test";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
import {
  clockLeftOn,
  dayHoursLabel,
  finishedWeekRows,
  formatWeekHours,
  lockWeekSummary,
  parseTimesheetWeekParam,
  personStatusLabel,
  personWeekStatus,
  techWeekStatus,
  timesheetRowIsOpen,
  weekHeading,
  type WeekEntry,
  type WeekVisit,
} from "./timesheet-week.ts";
import { payPeriodContaining, shiftPayPeriod } from "./timesheets.ts";
import { timesheetsRedirect, timePageRedirect } from "./time-page.ts";

const jobs = new Map<string, WeekVisit>();

function jobFor(jobId: string) {
  return jobs.get(jobId) ?? null;
}

function entry(patch: Partial<WeekEntry> & Pick<WeekEntry, "id">): WeekEntry {
  return {
    memberId: "mem-jordan",
    jobId: "job-done",
    visitIndex: 1,
    workDate: "2026-12-22",
    startedAt: "2026-12-22T17:00:00.000Z",
    hours: 2,
    source: "visit",
    status: "draft",
    notes: "",
    ...patch,
  };
}

describe("timesheet week rules", () => {
  it("leaves running and paused visits out of finished rows", () => {
    jobs.set("job-run", {
      status: "in_progress",
      currentVisitIndex: 1,
      startedAt: "2026-12-22T17:00:00.000Z",
    });
    jobs.set("job-pause", {
      status: "paused",
      currentVisitIndex: 1,
      startedAt: "2026-12-22T18:00:00.000Z",
    });
    jobs.set("job-parts", {
      status: "done",
      currentVisitIndex: 1,
      startedAt: "2026-12-22T19:00:00.000Z",
    });
    const rows = [
      entry({ id: "run", jobId: "job-run", hours: 3 }),
      entry({ id: "pause", jobId: "job-pause", hours: 1.5 }),
      entry({ id: "parts", jobId: "job-parts", hours: 2.25 }),
      entry({
        id: "manual",
        jobId: null,
        source: "manual",
        hours: 1,
        notes: "Shop",
      }),
    ];
    const finished = finishedWeekRows(rows, jobFor);
    assert.deepEqual(
      finished.map((row) => row.id),
      ["parts", "manual"],
    );
    assert.equal(
      finished.reduce((sum, row) => sum + row.hours, 0),
      3.25,
    );
    assert.equal(timesheetRowIsOpen(rows[0], jobFor("job-run")), true);
    assert.equal(dayHoursLabel(0, true), "On");
    assert.equal(dayHoursLabel(2.25, true), "2.25 +");
    assert.equal(dayHoursLabel(0, false), "–");
    assert.equal(formatWeekHours(7.75), "7.75");
    assert.equal(formatWeekHours(36.25, true), "36.25h");
    assert.equal(formatWeekHours(8, true), "8h");
  });

  it("flags a clock left on for 3 days and not a visit started today", () => {
    const localDate = (iso: string) => iso.slice(0, 10);
    const oldJob: WeekVisit = {
      status: "in_progress",
      currentVisitIndex: 1,
      startedAt: "2026-12-24T17:00:00.000Z",
    };
    const todayJob: WeekVisit = {
      status: "in_progress",
      currentVisitIndex: 1,
      startedAt: "2026-12-27T17:00:00.000Z",
    };
    const paused: WeekVisit = {
      status: "paused",
      currentVisitIndex: 1,
      startedAt: "2026-12-24T17:00:00.000Z",
    };
    const old = entry({
      id: "old",
      startedAt: oldJob.startedAt,
      hours: 4,
    });
    assert.equal(clockLeftOn(old, oldJob, "2026-12-27", localDate), true);
    assert.equal(
      finishedWeekRows([old], () => oldJob).reduce((sum, row) => sum + row.hours, 0),
      0,
    );
    assert.equal(
      clockLeftOn(
        entry({ id: "today", startedAt: todayJob.startedAt }),
        todayJob,
        "2026-12-27",
        localDate,
      ),
      false,
    );
    assert.equal(
      clockLeftOn(
        entry({ id: "paused", startedAt: paused.startedAt }),
        paused,
        "2026-12-27",
        localDate,
      ),
      false,
    );
  });

  it("names each office heading, with singular and plural", () => {
    assert.equal(
      weekHeading({
        rowCount: 0,
        peopleToApprove: 0,
        peopleToSubmit: 0,
        finishedCount: 0,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 0,
        clocksLeftOn: 0,
      }).heading,
      "No time this week",
    );
    assert.equal(
      weekHeading({
        rowCount: 3,
        peopleToApprove: 1,
        peopleToSubmit: 1,
        finishedCount: 2,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 1,
        clocksLeftOn: 1,
      }).heading,
      "1 person to approve",
    );
    assert.equal(
      weekHeading({
        rowCount: 4,
        peopleToApprove: 2,
        peopleToSubmit: 1,
        finishedCount: 4,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 0,
        clocksLeftOn: 1,
      }).detail,
      "1 person still to submit, 1 clock left on.",
    );
    assert.equal(
      weekHeading({
        rowCount: 2,
        peopleToApprove: 0,
        peopleToSubmit: 1,
        finishedCount: 2,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 0,
        clocksLeftOn: 0,
      }).heading,
      "Waiting on 1 person",
    );
    assert.equal(
      weekHeading({
        rowCount: 2,
        peopleToApprove: 0,
        peopleToSubmit: 2,
        finishedCount: 2,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 0,
        clocksLeftOn: 2,
      }).heading,
      "Waiting on 2 people",
    );
    assert.equal(
      weekHeading({
        rowCount: 2,
        peopleToApprove: 0,
        peopleToSubmit: 2,
        finishedCount: 2,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 0,
        clocksLeftOn: 2,
      }).detail,
      "2 clocks left on.",
    );
    assert.equal(
      weekHeading({
        rowCount: 2,
        peopleToApprove: 0,
        peopleToSubmit: 0,
        finishedCount: 2,
        approvedCount: 1,
        lockedCount: 1,
        openCount: 0,
        clocksLeftOn: 0,
      }).heading,
      "Everything is approved",
    );
    assert.equal(
      weekHeading({
        rowCount: 2,
        peopleToApprove: 0,
        peopleToSubmit: 0,
        finishedCount: 2,
        approvedCount: 0,
        lockedCount: 2,
        openCount: 0,
        clocksLeftOn: 0,
      }).heading,
      "This week is locked",
    );
    assert.equal(
      weekHeading({
        rowCount: 1,
        peopleToApprove: 0,
        peopleToSubmit: 0,
        finishedCount: 0,
        approvedCount: 0,
        lockedCount: 0,
        openCount: 1,
        clocksLeftOn: 0,
      }).heading,
      "Visits still in progress",
    );
    assert.equal(personStatusLabel(personWeekStatus([{ status: "submitted" }], 0)), "To approve");
    assert.equal(personStatusLabel(personWeekStatus([{ status: "draft" }], 0)), "Not submitted");
    assert.equal(personStatusLabel(personWeekStatus([], 1)), "In progress");
    assert.equal(techWeekStatus({ status: "draft" }, null), "Not sent");
    assert.equal(techWeekStatus({ status: "submitted" }, null), "Sent");
  });

  it("describes lock week and the time that stays open", () => {
    const copy = lockWeekSummary({
      lockHours: 126.25,
      people: 4,
      unapprovedHours: 33.5,
      runningClocks: 3,
      pausedVisits: 0,
    });
    assert.equal(
      copy.body,
      "126.25h for 4 people will be locked. Locked hours can't change.",
    );
    assert.equal(
      copy.stayOpen,
      "33.5h not approved yet and 3 clocks still running will stay open.",
    );
    assert.equal(
      lockWeekSummary({
        lockHours: 8,
        people: 1,
        unapprovedHours: 0,
        runningClocks: 0,
        pausedVisits: 1,
      }).stayOpen,
      "1 visit still open will stay open.",
    );
  });

  it("opens the week from old links and ignores a bad date", () => {
    assert.equal(parseTimesheetWeekParam("2026-12-14"), "2026-12-14");
    assert.equal(parseTimesheetWeekParam("2026-13-40"), null);
    assert.equal(parseTimesheetWeekParam("nope"), null);
    assert.equal(payPeriodContaining("2026-12-16").start, "2026-12-14");
    assert.equal(shiftPayPeriod(payPeriodContaining("2026-12-16"), -1).start, "2026-12-07");
    assert.equal(
      timesheetsRedirect("tab=period&week=2026-12-14"),
      "/timesheets?week=2026-12-14",
    );
    assert.equal(timePageRedirect("tab=receipts"), "/expenses");
    assert.equal(timePageRedirect("tab=jobs"), "/?tab=margins");
  });
});
