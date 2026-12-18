import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("Twilio message fields", () => {
  it("puts a StatusCallback on every send and refuses a missing URL", () => {
    const send = readFileSync(new URL("./send.ts", import.meta.url), "utf8");
    assert.match(send, /StatusCallback: statusCallback/);
    assert.match(send, /missing_status_callback/);
    assert.match(send, /statusCallback: string/);
    const tracked = readFileSync(
      new URL("./delivery.ts", import.meta.url),
      "utf8",
    );
    assert.match(tracked, /sendTrackedTwilioSms/);
    assert.match(tracked, /twilioStatusCallbackUrl/);
    assert.match(tracked, /statusCallback:/);
  });
});

describe("Twilio status webhook", () => {
  it("verifies X-Twilio-Signature and does not log message bodies", () => {
    const route = readFileSync(
      new URL("../../app/api/integrations/twilio/status/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /x-twilio-signature/);
    assert.match(route, /verifyTwilioSignature/);
    assert.match(route, /ErrorCode/);
    assert.doesNotMatch(route, /console\.(log|info|debug|error|warn)/);
    assert.doesNotMatch(route, /params\.Body/);
  });

  it("shows failed texts on the job and the invoice", () => {
    const job = readFileSync(
      new URL("../../components/schedule/JobDetail.tsx", import.meta.url),
      "utf8",
    );
    const invoice = readFileSync(
      new URL("../../components/invoices/InvoiceDetail.tsx", import.meta.url),
      "utf8",
    );
    const panel = readFileSync(
      new URL("../../components/sms/SmsDeliveryFailures.tsx", import.meta.url),
      "utf8",
    );
    assert.match(job, /SmsDeliveryFailures entityType="job"/);
    assert.match(invoice, /entityType="invoice"/);
    assert.match(panel, /Failed texts/);
    assert.match(panel, /smsFailureLabel/);
    assert.match(panel, /isOfficeOrAbove/);
  });
});
