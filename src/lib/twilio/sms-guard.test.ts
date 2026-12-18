import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { holdSmsSend, type SmsGuardClient } from "./sms-guard.ts";

const migration = readFileSync(
  new URL(
    "../../../supabase/migrations/20270104010000_sms_send_guard.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("SMS send guard migration", () => {
  it("records one claim per org, kind, entity, and day", () => {
    assert.match(migration, /create table if not exists public\.sms_send_claims/);
    assert.match(
      migration,
      /unique \(organization_id, kind, entity_id, day\)/,
    );
    assert.match(migration, /on conflict on constraint sms_send_claims_org_kind_entity_day_key/);
  });

  it("counts the hourly cap under an advisory lock", () => {
    assert.match(migration, /create table if not exists public\.sms_rate_events/);
    assert.match(migration, /pg_advisory_xact_lock/);
    assert.match(migration, /recent_count >= 60/);
  });

  it("hides invite tokens from ordinary member selects", () => {
    assert.match(
      migration,
      /revoke select on table public\.organization_invites from anon, authenticated/,
    );
    assert.match(migration, /office_invite_link_token/);
    assert.match(migration, /current_user_is_office_or_above/);
    const grant = migration.match(
      /grant select \(([\s\S]*?)\) on table public\.organization_invites to authenticated/,
    );
    assert.ok(grant);
    assert.doesNotMatch(grant[1] ?? "", /\btoken\b/);
  });
});

function fakeClient(handlers: Record<string, (args?: Record<string, unknown>) => unknown>): SmsGuardClient {
  return {
    async rpc(fn, args) {
      const handler = handlers[fn];
      if (!handler) return { data: null, error: { message: `missing ${fn}` } };
      return { data: handler(args), error: null };
    },
  };
}

describe("SMS send hold", () => {
  it("skips a second claim for the same org, kind, entity, and day", async () => {
    const sb = fakeClient({
      claim_sms_send: () => null,
    });
    const held = await holdSmsSend(sb, {
      orgId: "org-1",
      kind: "visit_reminder",
      entityId: "job-1",
    });
    assert.equal(held.ok, false);
    if (!held.ok) assert.equal(held.reason, "already_sent");
  });

  it("does not take a daily claim for a manual invoice send", async () => {
    const calls: string[] = [];
    const sb = fakeClient({
      claim_sms_send: () => {
        calls.push("claim");
        return "claim-1";
      },
      consume_org_sms_rate_limit: () => {
        calls.push("rate");
        return { allowed: true, event_id: "rate-1", retry_after_sec: 0 };
      },
    });
    const held = await holdSmsSend(sb, {
      orgId: "org-1",
      kind: "invoice_sent",
      entityId: "inv-1",
    });
    assert.equal(held.ok, true);
    if (held.ok) assert.equal(held.hold.claimId, null);
    assert.deepEqual(calls, ["rate"]);
  });

  it("claims en_route with its variant", async () => {
    let variant = "";
    const sb = fakeClient({
      claim_sms_send: (args) => {
        variant = String(args?.p_variant ?? "");
        return "claim-late";
      },
      consume_org_sms_rate_limit: () => ({
        allowed: true,
        event_id: "rate-1",
        retry_after_sec: 0,
      }),
    });
    const held = await holdSmsSend(sb, {
      orgId: "org-1",
      kind: "en_route",
      entityId: "job-1",
      variant: "late_update",
    });
    assert.equal(held.ok, true);
    assert.equal(variant, "late_update");
  });

  it("releases the claim when the hourly cap is full", async () => {
    const released: string[] = [];
    const sb = fakeClient({
      claim_sms_send: () => "claim-1",
      consume_org_sms_rate_limit: () => ({
        allowed: false,
        event_id: null,
        retry_after_sec: 12,
      }),
      release_sms_send_claim: (args) => {
        released.push(String(args?.p_claim_id));
        return null;
      },
    });
    const held = await holdSmsSend(sb, {
      orgId: "org-1",
      kind: "invoice_due",
      entityId: "inv-1",
    });
    assert.equal(held.ok, false);
    if (!held.ok) {
      assert.equal(held.reason, "rate_limited");
      assert.equal(held.retryAfterSec, 12);
    }
    assert.deepEqual(released, ["claim-1"]);
  });
});
