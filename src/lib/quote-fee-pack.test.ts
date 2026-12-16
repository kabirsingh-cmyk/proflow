import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  STARTER_QUOTE_FEE_PACK_LINES,
  emptyQuoteFeePackLine,
  normalizeQuoteFeePackLines,
  pricedQuoteFeePackLines,
  zeroRateQuoteFeePackLines,
} from "./quote-fee-pack.ts";

describe("quote-fee-pack", () => {
  it("normalize returns empty for missing input (no auto defaults)", () => {
    assert.deepEqual(normalizeQuoteFeePackLines(undefined), []);
    assert.deepEqual(normalizeQuoteFeePackLines(null), []);
    assert.deepEqual(normalizeQuoteFeePackLines([]), []);
  });

  it("normalize keeps named lines and drops blank names", () => {
    const lines = normalizeQuoteFeePackLines([
      {
        id: "a",
        name: "  Travel Charge  ",
        quantity: 2,
        unitCents: 4500,
        itemType: "other",
      },
      { id: "b", name: "   ", unitCents: 100 },
      { name: "Fuel", unitCents: -50, quantity: 0 },
    ]);
    assert.equal(lines.length, 2);
    assert.equal(lines[0]?.name, "Travel Charge");
    assert.equal(lines[0]?.quantity, 2);
    assert.equal(lines[0]?.unitCents, 4500);
    assert.equal(lines[1]?.name, "Fuel");
    assert.equal(lines[1]?.unitCents, 0);
    assert.ok((lines[1]?.quantity ?? 0) >= 0.01);
  });

  it("priced lines skip $0 rates", () => {
    const priced = pricedQuoteFeePackLines([
      { id: "a", name: "Travel", unitCents: 4500, quantity: 1, itemType: "other" },
      { id: "b", name: "Fuel", unitCents: 0, quantity: 1, itemType: "other" },
    ]);
    assert.equal(priced.length, 1);
    assert.equal(priced[0]?.name, "Travel");
    assert.equal(zeroRateQuoteFeePackLines(STARTER_QUOTE_FEE_PACK_LINES).length, 4);
  });

  it("starter pack has the four common fee names", () => {
    const names = STARTER_QUOTE_FEE_PACK_LINES.map((line) => line.name);
    assert.deepEqual(names, [
      "Labor",
      "Travel Charge",
      "Fuel Surcharge",
      "Processing Fee",
    ]);
  });

  it("emptyQuoteFeePackLine fills defaults", () => {
    const line = emptyQuoteFeePackLine({ name: "Custom Fee", unitCents: 1200 });
    assert.equal(line.name, "Custom Fee");
    assert.equal(line.unitCents, 1200);
    assert.equal(line.quantity, 1);
    assert.equal(line.itemType, "other");
    assert.ok(line.id.startsWith("qfp-"));
  });
});
