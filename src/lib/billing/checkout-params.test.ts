import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { subscriptionCheckoutSessionParams } from "./checkout-params.ts";
import { priceIdForPlan } from "./plans.ts";

describe("subscription Checkout params", () => {
  it("builds a platform subscription session without a connected account", () => {
    const params = subscriptionCheckoutSessionParams({
      workspaceId: "11111111-1111-1111-1111-111111111111",
      planId: "core",
      priceId: "price_core_test",
      appUrl: "https://www.jobsflow.io",
      customerId: "cus_test",
    });
    assert.equal(params.mode, "subscription");
    assert.equal(params.client_reference_id, "11111111-1111-1111-1111-111111111111");
    assert.deepEqual(params.metadata, {
      type: "subscription",
      workspace_id: "11111111-1111-1111-1111-111111111111",
      plan: "core",
    });
    assert.deepEqual(params.subscription_data.metadata, {
      type: "subscription",
      workspace_id: "11111111-1111-1111-1111-111111111111",
      plan: "core",
    });
    assert.equal(
      params.success_url,
      "https://www.jobsflow.io/profile?billing=success#billing",
    );
    assert.equal(
      params.cancel_url,
      "https://www.jobsflow.io/profile?billing=cancel#billing",
    );
    assert.equal("stripeAccount" in params, false);
  });

  it("reads price ids from env, not from code", () => {
    const previous = process.env.STRIPE_PRICE_CORE_MONTHLY;
    process.env.STRIPE_PRICE_CORE_MONTHLY = "price_from_env";
    try {
      assert.equal(priceIdForPlan("core"), "price_from_env");
    } finally {
      if (previous === undefined) delete process.env.STRIPE_PRICE_CORE_MONTHLY;
      else process.env.STRIPE_PRICE_CORE_MONTHLY = previous;
    }
  });
});
