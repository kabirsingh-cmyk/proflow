import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertJobAllowsPurchaseOrder } from "./po-rules.ts";
import type { FlowContext } from "./context.ts";

const ctx: FlowContext = { orgId: "org-a", userId: "user-a", role: "office" };

function sbWith(opts: { job: boolean; accepted: boolean }) {
  return {
    from(table: string) {
      const api: Record<string, unknown> = {};
      const chain = () => api;
      api.select = () => chain();
      api.eq = () => chain();
      api.maybeSingle = async () => {
        if (table === "jobs") {
          return { data: opts.job ? { id: "job-1", title: "RTU" } : null, error: null };
        }
        return { data: null, error: null };
      };
      api.then = (resolve: (value: { data: unknown[]; error: null }) => unknown) => {
        const data =
          table === "quotes" && opts.accepted
            ? [{ id: "quo-1", status: "accepted", converted_job_id: "job-1" }]
            : [];
        return Promise.resolve({ data, error: null }).then(resolve);
      };
      return api;
    },
  };
}

describe("draft_purchase_order job rule", () => {
  it("refuses a job with no approved quote", async () => {
    const result = await assertJobAllowsPurchaseOrder(sbWith({ job: true, accepted: false }) as never, ctx, {
      jobId: "job-1",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /no approved quote/i);
  });

  it("allows warranty and stock without an approved quote", async () => {
    const warranty = await assertJobAllowsPurchaseOrder(
      sbWith({ job: true, accepted: false }) as never,
      ctx,
      { jobId: "job-1", exception: "warranty" },
    );
    const stock = await assertJobAllowsPurchaseOrder(
      sbWith({ job: true, accepted: false }) as never,
      ctx,
      { jobId: "job-1", exception: "stock" },
    );
    assert.equal(warranty.ok, true);
    assert.equal(stock.ok, true);
  });

  it("allows a job that already has an accepted quote", async () => {
    const result = await assertJobAllowsPurchaseOrder(
      sbWith({ job: true, accepted: true }) as never,
      ctx,
      { jobId: "job-1" },
    );
    assert.equal(result.ok, true);
  });
});
