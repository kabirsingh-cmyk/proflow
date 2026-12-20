import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capabilityForPath } from "./permissions.ts";
import {
  canSeeJobMarginsTab,
  canSeeTimeNav,
  expensesRedirect,
  parseTimeTab,
  timeHrefForRole,
  timeTabsForRole,
  timesheetsRedirect,
} from "./time-page.ts";

describe("time and expense redirects", () => {
  it("sends the old timesheets page to Time", () => {
    assert.equal(timesheetsRedirect(), "/time");
  });

  it("keeps the pay period tab and the original query string", () => {
    assert.equal(
      timesheetsRedirect("tab=period&week=2026-12-14"),
      "/time?tab=period&week=2026-12-14",
    );
  });

  it("sends the old entries tab to the Time tab", () => {
    assert.equal(timesheetsRedirect("tab=entries&q=kim"), "/time?q=kim");
  });

  it("sends the old job margins tab to Insights", () => {
    assert.equal(timesheetsRedirect("tab=jobs"), "/insights?tab=margins");
    assert.equal(
      timesheetsRedirect({ tab: "jobs", job: "job-1" }),
      "/insights?job=job-1&tab=margins",
    );
  });

  it("sends the old expenses page to the receipts tab", () => {
    assert.equal(expensesRedirect(), "/time?tab=receipts");
    assert.equal(
      expensesRedirect("q=filter&tab=catalog"),
      "/time?q=filter&tab=receipts",
    );
  });
});

describe("time tabs by role", () => {
  it("shows Time, Pay period, and Receipts to owner, office, and tech", () => {
    for (const role of ["owner", "office", "tech"] as const) {
      assert.deepEqual(timeTabsForRole(role), ["time", "period", "receipts"], role);
      assert.equal(canSeeTimeNav(role), true, role);
      assert.equal(timeHrefForRole(role), "/time", role);
    }
  });

  it("shows the Job margins tab to office roles and hides it from a field tech", () => {
    assert.equal(canSeeJobMarginsTab("owner"), true);
    assert.equal(canSeeJobMarginsTab("office"), true);
    assert.equal(canSeeJobMarginsTab("tech"), false);
  });

  it("keeps the old timesheets and expenses paths on their own capabilities", () => {
    assert.equal(capabilityForPath("/time"), null);
    assert.equal(capabilityForPath("/timesheets"), "nav.timesheets");
    assert.equal(capabilityForPath("/expenses"), "nav.expenses");
  });

  it("falls back to the first allowed tab", () => {
    assert.equal(parseTimeTab("receipts", ["time", "period"]), "time");
    assert.equal(parseTimeTab("entries", ["time", "period", "receipts"]), "time");
    assert.equal(parseTimeTab("period", ["time", "period", "receipts"]), "period");
  });
});
