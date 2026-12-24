import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  inventoryHref,
  itemsRedirect,
  parseInventoryTab,
  stockItems,
} from "./inventory-page.ts";
import { DEFAULT_INVENTORY, type InventoryState } from "./inventory.ts";
import { can, capabilityForPath } from "./permissions.ts";

describe("old Items addresses", () => {
  it("sends the price book tab to the price book page", () => {
    assert.equal(itemsRedirect("tab=price&q=filter"), "/price-book?q=filter");
  });

  it("opens bare Items on a page every role can see", () => {
    assert.equal(itemsRedirect(), "/inventory");
    for (const role of ["owner", "admin", "office", "tech"] as const) {
      assert.equal(can(role, capabilityForPath(itemsRedirect())!), true, role);
    }
  });

  it("sends every other tab to the same tab on Inventory", () => {
    assert.equal(itemsRedirect("tab=stock"), "/inventory");
    assert.equal(itemsRedirect("tab=catalog&q=valve"), "/inventory?q=valve");
    assert.equal(itemsRedirect({ tab: "orders" }), "/inventory?tab=orders");
    assert.equal(
      itemsRedirect("tab=transfers&po=1"),
      "/inventory?tab=transfers&po=1",
    );
    assert.equal(itemsRedirect("tab=parts"), "/inventory?tab=parts");
    assert.equal(itemsRedirect("tab=nonsense"), "/inventory");
  });
});

describe("inventory tabs", () => {
  it("keeps the rest of the query when the tab changes", () => {
    assert.equal(
      inventoryHref("parts", { status: "ready", job: "job-1" }),
      "/inventory?status=ready&job=job-1&tab=parts",
    );
    assert.equal(inventoryHref("catalog", "tab=orders&po=1"), "/inventory?po=1");
  });

  it("opens stock by default, and for old or unknown tab names", () => {
    for (const role of ["owner", "admin", "office", "tech"] as const) {
      assert.equal(parseInventoryTab(null, role), "catalog", role);
      assert.equal(parseInventoryTab("stock", role), "catalog", role);
      assert.equal(parseInventoryTab("price", role), "catalog", role);
      assert.equal(parseInventoryTab("parts", role), "parts", role);
      assert.equal(parseInventoryTab("ledger", role), "ledger", role);
    }
  });
});

describe("who can open the split pages", () => {
  it("lets a field tech open inventory but not the price book", () => {
    assert.equal(can("tech", capabilityForPath("/inventory")!), true);
    assert.equal(can("tech", capabilityForPath("/price-book")!), false);
    assert.equal(can("office", capabilityForPath("/price-book")!), true);
  });
});

describe("stock list filters", () => {
  const part = (id: string, reorderAt: number) =>
    ({
      id,
      sku: id.toUpperCase(),
      name: `Part ${id}`,
      barcode: "",
      supplierId: null,
      supplierSku: "",
      category: "",
      reorderAt,
      active: true,
    }) as InventoryState["items"][number];
  const state = {
    ...DEFAULT_INVENTORY,
    items: [part("a", 5), part("b", 5), part("c", 0)],
    balances: [
      { locationId: "wh", itemId: "a", qty: 2 },
      { locationId: "wh", itemId: "b", qty: 4 },
      { locationId: "van", itemId: "b", qty: 4 },
      { locationId: "van", itemId: "c", qty: -1 },
    ],
  } as InventoryState;
  const ids = (locationId: string, lowOnly = false, query = "") =>
    stockItems(state, { query, locationId, lowOnly }).map((item) => item.id);

  it("shows every part by default, including ones with none in stock", () => {
    assert.deepEqual(ids("all"), ["a", "b", "c"]);
  });

  it("shows only what a location holds, including negative stock", () => {
    assert.deepEqual(ids("wh"), ["a", "b"]);
    assert.deepEqual(ids("van"), ["b", "c"]);
  });

  it("judges low stock on the shop-wide total, never on one location", () => {
    assert.deepEqual(ids("all", true), ["a"]);
    assert.deepEqual(ids("van", true), ["b", "c"]);
  });

  it("combines search with the filters", () => {
    assert.deepEqual(ids("wh", false, "part b"), ["b"]);
  });

  it("opens stock for old links to the removed Locations tab", () => {
    assert.equal(parseInventoryTab("locations", "owner"), "catalog");
    assert.equal(itemsRedirect("tab=locations"), "/inventory");
  });
});
