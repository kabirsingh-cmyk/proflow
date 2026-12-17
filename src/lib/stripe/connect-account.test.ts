import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { standardConnectAccountParams } from "./connect-account.ts";
import { jobPaymentIds, jobPaymentMetadata } from "./job-payment.ts";

describe("Standard Connect account params", () => {
  it("creates a Standard account where Stripe owns losses and the dashboard", () => {
    const params = standardConnectAccountParams("org_1");
    assert.equal("type" in params, false);
    assert.deepEqual(params.controller, {
      losses: { payments: "stripe" },
      fees: { payer: "account" },
      stripe_dashboard: { type: "full" },
      requirement_collection: "stripe",
    });
    assert.equal(params.capabilities?.card_payments?.requested, true);
    assert.equal(params.metadata?.jobsflow_org_id, "org_1");
  });
});

describe("job payment metadata", () => {
  it("sets the job_payment keys the webhook records", () => {
    assert.deepEqual(
      jobPaymentMetadata({
        workspaceId: "ws_1",
        invoiceId: "inv_1",
        customerId: "cus_1",
      }),
      {
        type: "job_payment",
        invoice_id: "inv_1",
        workspace_id: "ws_1",
        jobsflow_customer_id: "cus_1",
      },
    );
  });

  it("reads current and legacy invoice payment metadata", () => {
    assert.deepEqual(
      jobPaymentIds({
        type: "job_payment",
        invoice_id: "inv_1",
        workspace_id: "ws_1",
      }),
      { workspaceId: "ws_1", invoiceId: "inv_1" },
    );
    assert.deepEqual(
      jobPaymentIds({
        jobsflow_org_id: "ws_1",
        jobsflow_invoice_id: "inv_1",
      }),
      { workspaceId: "ws_1", invoiceId: "inv_1" },
    );
    assert.equal(
      jobPaymentIds({ type: "subscription", workspace_id: "ws_1" }),
      null,
    );
  });
});
