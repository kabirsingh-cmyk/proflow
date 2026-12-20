import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canSeeInventoryNav,
  inventoryHrefForRole,
  inventoryTabsForRole,
  partsRequestsRedirect,
} from "./nav-moves.ts";

describe("parts queue redirect", () => {
  it("sends the old shop queue to the inventory parts tab", () => {
    assert.equal(partsRequestsRedirect(), "/inventory?tab=parts");
  });

  it("keeps the original query string", () => {
    assert.equal(
      partsRequestsRedirect("status=ready&job=job-1"),
      "/inventory?status=ready&job=job-1&tab=parts",
    );
    assert.equal(
      partsRequestsRedirect({ status: "ready", tag: ["a", "b"] }),
      "/inventory?status=ready&tag=a&tag=b&tab=parts",
    );
  });

  it("does not let an old tab value hide the parts tab", () => {
    assert.equal(
      partsRequestsRedirect("tab=catalog&q=filter"),
      "/inventory?tab=parts&q=filter",
    );
  });
});

describe("inventory tabs by role", () => {
  it("shows stock tabs and the parts tab to owner, office, and tech", () => {
    for (const role of ["owner", "office", "tech"] as const) {
      const tabs = inventoryTabsForRole(role);
      assert.ok(tabs.includes("catalog"), role);
      assert.ok(tabs.includes("parts"), role);
      assert.equal(canSeeInventoryNav(role), true, role);
      assert.equal(inventoryHrefForRole(role), "/inventory", role);
    }
  });

  it("keeps the stock tabs and the parts tab together for every current role", () => {
    for (const role of ["owner", "admin", "office", "tech"] as const) {
      assert.deepEqual(inventoryTabsForRole(role).at(-1), "parts", role);
      assert.equal(inventoryTabsForRole(role).includes("catalog"), true, role);
    }
  });
});
