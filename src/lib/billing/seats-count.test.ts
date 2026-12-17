import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { joinedSeatCount } from "./seats-count.ts";

describe("joined seat count", () => {
  it("bills joined members and keeps the owner seat", () => {
    assert.equal(joinedSeatCount(0), 1);
    assert.equal(joinedSeatCount(1), 1);
    assert.equal(joinedSeatCount(4), 4);
  });
});
