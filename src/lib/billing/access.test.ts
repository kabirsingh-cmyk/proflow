import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  billingAccessLevel,
  effectiveBillingStatus,
  subscriptionShowsPastDueBanner,
} from "./access.ts";

describe("subscription access", () => {
  it("keeps an in-app trial writable until trial_ends_at", () => {
    const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    assert.equal(
      billingAccessLevel({ status: "trialing", trialEndsAt: future }),
      "full",
    );
    assert.equal(
      effectiveBillingStatus({ status: "trialing", trialEndsAt: future }),
      "trialing",
    );
  });

  it("makes an expired trial with no subscription read-only", () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    assert.equal(
      effectiveBillingStatus({ status: "trialing", trialEndsAt: past }),
      "expired",
    );
    assert.equal(
      billingAccessLevel({ status: "trialing", trialEndsAt: past }),
      "readonly",
    );
  });

  it("keeps active writable and past_due in grace", () => {
    assert.equal(billingAccessLevel({ status: "active" }), "full");
    assert.equal(billingAccessLevel({ status: "past_due" }), "grace");
    assert.equal(subscriptionShowsPastDueBanner("past_due"), true);
    assert.equal(subscriptionShowsPastDueBanner("active"), false);
  });

  it("makes canceled workspaces read-only", () => {
    assert.equal(billingAccessLevel({ status: "canceled" }), "readonly");
    assert.equal(billingAccessLevel({ status: "unpaid" }), "readonly");
  });

  it("fails open when no subscription row exists", () => {
    assert.equal(billingAccessLevel({ status: null }), "full");
  });

  it("keeps an existing workspace open when trial_ends_at is null", () => {
    assert.equal(
      billingAccessLevel({ status: "none", trialEndsAt: null }),
      "full",
    );
    assert.equal(
      effectiveBillingStatus({ status: "trialing", trialEndsAt: null }),
      "trialing",
    );
  });
});
