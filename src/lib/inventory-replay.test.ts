import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inventoryReplayWritesWholeCatalog } from "./inventory-replay.ts";

describe("inventory replay", () => {
  it("does not rewrite the catalog when a queued patch is replayed", () => {
    assert.equal(inventoryReplayWritesWholeCatalog(undefined), true);
    assert.equal(
      inventoryReplayWritesWholeCatalog({
        movements: [],
      }),
      false,
    );
  });
});
