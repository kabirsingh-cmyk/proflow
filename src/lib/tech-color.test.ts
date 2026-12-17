import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { techColorVar } from "./tech-color.ts";

describe("techColorVar", () => {
  it("returns unassigned for missing id", () => {
    assert.equal(techColorVar(null, ["a", "b"]), "var(--tech-unassigned)");
    assert.equal(techColorVar(undefined, ["a"]), "var(--tech-unassigned)");
    assert.equal(techColorVar("z", ["a", "b"]), "var(--tech-unassigned)");
  });

  it("indexes by sorted membership id", () => {
    const ids = ["crew-bay", "crew-north", "crew-swing"];
    assert.equal(techColorVar("crew-bay", ids), "var(--tech-1)");
    assert.equal(techColorVar("crew-north", ids), "var(--tech-2)");
    assert.equal(techColorVar("crew-swing", ids), "var(--tech-3)");
  });

  it("wraps past six techs", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    assert.equal(techColorVar("g", ids), "var(--tech-1)");
  });
});
