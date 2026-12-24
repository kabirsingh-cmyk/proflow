import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inventoryTabsForRole } from "./nav-moves.ts";

describe("inventory tabs by role", () => {
  it("shows stock tabs and the parts tab to owner, office, and tech", () => {
    for (const role of ["owner", "office", "tech"] as const) {
      const tabs = inventoryTabsForRole(role);
      assert.ok(tabs.includes("catalog"), role);
      assert.ok(tabs.includes("parts"), role);
    }
  });

  it("keeps the stock tabs and the parts tab together for every current role", () => {
    for (const role of ["owner", "admin", "office", "tech"] as const) {
      assert.deepEqual(inventoryTabsForRole(role).at(-1), "parts", role);
      assert.equal(inventoryTabsForRole(role).includes("catalog"), true, role);
    }
  });

  it("keeps purchase orders away from techs only", () => {
    assert.equal(inventoryTabsForRole("tech").includes("orders"), false);
    for (const role of ["owner", "admin", "office"] as const) {
      assert.equal(inventoryTabsForRole(role).includes("orders"), true, role);
    }
  });
});
