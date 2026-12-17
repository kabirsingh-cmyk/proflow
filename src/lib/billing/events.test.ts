import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isConnectStripeEvent,
  isSubscriptionCheckoutSession,
} from "./events.ts";

describe("billing vs Connect event routing", () => {
  it("treats event.account as a Connect payment, never a subscription", () => {
    assert.equal(isConnectStripeEvent("acct_shop"), true);
    assert.equal(isConnectStripeEvent(undefined), false);
    assert.equal(isConnectStripeEvent(""), false);
  });

  it("recognizes platform subscription Checkout metadata", () => {
    assert.equal(
      isSubscriptionCheckoutSession({
        mode: "subscription",
        metadata: { type: "subscription" },
      }),
      true,
    );
    assert.equal(
      isSubscriptionCheckoutSession({
        mode: "payment",
        metadata: { type: "subscription" },
      }),
      false,
    );
    assert.equal(
      isSubscriptionCheckoutSession({
        mode: "subscription",
        metadata: { jobsflow_org_id: "org" },
      }),
      false,
    );
  });
});
