import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  planChangeAlreadyApplied,
  subscriptionPlanChangeItems,
} from "./plan-change.ts";

describe("subscription plan change", () => {
  it("swaps the plan and extra-user items to the matching annual prices", () => {
    const items = subscriptionPlanChangeItems({
      items: [
        {
          id: "si_plan",
          lookupKey: "jobsflow_core_monthly",
          quantity: 1,
        },
        {
          id: "si_extra",
          lookupKey: "jobsflow_extra_user_monthly",
          quantity: 2,
        },
      ],
      planPriceId: "price_grow_annual",
      extraUserPriceId: "price_extra_annual",
      extraQuantity: 2,
    });

    assert.deepEqual(items, [
      { id: "si_plan", price: "price_grow_annual", quantity: 1 },
      { id: "si_extra", price: "price_extra_annual", quantity: 2 },
    ]);
  });

  it("keeps a single-item subscription on the new plan price", () => {
    const items = subscriptionPlanChangeItems({
      items: [
        {
          id: "si_plan",
          lookupKey: "jobsflow_connect_monthly",
          quantity: 1,
        },
      ],
      planPriceId: "price_connect_annual",
      extraUserPriceId: "price_extra_annual",
      extraQuantity: 0,
    });

    assert.deepEqual(items, [
      { id: "si_plan", price: "price_connect_annual", quantity: 1 },
    ]);
  });

  it("treats the current plan and extra-user interval as unchanged", () => {
    assert.equal(
      planChangeAlreadyApplied({
        items: [
          {
            id: "si_plan",
            lookupKey: "jobsflow_grow_annual",
            quantity: 1,
          },
          {
            id: "si_extra",
            lookupKey: "jobsflow_extra_user_annual",
            quantity: 1,
          },
        ],
        planLookupKey: "jobsflow_grow_annual",
        extraUserLookupKey: "jobsflow_extra_user_annual",
        extraQuantity: 1,
      }),
      true,
    );
  });
});
