import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  coerceCustomFieldValue,
  formatCustomFieldValue,
  migrateCustomFieldValues,
  normalizeDefinition,
  setCustomFieldValue,
  type CustomFieldDefinition,
} from "./custom-fields-core.ts";

const textDef: CustomFieldDefinition = {
  id: "cfd-1",
  name: "Account",
  fieldType: "text",
  appliesTo: ["customer"],
  options: [],
  required: false,
  sortOrder: 0,
  archived: false,
  createdAt: "2026-12-15T00:00:00.000Z",
  updatedAt: "2026-12-15T00:00:00.000Z",
};

describe("migrateCustomFieldValues", () => {
  it("keeps scalar values and drops junk", () => {
    const values = migrateCustomFieldValues({
      a: "x",
      b: 3,
      c: true,
      d: null,
      e: { nested: true },
      f: ["nope"],
    });
    assert.deepEqual(values, { a: "x", b: 3, c: true, d: null });
  });

  it("returns empty object for non-objects", () => {
    assert.deepEqual(migrateCustomFieldValues(null), {});
    assert.deepEqual(migrateCustomFieldValues([]), {});
    assert.deepEqual(migrateCustomFieldValues("nope"), {});
  });
});

describe("normalizeDefinition", () => {
  it("accepts snake_case rows", () => {
    const def = normalizeDefinition({
      id: "cfd-x",
      name: " PO number ",
      field_type: "select",
      applies_to: ["job", "quote", "job"],
      options: ["A", " B ", ""],
      required: true,
      sort_order: 4,
      archived: false,
      created_at: "2026-12-15T00:00:00.000Z",
      updated_at: "2026-12-15T00:00:00.000Z",
    });
    assert.ok(def);
    assert.equal(def!.name, "PO number");
    assert.equal(def!.fieldType, "select");
    assert.deepEqual(def!.appliesTo, ["job", "quote"]);
    assert.deepEqual(def!.options, ["A", "B"]);
    assert.equal(def!.sortOrder, 4);
  });

  it("rejects blank names and bad types", () => {
    assert.equal(normalizeDefinition({ name: "  ", fieldType: "text" }), null);
    assert.equal(
      normalizeDefinition({ name: "X", fieldType: "widget" }),
      null,
    );
  });
});

describe("coerce + set + format", () => {
  it("coerces by type", () => {
    assert.equal(coerceCustomFieldValue("boolean", "yes"), true);
    assert.equal(coerceCustomFieldValue("boolean", "no"), false);
    assert.equal(coerceCustomFieldValue("number", "12.5"), 12.5);
    assert.equal(coerceCustomFieldValue("date", "2026-12-15"), "2026-12-15");
    assert.equal(coerceCustomFieldValue("date", "15/12/2026"), null);
    assert.equal(coerceCustomFieldValue("text", "  hi "), "  hi ");
  });

  it("clears empty values from the bag", () => {
    const next = setCustomFieldValue({ a: "1", b: "2" }, "a", null);
    assert.deepEqual(next, { b: "2" });
  });

  it("formats for display", () => {
    assert.equal(formatCustomFieldValue(textDef, "ACME-9"), "ACME-9");
    assert.equal(
      formatCustomFieldValue({ ...textDef, fieldType: "boolean" }, true),
      "Yes",
    );
    assert.equal(formatCustomFieldValue(textDef, null), "—");
  });
});
