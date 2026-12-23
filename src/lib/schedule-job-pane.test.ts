import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { screenLoadPlan } from "./workspace/screen-plan.ts";

const pane = readFileSync(
  new URL("../components/schedule/JobRightNav.tsx", import.meta.url),
  "utf8",
);
const schedule = readFileSync(
  new URL("../components/schedule/SchedulePage.tsx", import.meta.url),
  "utf8",
);
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const store = readFileSync(
  new URL("./workspace/store.ts", import.meta.url),
  "utf8",
);

describe("schedule job pane", () => {
  it("keeps the pane mounted on day, week, and month with Open job", () => {
    assert.match(schedule, /view === "day" \|\| view === "week" \|\| view === "month"/);
    assert.match(schedule, /has-job-nav/);
    assert.doesNotMatch(schedule, /selectedJob && \(view === "day"/);
    assert.match(pane, /Open job/);
    assert.match(pane, /jobHref/);
    assert.doesNotMatch(pane, /Open visit/);
    assert.doesNotMatch(pane, /\/schedule\/\$\{/);
    assert.match(pane, /Select a job on the schedule/);
    assert.match(css, /\.schedule-page\.has-job-nav/);
    assert.match(css, /padding-right: 376px/);
  });

  it("shows stored office details and reuses note edits", () => {
    for (const label of [
      "Customer",
      "Contact",
      "Site",
      "When",
      "Team",
      "Status",
      "Priority",
      "Line items",
      "Quote",
      "Invoice",
      "Billing",
      "Instructions",
      "Internal notes",
      "Crew notes",
      "Access notes",
    ]) {
      assert.match(pane, new RegExp(label));
    }
    assert.match(pane, /updateVisitFields/);
    assert.match(pane, /upsertJob/);
    assert.match(pane, /rescheduleJobToSlot/);
    assert.match(pane, /resizeJobWindow/);
    assert.match(pane, /techFitsSlot/);
    assert.match(pane, /availableDates/);
    assert.match(pane, /availableStartTimes/);
    assert.match(pane, /dateOptions/);
    assert.match(pane, /timeOptions/);
    assert.match(pane, /onBlur=\{\(\) => commitWhenInputs\(\)\}/);
    assert.match(pane, /onBlur=\{\(event\) => saveNotes/);
    assert.match(pane, /flushRef\.current\(\)/);
    assert.match(pane, /onDemand: false/);
    assert.doesNotMatch(pane, /businessUnit|QuickBooks|arrival window/i);
  });

  it("loads invoices for the selected schedule job", () => {
    const plan = screenLoadPlan(
      "/jobs",
      "view=day&date=2026-12-02&job=job-muse-tue-a",
    );
    assert.equal(plan?.scope.invoices.kind, "job");
    if (plan?.scope.invoices.kind === "job") {
      assert.equal(plan.scope.invoices.jobId, "job-muse-tue-a");
    }
    const empty = screenLoadPlan("/jobs", "view=day&date=2026-12-02");
    assert.equal(empty?.scope.invoices.kind, "none");
  });

  it("loads the pane date range and on-demand jobs when a job is open", () => {
    assert.match(store, /loadPaneAvailabilityJobs/);
    assert.match(store, /range-or-on-demand/);
    assert.match(store, /paneAvailabilityRange/);
    assert.match(pane, /paneJobsReady/);
    assert.match(pane, /paneAvailability\.status === "error"/);
    assert.match(store, /beginStoreLoad\(scope\)/);
    assert.match(store, /loadClock,\s*\);\s*setPaneAvailability\(readyKey/);
    assert.match(pane, /text !== previous\.date \? text : job\.date/);
    assert.match(pane, /current\.notes !== previous\.notes/);
    assert.match(pane, /notes: current\.notes/);
    assert.match(pane, /visitNotes: current\.visitNotes/);
  });
});
