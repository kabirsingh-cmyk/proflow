import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capabilityForPath } from "./permissions.ts";
import {
  canSeeTimeNav,
  expensesRedirect,
  parseTimesheetTab,
  timeHrefForRole,
  timePageRedirect,
  timesheetTabsForRole,
  timesheetsRedirect,
} from "./time-page.ts";

describe("time and expense redirects", () => {
  it("sends the old Time page to Timesheets", () => {
    assert.equal(timePageRedirect(), "/timesheets");
    assert.equal(timePageRedirect("q=kim"), "/timesheets?q=kim");
  });

  it("keeps the pay period tab on Timesheets", () => {
    assert.equal(
      timePageRedirect("tab=period&week=2026-12-14"),
      "/timesheets?tab=period&week=2026-12-14",
    );
  });

  it("sends the receipts tab to Expenses", () => {
    assert.equal(timePageRedirect("tab=receipts"), "/expenses");
    assert.equal(
      timePageRedirect("q=filter&tab=receipts"),
      "/expenses?q=filter",
    );
  });

  it("sends the old job margins tab to Dashboard", () => {
    assert.equal(timePageRedirect("tab=jobs"), "/?tab=margins");
    assert.equal(timesheetsRedirect("tab=jobs"), "/?tab=margins");
    assert.equal(
      timesheetsRedirect({ tab: "jobs", job: "job-1" }),
      "/?job=job-1&tab=margins",
    );
  });

  it("keeps Timesheets and Expenses on their own pages", () => {
    assert.equal(timesheetsRedirect(), "/timesheets");
    assert.equal(
      timesheetsRedirect("tab=period&week=2026-12-14"),
      "/timesheets?tab=period&week=2026-12-14",
    );
    assert.equal(expensesRedirect(), "/expenses");
    assert.equal(expensesRedirect("q=filter&tab=receipts"), "/expenses?q=filter");
  });
});

describe("timesheet tabs by role", () => {
  it("shows Timesheets and Pay period to owner, office, and tech", () => {
    for (const role of ["owner", "office", "tech"] as const) {
      assert.deepEqual(timesheetTabsForRole(role), ["timesheets", "period"], role);
      assert.equal(canSeeTimeNav(role), true, role);
      assert.equal(timeHrefForRole(role), "/timesheets", role);
    }
  });

  it("keeps timesheets and expenses paths on their own capabilities", () => {
    assert.equal(capabilityForPath("/timesheets"), "nav.timesheets");
    assert.equal(capabilityForPath("/expenses"), "nav.expenses");
    assert.equal(capabilityForPath("/time"), null);
  });

  it("falls back to the first allowed tab", () => {
    assert.equal(parseTimesheetTab("period", ["timesheets", "period"]), "period");
    assert.equal(parseTimesheetTab("receipts", ["timesheets", "period"]), "timesheets");
  });
});
