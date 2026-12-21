import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stockQueryMatches } from "./stock.ts";

describe("check_stock query match", () => {
  it("matches a spoken part name when the catalog name has extra words", () => {
    assert.equal(
      stockQueryMatches("45/5 capacitor", "HVAC-CAP-45", "45/5 µF dual run capacitor"),
      true,
    );
  });

  it("matches a SKU", () => {
    assert.equal(
      stockQueryMatches("HVAC-CAP-45", "HVAC-CAP-45", "45/5 µF dual run capacitor"),
      true,
    );
  });

  it("does not match an unrelated part", () => {
    assert.equal(
      stockQueryMatches("45/5 capacitor", "HVAC-CNT-40", "40A contactor"),
      false,
    );
  });
});
