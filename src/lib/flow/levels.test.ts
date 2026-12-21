import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FLOW_LEVELS, flowToolRequiresApproval, getFlowLevel } from "./levels.ts";
import { assertApprovedWrite } from "./po-rules.ts";
import { createDraftPurchaseOrder } from "./server/purchase-orders.ts";
import type { FlowContext } from "./context.ts";

const ctx: FlowContext = { orgId: "org-a", userId: "user-a", role: "office" };

describe("flow levels", () => {
  it("keeps draft_purchase_order on approve and the auto tools on auto", () => {
    assert.equal(getFlowLevel("check_stock"), "auto");
    assert.equal(getFlowLevel("create_quote"), "auto");
    assert.equal(FLOW_LEVELS.draft_purchase_order, "approve");
    assert.equal(flowToolRequiresApproval("draft_purchase_order"), true);
    assert.equal(flowToolRequiresApproval("check_stock"), false);
  });

  it("draft_purchase_order never writes before approval", async () => {
    assert.throws(() => assertApprovedWrite(false), /before approval/);
    let inserts = 0;
    const sb = {
      from() {
        return {
          insert() {
            inserts += 1;
            return this;
          },
          select() {
            return this;
          },
          eq() {
            return this;
          },
          limit() {
            return this;
          },
          maybeSingle: async () => ({ data: null, error: null }),
          then(resolve: (value: { data: unknown[]; error: null }) => unknown) {
            return Promise.resolve({ data: [], error: null }).then(resolve);
          },
        };
      },
    };
    await assert.rejects(
      () =>
        createDraftPurchaseOrder(sb as never, ctx, {
          supplier: "Johnstone",
          lines: [{ item: "contactor", qty: 3 }],
          approved: false,
        }),
      /before approval/,
    );
    assert.equal(inserts, 0);
  });
});
