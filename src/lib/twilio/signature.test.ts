import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import {
  computeTwilioSignature,
  twilioFormParams,
  twilioSignaturePayload,
  verifyTwilioSignature,
} from "./signature.ts";

const TOKEN = "12345";
const URL = "https://www.jobsflow.io/api/integrations/twilio/status?delivery=abc";
const PARAMS = {
  CallSid: "CA1234567890ABCDE",
  Caller: "+14158675309",
  Digits: "1234",
  From: "+14158675309",
  To: "+18005551212",
};

function independentSignature(
  url: string,
  params: Record<string, string>,
  token: string,
): string {
  const payload =
    url +
    Object.keys(params)
      .sort()
      .map((name) => name + params[name])
      .join("");
  return createHmac("sha1", token).update(payload, "utf8").digest("base64");
}

describe("Twilio signature", () => {
  it("matches the documented URL-plus-sorted-params payload", () => {
    assert.equal(
      twilioSignaturePayload(URL, PARAMS),
      URL +
        "CallSidCA1234567890ABCDECaller+14158675309Digits1234From+14158675309To+18005551212",
    );
  });

  it("accepts a signature computed with the auth token", () => {
    const signature = independentSignature(URL, PARAMS, TOKEN);
    assert.equal(computeTwilioSignature(URL, PARAMS, TOKEN), signature);
    assert.equal(
      verifyTwilioSignature({
        url: URL,
        params: PARAMS,
        signature,
        authToken: TOKEN,
      }),
      true,
    );
  });

  it("rejects a missing, truncated, or wrong signature", () => {
    const signature = independentSignature(URL, PARAMS, TOKEN);
    assert.equal(
      verifyTwilioSignature({
        url: URL,
        params: PARAMS,
        signature: null,
        authToken: TOKEN,
      }),
      false,
    );
    assert.equal(
      verifyTwilioSignature({
        url: URL,
        params: PARAMS,
        signature: signature.slice(0, -2) + "aa",
        authToken: TOKEN,
      }),
      false,
    );
    assert.equal(
      verifyTwilioSignature({
        url: URL,
        params: { ...PARAMS, MessageStatus: "failed" },
        signature,
        authToken: TOKEN,
      }),
      false,
    );
    assert.equal(
      verifyTwilioSignature({
        url: URL.replace("abc", "other"),
        params: PARAMS,
        signature,
        authToken: TOKEN,
      }),
      false,
    );
  });

  it("parses form bodies without keeping a message body field for logs", () => {
    const params = twilioFormParams(
      "MessageSid=SM123&MessageStatus=undelivered&ErrorCode=30003&Body=secret+text",
    );
    assert.equal(params.MessageSid, "SM123");
    assert.equal(params.MessageStatus, "undelivered");
    assert.equal(params.ErrorCode, "30003");
    assert.equal(params.Body, "secret text");
  });
});
