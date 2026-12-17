import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extraUserLookupKey,
  extraUserQuantity,
  planFromLookupKey,
  planLookupKey,
} from "./plans.ts";

describe("billing lookup keys", () => {
  it("uses the extra-user price that matches the plan interval", () => {
    assert.equal(planLookupKey("core", "monthly"), "jobsflow_core_monthly");
    assert.equal(planLookupKey("grow", "annual"), "jobsflow_grow_annual");
    assert.equal(extraUserLookupKey("monthly"), "jobsflow_extra_user_monthly");
    assert.equal(extraUserLookupKey("annual"), "jobsflow_extra_user_annual");
  });

  it("maps a plan lookup key back to plan and interval", () => {
    assert.deepEqual(planFromLookupKey("jobsflow_connect_annual"), {
      plan: "connect",
      interval: "annual",
    });
    assert.equal(planFromLookupKey("jobsflow_extra_user_monthly"), null);
  });

  it("bills users beyond the included seat", () => {
    assert.equal(extraUserQuantity(1), 0);
    assert.equal(extraUserQuantity(3), 2);
    assert.equal(extraUserQuantity(0), 0);
  });
});
