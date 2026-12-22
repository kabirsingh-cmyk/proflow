import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20270119010000_audit_batch_2_money_and_photo_links.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("audit batch 2 migration", () => {
  it("caps office and Stripe payments by credits when QuickBooks is off", () => {
    assert.match(migration, /invoice_jobsflow_credit_cents/);
    assert.match(migration, /quickbooks_connections/);
    assert.match(
      migration,
      /if v_paid \+ p_amount_cents > v_due then/,
    );
    assert.match(migration, /record_invoice_payment/);
    assert.match(migration, /record_stripe_invoice_payment/);
    assert.match(migration, /update_invoice_payment/);
  });

  it("lets only the service role sync a Stripe refund or dispute", () => {
    assert.match(migration, /sync_stripe_invoice_payment/);
    assert.match(
      migration,
      /grant execute on function public\.sync_stripe_invoice_payment\(uuid, text, bigint\)\s+to service_role;/,
    );
    assert.match(
      migration,
      /revoke all on function public\.sync_stripe_invoice_payment\(uuid, text, bigint\)\s+from public, anon, authenticated;/,
    );
  });

  it("expires customer photo links after 30 days", () => {
    assert.match(migration, /interval '30 days'/);
    assert.match(migration, /assessment_photo_link_is_open/);
    assert.match(migration, /get_assessment_photo_link/);
    assert.match(migration, /append_assessment_photo_link/);
  });
});
