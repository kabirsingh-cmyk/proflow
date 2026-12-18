import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { twilioStatusCallbackUrl } from "./callback-url.ts";
import { smsFailureLabel, smsKindsForEntity } from "./delivery-display.ts";
import {
  mapTwilioDeliveryStatus,
  shouldApplyDeliveryStatus,
} from "./delivery-status.ts";

const migration = readFileSync(
  new URL(
    "../../../supabase/migrations/20270104050000_sms_delivery_status.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("SMS delivery migration", () => {
  it("stores status and the Twilio error code without a message body", () => {
    assert.match(migration, /create table if not exists public\.sms_deliveries/);
    assert.match(migration, /error_code text/);
    assert.match(migration, /sms_deliveries_office_select/);
    assert.match(migration, /current_user_is_office_or_above/);
    assert.doesNotMatch(migration, /\bbody\b/);
    assert.doesNotMatch(migration, /message_body/);
  });
});

describe("SMS delivery status", () => {
  it("builds a StatusCallback URL for the send", () => {
    assert.equal(
      twilioStatusCallbackUrl("https://www.jobsflow.io", "deliv-1"),
      "https://www.jobsflow.io/api/integrations/twilio/status?delivery=deliv-1",
    );
  });

  it("maps carrier failure and delivery", () => {
    assert.equal(mapTwilioDeliveryStatus("delivered"), "delivered");
    assert.equal(mapTwilioDeliveryStatus("failed"), "failed");
    assert.equal(mapTwilioDeliveryStatus("undelivered"), "failed");
    assert.equal(mapTwilioDeliveryStatus("queued"), "queued");
  });

  it("does not let a later queued callback hide a delivery", () => {
    assert.equal(shouldApplyDeliveryStatus("delivered", "queued"), false);
    assert.equal(shouldApplyDeliveryStatus("sent", "failed"), true);
    assert.equal(shouldApplyDeliveryStatus("failed", "delivered"), true);
  });

  it("labels failed texts for the office with the Twilio error code", () => {
    assert.equal(
      smsFailureLabel("invoice_sent", "30003"),
      "Invoice text failed to deliver (Twilio 30003)",
    );
    assert.equal(
      smsFailureLabel("en_route", null),
      "On my way text failed to deliver",
    );
    assert.deepEqual(smsKindsForEntity("job"), [
      "visit_reminder",
      "en_route",
      "service_report",
    ]);
    assert.deepEqual(smsKindsForEntity("invoice"), [
      "invoice_sent",
      "invoice_due",
    ]);
  });
});
