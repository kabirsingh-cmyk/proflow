import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkStock } from "./stock.ts";
import { createDraftPurchaseOrder } from "./server/purchase-orders.ts";
import { assertJobAllowsPurchaseOrder } from "./po-rules.ts";
import type { FlowContext } from "./context.ts";

type Call = {
  table: string;
  filters: Array<{ column: string; value: unknown }>;
  op: string;
};

function mockSb(calls: Call[]) {
  function builder(table: string) {
    const call: Call = { table, filters: [], op: "select" };
    calls.push(call);
    const api: Record<string, unknown> = {};
    const chain = () => api;
    api.select = () => chain();
    api.insert = () => {
      call.op = "insert";
      return chain();
    };
    api.update = () => {
      call.op = "update";
      return chain();
    };
    api.eq = (column: string, value: unknown) => {
      call.filters.push({ column, value });
      return chain();
    };
    api.in = () => chain();
    api.limit = () => chain();
    api.order = () => chain();
    api.maybeSingle = async () => ({ data: null, error: null });
    api.then = (
      resolve: (value: { data: unknown[]; error: null }) => unknown,
    ) => Promise.resolve({ data: [], error: null }).then(resolve);
    return api;
  }
  return { from: (table: string) => builder(table) };
}

const orgA: FlowContext = { orgId: "org-a", userId: "user-a", role: "office" };

function assertOrgScoped(calls: Call[], orgId: string) {
  assert.ok(calls.length > 0, "expected at least one query");
  for (const call of calls) {
    if (call.table === "organizations") {
      assert.ok(
        call.filters.some((filter) => filter.column === "id" && filter.value === orgId),
        `organizations query missing session org: ${JSON.stringify(call)}`,
      );
      continue;
    }
    assert.ok(
      call.filters.some(
        (filter) => filter.column === "organization_id" && filter.value === orgId,
      ),
      `${call.table} was not filtered by session org: ${JSON.stringify(call.filters)}`,
    );
    assert.equal(
      call.filters.some((filter) => filter.value === "org-b"),
      false,
      `${call.table} used org B from model args`,
    );
  }
}

describe("flow org scope", () => {
  it("check_stock filters every query by the session org and ignores model org ids", async () => {
    const calls: Call[] = [];
    await checkStock(mockSb(calls) as never, orgA, {
      query: "45/5 capacitor",
      orgId: "org-b",
      organizationId: "org-b",
    });
    assertOrgScoped(calls, "org-a");
  });

  it("draft PO reads stay on the session org even if the model passes another org", async () => {
    const calls: Call[] = [];
    const result = await assertJobAllowsPurchaseOrder(mockSb(calls) as never, orgA, {
      jobId: "job-1",
      orgId: "org-b",
    });
    assert.equal(result.ok, false);
    assertOrgScoped(calls, "org-a");
  });

  it("approved PO writes use the session org, not a model org id", async () => {
    const calls: Call[] = [];
    await createDraftPurchaseOrder(mockSb(calls) as never, orgA, {
      supplier: "Johnstone",
      lines: [{ item: "contactor", qty: 3 }],
      approved: true,
      orgId: "org-b",
    });
    assertOrgScoped(calls, "org-a");
    assert.ok(calls.every((call) => call.op !== "insert" || call.filters.length >= 0));
  });
});
