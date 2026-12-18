import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { getTwilioSender, isTwilioConfigured } from "./env.ts";
import { toTwilioE164 } from "./phone.ts";

const KEYS = [
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_FROM_NUMBER",
  "TWILIO_MESSAGING_SERVICE_SID",
] as const;

const saved: Record<string, string | undefined> = {};
for (const key of KEYS) saved[key] = process.env[key];

function clearTwilioEnv() {
  for (const key of KEYS) delete process.env[key];
}

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe("twilio env", () => {
  it("is unconfigured when credentials or a sender are missing", () => {
    clearTwilioEnv();
    assert.equal(isTwilioConfigured(), false);
    process.env.TWILIO_ACCOUNT_SID = "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    process.env.TWILIO_AUTH_TOKEN = "token";
    assert.equal(isTwilioConfigured(), false);
  });

  it("is configured with from number or messaging service", () => {
    clearTwilioEnv();
    process.env.TWILIO_ACCOUNT_SID = "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    process.env.TWILIO_AUTH_TOKEN = "token";
    process.env.TWILIO_FROM_NUMBER = "+15555550100";
    assert.equal(isTwilioConfigured(), true);
    delete process.env.TWILIO_FROM_NUMBER;
    process.env.TWILIO_MESSAGING_SERVICE_SID = "MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    assert.equal(isTwilioConfigured(), true);
  });

  it("prefers the messaging service SID over the from number", () => {
    clearTwilioEnv();
    process.env.TWILIO_FROM_NUMBER = "+15555550100";
    process.env.TWILIO_MESSAGING_SERVICE_SID = "MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    assert.deepEqual(getTwilioSender(), {
      kind: "messaging_service",
      messagingServiceSid: "MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    });
  });
});

describe("twilio phone", () => {
  it("normalizes US display numbers to E.164", () => {
    assert.equal(toTwilioE164("(415) 555-0188"), "+14155550188");
    assert.equal(toTwilioE164("14155550188"), "+14155550188");
    assert.equal(toTwilioE164("+14155550188"), "+14155550188");
    assert.equal(toTwilioE164("not a phone"), null);
  });
});

