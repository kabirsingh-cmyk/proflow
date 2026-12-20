import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canSeeItemsNav,
  canSeeLinkedPriceBookPrice,
  inventoryRedirect,
  itemsHrefForRole,
  itemsTabsForRole,
  parseItemsTab,
  partsRequestsToItems,
  priceBookRedirect,
  pricesDiffer,
} from "./items-page.ts";

describe("items redirects", () => {
  it("sends the price book list to Items", () => {
    assert.equal(priceBookRedirect(), "/items");
    assert.equal(priceBookRedirect("q=filter"), "/items?q=filter");
  });

  it("sends inventory to the stock tab and keeps other tabs", () => {
    assert.equal(inventoryRedirect(), "/items?tab=stock");
    assert.equal(
      inventoryRedirect("tab=catalog&q=valve"),
      "/items?tab=stock&q=valve",
    );
    assert.equal(inventoryRedirect("tab=orders"), "/items?tab=orders");
    assert.equal(inventoryRedirect("tab=transfers&po=1"), "/items?tab=transfers&po=1");
    assert.equal(inventoryRedirect("tab=parts"), "/items?tab=parts");
    assert.equal(inventoryRedirect("tab=locations"), "/items?tab=locations");
  });

  it("sends the old parts queue to Parts requests", () => {
    assert.equal(partsRequestsToItems(), "/items?tab=parts");
    assert.equal(
      partsRequestsToItems("status=ready&job=job-1"),
      "/items?status=ready&job=job-1&tab=parts",
    );
  });
});

describe("items tabs by role", () => {
  it("shows price book and inventory tabs to owner and office", () => {
    for (const role of ["owner", "office"] as const) {
      const tabs = itemsTabsForRole(role);
      assert.equal(tabs[0], "price", role);
      assert.ok(tabs.includes("stock"), role);
      assert.ok(tabs.includes("orders"), role);
      assert.ok(tabs.includes("transfers"), role);
      assert.ok(tabs.includes("parts"), role);
      assert.equal(itemsHrefForRole(role), "/items", role);
      assert.equal(canSeeItemsNav(role), true, role);
    }
  });

  it("hides the price book from a field tech and opens stock", () => {
    const tabs = itemsTabsForRole("tech");
    assert.equal(tabs.includes("price"), false);
    assert.ok(tabs.includes("stock"));
    assert.ok(tabs.includes("parts"));
    assert.equal(itemsHrefForRole("tech"), "/items?tab=stock");
    assert.equal(parseItemsTab("price", tabs), "stock");
    assert.equal(parseItemsTab(null, tabs), "stock");
  });

  it("keeps locations, counts, and the ledger with the stock tabs", () => {
    const tabs = itemsTabsForRole("owner");
    assert.ok(tabs.includes("locations"));
    assert.ok(tabs.includes("counts"));
    assert.ok(tabs.includes("ledger"));
  });

  it("flags a sell price that does not match the price book", () => {
    assert.equal(pricesDiffer(1800, 1800), false);
    assert.equal(pricesDiffer(1800, 2000), true);
  });

  it("shows linked price-book prices only to roles that can open the price book", () => {
    for (const role of ["owner", "admin", "office"] as const) {
      assert.equal(canSeeLinkedPriceBookPrice(role), true, role);
    }
    assert.equal(canSeeLinkedPriceBookPrice("tech"), false);
  });
});
