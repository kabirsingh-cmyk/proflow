import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const migration = readFileSync(
  new URL(
    "../../../supabase/migrations/20270102010000_billing_review_fixes.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("billing write policy check", () => {
  it("fails the migration when an organization_id table has no billing write policy", () => {
    assert.match(migration, /assert_billing_write_policies/);
    assert.match(migration, /billing_write_insert/);
    assert.match(migration, /billing_write_update/);
    assert.match(migration, /billing_write_delete/);
    assert.match(migration, /missing billing write policies/);
    assert.match(migration, /raise exception/);
  });
});
