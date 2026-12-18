import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBillingGateExempt, isBillingReadMethod } from "./gate-paths.ts";

describe("billing gate paths", () => {
  it("lets a canceled workspace reach Profile billing and portal pay", () => {
    assert.equal(isBillingGateExempt("/profile"), true);
    assert.equal(isBillingGateExempt("/api/billing/checkout"), true);
    assert.equal(isBillingGateExempt("/api/portal/invoices/inv_1/checkout"), true);
    assert.equal(isBillingGateExempt("/api/integrations/twilio/status"), true);
    assert.equal(isBillingGateExempt("/portal/invoices"), true);
  });

  it("gates writes on the rest of the app", () => {
    assert.equal(isBillingGateExempt("/jobs"), false);
    assert.equal(isBillingGateExempt("/api/ai/ask"), false);
    assert.equal(isBillingGateExempt("/invoices"), false);
  });

  it("treats GET as a read so canceled workspaces stay readable", () => {
    assert.equal(isBillingReadMethod("GET"), true);
    assert.equal(isBillingReadMethod("POST"), false);
  });
});
