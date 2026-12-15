import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  equipmentPhotoAttachFailureMessage,
  isEquipmentPhotoAttachFailure,
  persistedEquipmentIdFromPhotoAttachFailure,
} from "./equipment-photo-attach.ts";

describe("equipment photo attach failure (#37)", () => {
  it("extracts the persisted unit id from a typed failure", () => {
    const err = {
      name: "EquipmentPhotoAttachError" as const,
      message: equipmentPhotoAttachFailureMessage("eq_abc", new Error("storage 403")),
      equipment: { id: "eq_abc" },
    };
    assert.equal(isEquipmentPhotoAttachFailure(err), true);
    assert.equal(persistedEquipmentIdFromPhotoAttachFailure(err), "eq_abc");
    assert.match(err.message, /Unit saved/);
    assert.match(err.message, /Try Save again/);
  });

  it("ignores unrelated errors so retries do not invent an id", () => {
    assert.equal(persistedEquipmentIdFromPhotoAttachFailure(new Error("sync failed")), null);
    assert.equal(persistedEquipmentIdFromPhotoAttachFailure(null), null);
    assert.equal(
      persistedEquipmentIdFromPhotoAttachFailure({
        name: "EquipmentPhotoAttachError",
        equipment: { id: "" },
      }),
      null,
    );
  });
});
