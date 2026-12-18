import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { intuitSmsPayUrl } from "./sms-pay-url.ts";

describe("SMS pay URL", () => {
  it("keeps https Intuit hosts and drops every other host", () => {
    assert.equal(
      intuitSmsPayUrl("https://intuit.com/pay/1"),
      "https://intuit.com/pay/1",
    );
    assert.equal(
      intuitSmsPayUrl("https://connect.intuit.com/pay/abc"),
      "https://connect.intuit.com/pay/abc",
    );
    assert.equal(intuitSmsPayUrl("https://evil.example/pay"), undefined);
    assert.equal(intuitSmsPayUrl("https://intuit.com.evil.example/pay"), undefined);
    assert.equal(intuitSmsPayUrl("https://notintuit.com/pay"), undefined);
    assert.equal(intuitSmsPayUrl("http://connect.intuit.com/pay"), undefined);
    assert.equal(intuitSmsPayUrl("https://localhost/pay"), undefined);
  });
});
