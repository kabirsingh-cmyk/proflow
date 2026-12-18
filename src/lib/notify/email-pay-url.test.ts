import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { intuitEmailPayUrl } from "./email-pay-url.ts";

describe("email pay url", () => {
  it("keeps https links on intuit.com and its subdomains", () => {
    assert.equal(
      intuitEmailPayUrl("https://intuit.com/pay/1"),
      "https://intuit.com/pay/1",
    );
    assert.equal(
      intuitEmailPayUrl("https://connect.intuit.com/pay/1"),
      "https://connect.intuit.com/pay/1",
    );
    assert.equal(
      intuitEmailPayUrl("  https://app.qbo.intuit.com/app/invoice  "),
      "https://app.qbo.intuit.com/app/invoice",
    );
  });

  it("drops any other host, http, or malformed url", () => {
    assert.equal(intuitEmailPayUrl("https://evil.example/pay"), undefined);
    assert.equal(intuitEmailPayUrl("https://intuit.com.evil.example/pay"), undefined);
    assert.equal(intuitEmailPayUrl("http://connect.intuit.com/pay"), undefined);
    assert.equal(intuitEmailPayUrl("https://notintuit.com/pay"), undefined);
    assert.equal(intuitEmailPayUrl("javascript:alert(1)"), undefined);
    assert.equal(intuitEmailPayUrl(""), undefined);
    assert.equal(intuitEmailPayUrl(null), undefined);
  });
});
