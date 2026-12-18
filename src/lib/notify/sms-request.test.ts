import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  contactPreferenceAllowsText,
  parseSmsNotifyRequest,
  smsEntityTable,
} from "./sms-request.ts";

describe("SMS notify request", () => {
  it("accepts kind and entity id only", () => {
    assert.deepEqual(
      parseSmsNotifyRequest({
        kind: "en_route",
        channel: "sms",
        entityId: "job-1",
      }),
      { kind: "en_route", entityId: "job-1", variant: "standard" },
    );
  });

  it("rejects a client-supplied recipient or template fields", () => {
    const withTo = parseSmsNotifyRequest({
      kind: "en_route",
      entityId: "job-1",
      to: "+14155550199",
    });
    assert.equal("error" in withTo, true);
    const withFields = parseSmsNotifyRequest({
      kind: "invoice_sent",
      entityId: "inv-1",
      fields: { businessName: "Evil", payUrl: "https://evil.example" },
    });
    assert.equal("error" in withFields, true);
  });

  it("requires an entity id and maps kinds to tables", () => {
    const missing = parseSmsNotifyRequest({ kind: "visit_reminder" });
    assert.equal("error" in missing, true);
    assert.equal(smsEntityTable("en_route"), "jobs");
    assert.equal(smsEntityTable("invoice_due"), "invoices");
    assert.equal(smsEntityTable("quote_sent"), "quotes");
  });

  it("sends a text only when the customer prefers text", () => {
    assert.equal(contactPreferenceAllowsText("text"), true);
    assert.equal(contactPreferenceAllowsText("calls"), false);
    assert.equal(contactPreferenceAllowsText("none"), false);
    assert.equal(contactPreferenceAllowsText(null), false);
    assert.equal(contactPreferenceAllowsText(undefined), false);
  });
});
