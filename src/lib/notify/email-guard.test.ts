import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  emailClaimVariant,
  emailKindUsesDailyClaim,
  emailSendDay,
  holdEmailSend,
  releaseEmailSendHold,
  type EmailGuardClient,
} from "./email-guard.ts";

type Call = { fn: string; args?: Record<string, unknown> };

function fakeClient(handlers: Record<string, (args?: Record<string, unknown>) => unknown>): {
  client: EmailGuardClient;
  calls: Call[];
} {
  const calls: Call[] = [];
  return {
    calls,
    client: {
      async rpc(fn, args) {
        calls.push({ fn, args });
        const handler = handlers[fn];
        if (!handler) return { data: null, error: { message: `missing ${fn}` } };
        try {
          return { data: handler(args), error: null };
        } catch (err) {
          return {
            data: null,
            error: { message: err instanceof Error ? err.message : "rpc failed" },
          };
        }
      },
    },
  };
}

describe("email send day", () => {
  it("uses the America/Los_Angeles calendar day", () => {
    assert.equal(emailSendDay(new Date("2026-12-19T07:30:00.000Z")), "2026-12-18");
    assert.equal(emailSendDay(new Date("2026-12-19T08:30:00.000Z")), "2026-12-19");
  });
});

describe("email send hold", () => {
  it("claims the day slot before reserving the hourly cap", async () => {
    const { client, calls } = fakeClient({
      claim_email_send: () => "claim-1",
      consume_org_email_rate_limit: () => ({
        allowed: true,
        event_id: "rate-1",
        retry_after_sec: 0,
      }),
    });
    const held = await holdEmailSend(client, {
      orgId: "org-a",
      kind: "visit_reminder",
      entityId: "job-1",
    });
    assert.equal(held.ok, true);
    if (!held.ok) return;
    assert.deepEqual(held.hold, { claimId: "claim-1", rateEventId: "rate-1" });
    assert.deepEqual(
      calls.map((call) => call.fn),
      ["claim_email_send", "consume_org_email_rate_limit"],
    );
    assert.deepEqual(calls[0]?.args, {
      p_org: "org-a",
      p_kind: "visit_reminder",
      p_entity_id: "job-1",
      p_variant: "",
    });
  });

  it("claims a late en route update separately from the earlier on-my-way email", async () => {
    const { client, calls } = fakeClient({
      claim_email_send: () => "claim-late",
      consume_org_email_rate_limit: () => ({
        allowed: true,
        event_id: "rate-late",
        retry_after_sec: 0,
      }),
    });
    const held = await holdEmailSend(client, {
      orgId: "org-a",
      kind: "en_route",
      entityId: "job-1",
      variant: "late_update",
    });
    assert.equal(held.ok, true);
    assert.equal(calls[0]?.args?.p_variant, "late_update");
    assert.equal(emailClaimVariant("en_route", "standard"), "standard");
  });

  it("keeps the hourly cap and skips the day claim for manual office sends", async () => {
    assert.equal(emailKindUsesDailyClaim("quote_sent"), false);
    assert.equal(emailKindUsesDailyClaim("invoice_sent"), false);
    assert.equal(emailKindUsesDailyClaim("portal_invite"), false);
    assert.equal(emailKindUsesDailyClaim("team_invite"), false);
    assert.equal(emailKindUsesDailyClaim("invoice_followup"), false);
    const { client, calls } = fakeClient({
      claim_email_send: () => {
        throw new Error("manual sends should not claim the day");
      },
      consume_org_email_rate_limit: () => ({
        allowed: true,
        event_id: "rate-quote",
        retry_after_sec: 0,
      }),
    });
    const held = await holdEmailSend(client, {
      orgId: "org-a",
      kind: "quote_sent",
      entityId: "quo-1",
    });
    assert.equal(held.ok, true);
    if (!held.ok) return;
    assert.equal(held.hold.claimId, null);
    assert.deepEqual(
      calls.map((call) => call.fn),
      ["consume_org_email_rate_limit"],
    );
  });

  it("skips when the unique claim is already taken", async () => {
    const { client, calls } = fakeClient({
      claim_email_send: () => null,
      consume_org_email_rate_limit: () => {
        throw new Error("rate limit should not run");
      },
    });
    const held = await holdEmailSend(client, {
      orgId: "org-a",
      kind: "invoice_due",
      entityId: "inv-1",
    });
    assert.equal(held.ok, false);
    if (held.ok) return;
    assert.equal(held.reason, "already_sent");
    assert.deepEqual(
      calls.map((call) => call.fn),
      ["claim_email_send"],
    );
  });

  it("releases the claim when the hourly cap is full", async () => {
    const { client, calls } = fakeClient({
      claim_email_send: () => "claim-2",
      consume_org_email_rate_limit: () => ({
        allowed: false,
        event_id: null,
        retry_after_sec: 120,
      }),
      release_email_send_claim: () => null,
    });
    const held = await holdEmailSend(client, {
      orgId: "org-a",
      kind: "invoice_due",
      entityId: "inv-2",
    });
    assert.equal(held.ok, false);
    if (held.ok) return;
    assert.equal(held.reason, "rate_limited");
    assert.equal(held.retryAfterSec, 120);
    assert.deepEqual(
      calls.map((call) => call.fn),
      [
        "claim_email_send",
        "consume_org_email_rate_limit",
        "release_email_send_claim",
      ],
    );
  });

  it("deletes the claim and the rate slot after a failed send", async () => {
    const { client, calls } = fakeClient({
      release_email_send_claim: () => null,
      release_org_email_rate_event: () => null,
    });
    await releaseEmailSendHold(client, {
      claimId: "claim-3",
      rateEventId: "rate-3",
    });
    assert.deepEqual(
      calls.map((call) => call.fn),
      ["release_email_send_claim", "release_org_email_rate_event"],
    );
  });
});

describe("email send guard migration", () => {
  const sql = readFileSync(
    new URL(
      "../../../supabase/migrations/20270104020000_email_send_guard.sql",
      import.meta.url,
    ),
    "utf8",
  );

  it("records email claims by org, kind, entity, and Los Angeles day", () => {
    assert.match(sql, /create table if not exists public\.email_send_claims/);
    assert.match(
      sql,
      /unique \(organization_id, kind, entity_id, day\)/,
    );
    assert.match(
      sql,
      /send_day := \(timezone\('America\/Los_Angeles', now\(\)\)\)::date;/,
    );
    assert.match(sql, /on conflict on constraint email_send_claims_org_kind_entity_day_key/);
  });

  it("keeps the email hourly cap atomic and separate from SMS", () => {
    assert.match(sql, /create table if not exists public\.email_rate_events/);
    assert.match(sql, /pg_advisory_xact_lock\(872315,/);
    assert.match(sql, /recent_count >= 60/);
    assert.doesNotMatch(sql, /sms_send_claims|sms_rate_events|organization_invites/);
  });

  it("adds the en route variant to the day claim and limits it to automatic mail", () => {
    const variantSql = readFileSync(
      new URL(
        "../../../supabase/migrations/20270104040000_email_send_claim_variant.sql",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(
      variantSql,
      /unique \(organization_id, kind, entity_id, variant, day\)/,
    );
    assert.match(variantSql, /kind in \('visit_reminder', 'en_route', 'invoice_due'\)/);
    assert.match(variantSql, /late_update/);
    assert.doesNotMatch(variantSql, /organization_messaging_approvals/);
  });
});
