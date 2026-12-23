import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  marginPercent,
  markupPercent,
  partCostCents,
  partPriceCents,
  priceFromMarkup,
  skuInUseBy,
} from "./item-pricing.ts";
import { unbilledParts } from "./job-part-lines.ts";

describe("item pricing", () => {
  it("takes a part's price from its price book item, never $0", () => {
    const book = [
      { inventoryItemId: "cap", unitCents: 3800 },
      { inventoryItemId: "new", unitCents: 0 },
    ];
    assert.equal(partPriceCents(book, "cap"), 3800);
    assert.equal(partPriceCents(book, "new"), null);
    assert.equal(partPriceCents(book, "unlinked"), null);
  });

  it("uses the last cost paid, else the set cost, else none", () => {
    assert.equal(partCostCents({ costCents: 100, lastCostCents: 120 }), 120);
    assert.equal(partCostCents({ costCents: 100, lastCostCents: 0 }), 100);
    assert.equal(partCostCents({ costCents: 0, lastCostCents: 0 }), null);
  });

  it("shows no margin or markup without a cost", () => {
    assert.equal(marginPercent(2000, null), null);
    assert.equal(markupPercent(2000, null), null);
    assert.equal(marginPercent(2000, 1000), 50);
    assert.equal(markupPercent(2000, 1000), 100);
    assert.equal(priceFromMarkup(1000, 35), 1350);
  });

  it("finds a SKU used by an active item or part, ignoring case", () => {
    const item = { id: "b1", name: "Tune-up", sku: "TU-1", archived: false, inventoryItemId: null };
    const part = { id: "p1", name: "Capacitor", sku: "CAP-45", active: true };
    assert.equal(skuInUseBy("cap-45", [item], [part]), "Capacitor");
    assert.equal(skuInUseBy("tu-1", [item], [part]), "Tune-up");
    assert.equal(skuInUseBy("tu-1", [item], [part], { bookItemId: "b1" }), null);
    assert.equal(skuInUseBy("cap-45", [], [{ ...part, active: false }]), null);
    assert.equal(skuInUseBy("", [item], [part]), null);
  });
});

describe("parts still to bill", () => {
  const use = (id: string, itemId: string, qty: number) => ({
    id,
    movementType: "consume",
    itemId,
    jobId: "job-1",
    qty,
    createdAt: `2026-12-23T10:00:0${id.slice(-1)}.000Z`,
  });
  const book = [{ id: "pbi-inv-cap", inventoryItemId: "cap" }];
  const line = { quantity: 1, unitCents: 3800 };

  it("skips a use that a line already bills, whatever quantity it shows now", () => {
    const uses = [use("m1", "cap", 2), use("m2", "cap", 1)];
    const out = unbilledParts("job-1", uses, [{ ...line, inventoryMovementId: "m1" }], book);
    assert.deepEqual(out, [{ movementId: "m2", itemId: "cap", qty: 1 }]);
  });

  it("bills only what a quoted or change-order line for the part doesn't cover", () => {
    const quoted = { ...line, priceBookItemId: "pbi-inv-cap" };
    assert.deepEqual(unbilledParts("job-1", [use("m1", "cap", 1)], [quoted], book), []);
    assert.deepEqual(unbilledParts("job-1", [use("m1", "cap", 3)], [quoted], book), [
      { movementId: "m1", itemId: "cap", qty: 2 },
    ]);
  });

  it("does not count a credit as billing the part", () => {
    const credit = { quantity: 1, unitCents: -3800, priceBookItemId: "pbi-inv-cap" };
    assert.equal(unbilledParts("job-1", [use("m1", "cap", 1)], [credit], book).length, 1);
  });

  it("ignores other jobs and other stock movements", () => {
    const uses = [
      { ...use("m1", "cap", 1), jobId: "job-2" },
      { ...use("m2", "cap", 1), movementType: "transfer" },
    ];
    assert.deepEqual(unbilledParts("job-1", uses, [], book), []);
  });
});
