import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { connectCheckoutAccountMatches } from "./connect-checkout-account.ts";

describe("connect checkout account match", () => {
  it("accepts the workspace connected account", () => {
    assert.equal(connectCheckoutAccountMatches("acct_shop", "acct_shop"), true);
  });

  it("rejects a Standard account that forged another workspace's metadata", () => {
    assert.equal(connectCheckoutAccountMatches("acct_shop", "acct_other"), false);
    assert.equal(connectCheckoutAccountMatches(null, "acct_shop"), false);
    assert.equal(connectCheckoutAccountMatches("acct_shop", ""), false);
  });
});
