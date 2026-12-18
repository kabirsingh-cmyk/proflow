import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  consumeSmsRateLimit,
  resetSmsRateLimitForTests,
  SMS_RATE_LIMIT,
} from "./rate-limit.ts";

afterEach(() => {
  resetSmsRateLimitForTests();
});

describe("SMS rate limit", () => {
  it("allows 60 texts per org per hour and rejects the next", () => {
    const start = 1_700_000_000_000;
    for (let i = 0; i < SMS_RATE_LIMIT; i += 1) {
      assert.equal(consumeSmsRateLimit("org-a", start + i).ok, true);
    }
    const blocked = consumeSmsRateLimit("org-a", start + SMS_RATE_LIMIT);
    assert.equal(blocked.ok, false);
    assert.equal(consumeSmsRateLimit("org-b", start + SMS_RATE_LIMIT).ok, true);
  });

  it("frees a slot after the hour window", () => {
    const start = 1_700_000_000_000;
    for (let i = 0; i < SMS_RATE_LIMIT; i += 1) {
      consumeSmsRateLimit("org-a", start);
    }
    assert.equal(consumeSmsRateLimit("org-a", start + 60 * 60 * 1000 + 1).ok, true);
  });
});
