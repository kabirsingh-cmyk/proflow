import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildExpenseCategorizeCandidate,
  buildJobCostGapCandidate,
  expenseCategorizeFingerprint,
  expenseJobCostGapFingerprint,
  suggestExpenseCategory,
  suggestJobForExpense,
} from "./expense-build.ts";

describe("expense categorize helpers", () => {
  it("fingerprints are stable", () => {
    assert.equal(
      expenseCategorizeFingerprint("exp-1"),
      "expense.categorize:exp-1",
    );
    assert.equal(
      expenseJobCostGapFingerprint("job-1"),
      "expense.job_cost_gap:job-1",
    );
  });

  it("suggests Parts for Johnstone receipts", () => {
    assert.equal(
      suggestExpenseCategory({
        vendor: "Johnstone Supply",
        lineHints: [{ description: "MERV-13 filter", productCode: "FLT" }],
        currentCategory: "",
      }),
      "Parts",
    );
  });

  it("skips category when already set", () => {
    assert.equal(
      suggestExpenseCategory({
        vendor: "Johnstone Supply",
        currentCategory: "Parts",
      }),
      null,
    );
  });

  it("matches a job only when the receipt text matches it", () => {
    const match = suggestJobForExpense({
      vendor: "Johnstone Supply",
      notes: "filters for RTU",
      lineHints: [{ description: "RTU belt A54" }],
      jobs: [
        {
          id: "job-chen-mow",
          title: "RTU filter + belt PM",
          service: "HVAC",
          notes: "Morning window",
          internalNotes: "Bring MERV-13 filters",
          status: "en_route",
          customerId: "cus-chen",
          customerName: "Chen",
          date: "2026-12-02",
        },
      ],
    });
    assert.ok(match);
    assert.equal(match!.job.id, "job-chen-mow");
  });

  it("does not suggest an open job when the receipt text matches nothing", () => {
    const match = suggestJobForExpense({
      vendor: "Shell",
      notes: "fuel",
      jobs: [
        {
          id: "job-open",
          title: "Lobby visit",
          service: "HVAC",
          notes: "Morning window",
          internalNotes: null,
          status: "scheduled",
          customerId: "cus-1",
          customerName: "North",
          date: "2026-12-02",
        },
      ],
    });
    assert.equal(match, null);
  });

  it("builds categorize when job or category changes", () => {
    const built = buildExpenseCategorizeCandidate({
      expenseId: "exp-x",
      vendor: "Johnstone Supply",
      totalCents: 6240,
      currentCategory: "",
      currentJobId: null,
      proposedCategory: "Parts",
      proposedJobId: "job-chen-mow",
      proposedJobTitle: "RTU filter + belt PM",
      matchReason: "Matched rtu on RTU filter + belt PM",
    });
    assert.ok(built);
    assert.equal(built!.fingerprint, "expense.categorize:exp-x");
    assert.match(built!.payload.title, /Johnstone/);
  });

  it("skips categorize when nothing changes", () => {
    assert.equal(
      buildExpenseCategorizeCandidate({
        expenseId: "exp-x",
        vendor: "Johnstone",
        totalCents: 100,
        currentCategory: "Parts",
        currentJobId: "job-1",
        proposedCategory: "Parts",
        proposedJobId: "job-1",
        proposedJobTitle: "Visit",
      }),
      null,
    );
  });
});

describe("job-cost gap helpers", () => {
  it("flags when costs exceed billable by min gap and pct", () => {
    const built = buildJobCostGapCandidate({
      jobId: "job-chen-mow",
      jobTitle: "RTU filter + belt PM",
      customerId: "cus-chen",
      customerName: "Chen",
      billableCents: 12500,
      billableSource: "job_price",
      expensesCostCents: 18645,
      laborCostCents: 0,
      partsCostCents: 0,
    });
    assert.ok(built);
    assert.equal(built!.payload.gapCents, 6145);
    assert.equal(built!.fingerprint, "expense.job_cost_gap:job-chen-mow");
  });

  it("requires linked expenses", () => {
    assert.equal(
      buildJobCostGapCandidate({
        jobId: "job-1",
        jobTitle: "Visit",
        customerId: null,
        customerName: "Customer",
        billableCents: 10000,
        billableSource: "job_price",
        expensesCostCents: 0,
        laborCostCents: 20000,
      }),
      null,
    );
  });

  it("ignores tiny gaps", () => {
    assert.equal(
      buildJobCostGapCandidate({
        jobId: "job-1",
        jobTitle: "Visit",
        customerId: null,
        customerName: "Customer",
        billableCents: 10000,
        billableSource: "job_price",
        expensesCostCents: 500,
        laborCostCents: 0,
      }),
      null,
    );
  });
});
