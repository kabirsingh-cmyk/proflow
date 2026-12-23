import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  canSeeJobListPrice,
  canSeeJobsNav,
  capabilityForJobsView,
  dispatchRedirect,
  homeBoardRedirect,
  jobsHrefForRole,
  jobsViewsForRole,
  parseJobsView,
  scheduleHrefForRole,
  scheduleRedirect,
} from "./jobs-page.ts";

describe("jobs redirects", () => {
  it("sends the schedule board to Jobs and keeps the query string", () => {
    assert.equal(scheduleRedirect(), "/jobs?view=day");
    assert.equal(scheduleRedirect("view=week"), "/jobs?view=week");
    assert.equal(
      scheduleRedirect("view=dispatch&date=2026-12-20"),
      "/jobs?view=dispatch&date=2026-12-20",
    );
    assert.equal(
      scheduleRedirect("date=2026-12-20&search=chen"),
      "/jobs?date=2026-12-20&search=chen&view=day",
    );
  });

  it("sends Home board links to Jobs only when a view is present", () => {
    assert.equal(homeBoardRedirect(), null);
    assert.equal(homeBoardRedirect("date=2026-12-20"), null);
    assert.equal(
      homeBoardRedirect("view=day&date=2026-12-20"),
      "/jobs?view=day&date=2026-12-20",
    );
    assert.equal(homeBoardRedirect("view=month"), "/jobs?view=month");
  });

  it("sends dispatch to the Jobs dispatch board", () => {
    assert.equal(dispatchRedirect(), "/jobs?view=dispatch");
    assert.equal(
      dispatchRedirect("date=2026-12-20"),
      "/jobs?date=2026-12-20&view=dispatch",
    );
  });
});

describe("jobs views by role", () => {
  it("shows list, day, week, month, and dispatch to owner and office", () => {
    for (const role of ["owner", "office"] as const) {
      assert.deepEqual(jobsViewsForRole(role), [
        "list",
        "day",
        "week",
        "month",
        "dispatch",
      ]);
      assert.equal(jobsHrefForRole(role), "/jobs?view=list", role);
      assert.equal(scheduleHrefForRole(role), "/jobs?view=day", role);
      assert.equal(scheduleHrefForRole(role, "week"), "/jobs?view=week", role);
      assert.equal(scheduleHrefForRole(role, "month"), "/jobs?view=month", role);
      assert.equal(canSeeJobsNav(role), true, role);
      assert.equal(parseJobsView(null, jobsViewsForRole(role)), "day", role);
    }
  });

  it("hides dispatch from a field tech and still opens Day", () => {
    const views = jobsViewsForRole("tech");
    assert.deepEqual(views, ["list", "day", "week", "month"]);
    assert.equal(parseJobsView("dispatch", views), "day");
    assert.equal(parseJobsView("list", views), "list");
    assert.equal(capabilityForJobsView("list"), "nav.jobs");
    assert.equal(capabilityForJobsView("day"), "nav.schedule");
    assert.equal(capabilityForJobsView("dispatch"), "nav.dispatch");
  });

  it("shows job prices to owner, admin, and office, and hides them from a tech", () => {
    for (const role of ["owner", "admin", "office"] as const) {
      assert.equal(canSeeJobListPrice(role), true, role);
    }
    assert.equal(canSeeJobListPrice("tech"), false);
  });

  it("keeps an old Jobs list drill on the list", () => {
    const views = jobsViewsForRole("owner");
    assert.equal(
      parseJobsView(null, views, "from=2026-12-01&to=2026-12-20&status=done"),
      "list",
    );
    assert.equal(parseJobsView("day", views, "from=2026-12-01"), "day");
  });

  it("opens a jobs list row to the same visit the title opens", () => {
    const list = readFileSync(
      new URL("../components/schedule/JobsList.tsx", import.meta.url),
      "utf8",
    );
    const board = readFileSync(
      new URL("../components/schedule/JobsBoardList.tsx", import.meta.url),
      "utf8",
    );
    assert.match(list, /ClickableRow/);
    assert.match(list, /href=\{`\/jobs\/\$\{job\.id\}`\}/);
    assert.match(board, /ClickableRow/);
    assert.match(board, /onOpen=\{\(\) => onOpenJob\(job\.id\)\}/);
  });
});
