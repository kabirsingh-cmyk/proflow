import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dashboardInsightsPlan, screenLoadPlan } from "./workspace/screen-plan.ts";
import { todayIsoDate } from "./schedule.ts";

describe("dashboard screen load plans", () => {
  it("keeps the light Today plan for /", () => {
    const plan = screenLoadPlan("/", "");
    assert.ok(plan);
    assert.deepEqual(plan.scope.jobs, { kind: "date", date: todayIsoDate() });
    assert.deepEqual(plan.scope.invoices, { kind: "drafts" });
    assert.equal(plan.scope.customers.kind, "none");
    assert.equal(plan.scope.payments, false);
    assert.deepEqual(plan.replace, {});
    assert.equal(plan.invoicesComplete, false);
  });

  it("gives /insights an empty plan", () => {
    const plan = screenLoadPlan("/insights", "tab=margins");
    assert.ok(plan);
    assert.equal(plan.scope.jobs.kind, "none");
    assert.equal(plan.scope.invoices.kind, "none");
    assert.equal(plan.scope.customers.kind, "none");
    assert.equal(plan.scope.payments, false);
  });

  it("loads the full Insights rows only in the background plan", () => {
    const plan = dashboardInsightsPlan();
    assert.equal(plan.scope.jobs.kind, "all");
    assert.equal(plan.scope.invoices.kind, "all");
    assert.equal(plan.scope.customers.kind, "all");
    assert.equal(plan.scope.payments, true);
    assert.equal(plan.scope.quotes.kind, "all");
    assert.equal(plan.scope.requests.kind, "all");
    assert.equal(plan.scope.agreements, true);
    assert.equal(plan.invoicesComplete, true);
  });

  it("loads invoices for the not-invoiced jobs list only", () => {
    const list = screenLoadPlan("/jobs", "view=list&uninvoiced=1");
    assert.equal(list?.scope.invoices.kind, "all");
    assert.equal(list?.scope.agreements, true);
    assert.equal(screenLoadPlan("/jobs", "view=list")?.scope.invoices.kind, "none");
  });
});
