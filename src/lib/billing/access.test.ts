import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  subscriptionAllowsAccess,
  subscriptionShowsPastDueBanner,
} from "./access.ts";

describe("subscription access", () => {
  it("grandfathers shops with no subscription row", () => {
    assert.equal(subscriptionAllowsAccess(null), true);
    assert.equal(subscriptionAllowsAccess(undefined), true);
    assert.equal(subscriptionAllowsAccess("none"), true);
  });

  it("keeps active, trialing, and past_due workspaces open", () => {
    assert.equal(subscriptionAllowsAccess("active"), true);
    assert.equal(subscriptionAllowsAccess("trialing"), true);
    assert.equal(subscriptionAllowsAccess("past_due"), true);
    assert.equal(subscriptionShowsPastDueBanner("past_due"), true);
    assert.equal(subscriptionShowsPastDueBanner("active"), false);
  });

  it("denies canceled and unpaid workspaces", () => {
    assert.equal(subscriptionAllowsAccess("canceled"), false);
    assert.equal(subscriptionAllowsAccess("unpaid"), false);
    assert.equal(subscriptionAllowsAccess("incomplete"), false);
    assert.equal(subscriptionAllowsAccess("paused"), false);
  });
});
