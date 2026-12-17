import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyStripeMeta, metaFromRow, type StripeConnectionRow } from "./types.ts";

describe("stripe connection meta", () => {
  it("empty meta is not_connected", () => {
    const meta = emptyStripeMeta(true, true);
    assert.equal(meta.status, "not_connected");
    assert.equal(meta.connected, false);
    assert.equal(meta.configured, true);
    assert.equal(meta.testMode, true);
  });

  it("charges_enabled → active", () => {
    const row: StripeConnectionRow = {
      organization_id: "org",
      stripe_account_id: "acct_1",
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
      disabled_reason: null,
      requirements_due: [],
      connected_by: null,
      connected_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T00:00:00Z",
    };
    assert.equal(metaFromRow(row, true, true).status, "active");
  });

  it("requirements without charges → restricted", () => {
    const row: StripeConnectionRow = {
      organization_id: "org",
      stripe_account_id: "acct_1",
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
      disabled_reason: null,
      requirements_due: ["external_account"],
      connected_by: null,
      connected_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T00:00:00Z",
    };
    assert.equal(metaFromRow(row, true, false).status, "restricted");
  });
});
