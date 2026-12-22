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

  it("queues a QuickBooks delete before removing a refunded card payment", () => {
    const sync = migration.slice(
      migration.indexOf("create or replace function public.sync_stripe_invoice_payment"),
    );
    assert.match(sync, /quickbooks_payment_deletes/);
    assert.match(sync, /qbo_push_state is not null or pay\.qbo_payment_id is not null/);
    assert.match(sync, /Card payment restored/);
    assert.match(
      sync,
      /pay_' \|\| replace\(gen_random_uuid\(\)::text, '-', ''\)/,
    );
  });

  it("keeps a void invoice void when Stripe returns funds", () => {
    assert.match(migration, /if inv\.status = 'void' then/);
    assert.match(migration, /v_status := 'void'/);
    assert.match(migration, /last_collected_cents/);
    assert.match(migration, /Stripe returned \$/);
    assert.match(migration, /to the shop on a void invoice/);
    assert.match(migration, /Stripe took back \$/);
    assert.match(migration, /on a void invoice/);
    const sync = migration.slice(
      migration.indexOf("create or replace function public.sync_stripe_invoice_payment"),
    );
    const voidBlock = sync.slice(
      sync.indexOf("if inv.status = 'void' then"),
      sync.indexOf("if v_keep <= 0 then"),
    );
    assert.match(voidBlock, /reason', 'void'/);
    assert.equal(voidBlock.includes("insert into public.payments"), false);
  });

  it("expires customer photo links after 30 days", () => {
    assert.match(migration, /interval '30 days'/);
    assert.match(migration, /assessment_photo_link_is_open/);
    assert.match(migration, /get_assessment_photo_link/);
    assert.match(migration, /append_assessment_photo_link/);
  });
});
