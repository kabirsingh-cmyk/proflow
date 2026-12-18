import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customerContactAllowsEmail,
  parseTrustedEmailRequest,
} from "./email-notify-request.ts";
import {
  consumeEmailNotifyRateLimit,
  EMAIL_NOTIFY_RATE_LIMIT,
  resetEmailNotifyRateLimit,
} from "./email-rate-limit.ts";

describe("email notify request", () => {
  it("accepts a kind and entity id", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "invoice_due",
      channel: "email",
      entityId: "inv-1",
    });
    assert.equal("error" in parsed, false);
    if ("error" in parsed) return;
    assert.equal(parsed.entityId, "inv-1");
    assert.equal(parsed.kind, "invoice_due");
  });

  it("rejects a client recipient", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "en_route",
      channel: "email",
      entityId: "job-1",
      to: "anyone@example.com",
    });
    assert.equal("error" in parsed, true);
    if (!("error" in parsed)) return;
    assert.match(parsed.error, /recipient/i);
  });

  it("rejects client template fields", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "visit_reminder",
      entityId: "job-1",
      fields: { service: "Anything", date: "2026-12-18" },
    });
    assert.equal("error" in parsed, true);
  });

  it("rejects free-form subject and body", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "quote_sent",
      entityId: "quo-1",
      subject: "Hi",
      body: "Custom",
    });
    assert.equal("error" in parsed, true);
  });

  it("requires an entity id", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "portal_invite",
      channel: "email",
    });
    assert.equal("error" in parsed, true);
    if (!("error" in parsed)) return;
    assert.match(parsed.error, /entity id/i);
  });

  it("keeps office follow-up copy and still ignores other fields", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "invoice_followup",
      entityId: "inv-9",
      customSubject: "Past due",
      customBody: "Please call us about the balance.",
    });
    assert.equal("error" in parsed, false);
    if ("error" in parsed) return;
    assert.equal(parsed.customSubject, "Past due");
    assert.equal(parsed.customBody, "Please call us about the balance.");

    const rejected = parseTrustedEmailRequest({
      kind: "invoice_followup",
      entityId: "inv-9",
      fields: {
        customSubject: "Past due",
        customBody: "Please call us.",
        invoiceNumber: "999",
      },
    });
    assert.equal("error" in rejected, true);
  });

  it("rejects follow-up copy on other kinds", () => {
    const parsed = parseTrustedEmailRequest({
      kind: "invoice_due",
      entityId: "inv-1",
      customSubject: "Hi",
      customBody: "Body",
    });
    assert.equal("error" in parsed, true);
  });

  it("requires a timesheet period", () => {
    const missing = parseTrustedEmailRequest({
      kind: "timesheet_nudge",
      entityId: "mem-1",
    });
    assert.equal("error" in missing, true);
    const ok = parseTrustedEmailRequest({
      kind: "timesheet_nudge",
      entityId: "mem-1",
      periodStart: "2026-12-14",
      periodEnd: "2026-12-20",
    });
    assert.equal("error" in ok, false);
  });
});

describe("customer email preference", () => {
  it("blocks email only when the customer asked not to be contacted", () => {
    assert.equal(customerContactAllowsEmail("none"), false);
    assert.equal(customerContactAllowsEmail(null), true);
    assert.equal(customerContactAllowsEmail("text"), true);
    assert.equal(customerContactAllowsEmail("calls"), true);
  });
});

describe("email notify rate limit", () => {
  it("allows 60 sends an hour and then refuses", () => {
    resetEmailNotifyRateLimit();
    const now = Date.parse("2026-12-18T20:00:00.000Z");
    for (let i = 0; i < EMAIL_NOTIFY_RATE_LIMIT; i += 1) {
      assert.equal(consumeEmailNotifyRateLimit("org-a", now + i).ok, true);
    }
    const blocked = consumeEmailNotifyRateLimit("org-a", now + 100);
    assert.equal(blocked.ok, false);
    assert.equal(consumeEmailNotifyRateLimit("org-b", now + 100).ok, true);
    const later = consumeEmailNotifyRateLimit(
      "org-a",
      now + 60 * 60 * 1000 + 200,
    );
    assert.equal(later.ok, true);
  });
});
