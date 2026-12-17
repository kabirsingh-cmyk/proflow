import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkoutTrialEndUnix,
  subscriptionCheckoutSessionParams,
} from "./checkout-params.ts";

describe("subscription Checkout params", () => {
  it("builds a platform subscription session without a connected account", () => {
    const params = subscriptionCheckoutSessionParams({
      workspaceId: "11111111-1111-1111-1111-111111111111",
      planId: "core",
      interval: "monthly",
      planPriceId: "price_core_test",
      extraUserPriceId: "price_extra_monthly",
      userCount: 1,
      appUrl: "https://www.jobsflow.io",
      customerId: "cus_test",
    });
    assert.equal(params.mode, "subscription");
    assert.equal(params.client_reference_id, "11111111-1111-1111-1111-111111111111");
    assert.deepEqual(params.metadata, {
      type: "subscription",
      workspace_id: "11111111-1111-1111-1111-111111111111",
      plan: "core",
      interval: "monthly",
    });
    assert.deepEqual(params.subscription_data.metadata, {
      type: "subscription",
      workspace_id: "11111111-1111-1111-1111-111111111111",
      plan: "core",
      interval: "monthly",
    });
    assert.deepEqual(params.line_items, [
      { price: "price_core_test", quantity: 1 },
    ]);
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

  it("adds the matching extra-user price and keeps a trial end", () => {
    const params = subscriptionCheckoutSessionParams({
      workspaceId: "11111111-1111-1111-1111-111111111111",
      planId: "grow",
      interval: "annual",
      planPriceId: "price_grow_annual",
      extraUserPriceId: "price_extra_annual",
      userCount: 3,
      appUrl: "https://preview.example.test",
      customerId: "cus_test",
      trialEndUnix: 1_800_000_000,
    });
    assert.deepEqual(params.line_items, [
      { price: "price_grow_annual", quantity: 1 },
      { price: "price_extra_annual", quantity: 2 },
    ]);
    assert.equal(params.subscription_data.trial_end, 1_800_000_000);
  });

  it("omits a trial end that Stripe would reject as too soon", () => {
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    assert.equal(checkoutTrialEndUnix(soon), null);
    const later = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    assert.equal(typeof checkoutTrialEndUnix(later), "number");
  });
});
