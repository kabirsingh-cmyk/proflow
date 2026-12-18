import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SMS_RATE_LIMIT, SMS_RATE_WINDOW_MS } from "./rate-limit.ts";

describe("SMS rate limit", () => {
  it("caps each org at 60 texts per rolling hour", () => {
    assert.equal(SMS_RATE_LIMIT, 60);
    assert.equal(SMS_RATE_WINDOW_MS, 60 * 60 * 1000);
  });
});
