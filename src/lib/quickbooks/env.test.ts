import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { getQuickBooksCookieSecret } from "./env.ts";

const source = readFileSync(new URL("./env.ts", import.meta.url), "utf8");

describe("QuickBooks cookie secret", () => {
  const originalCookie = process.env.QUICKBOOKS_COOKIE_SECRET;
  const originalClient = process.env.INTUIT_CLIENT_SECRET;

  afterEach(() => {
    if (originalCookie === undefined) delete process.env.QUICKBOOKS_COOKIE_SECRET;
    else process.env.QUICKBOOKS_COOKIE_SECRET = originalCookie;
    if (originalClient === undefined) delete process.env.INTUIT_CLIENT_SECRET;
    else process.env.INTUIT_CLIENT_SECRET = originalClient;
  });

  it("uses QUICKBOOKS_COOKIE_SECRET and does not fall back", () => {
    process.env.QUICKBOOKS_COOKIE_SECRET = "cookie-secret-value";
    process.env.INTUIT_CLIENT_SECRET = "intuit-client-secret";
    assert.equal(getQuickBooksCookieSecret(), "cookie-secret-value");

    delete process.env.QUICKBOOKS_COOKIE_SECRET;
    assert.throws(
      () => getQuickBooksCookieSecret(),
      /QUICKBOOKS_COOKIE_SECRET/,
    );
  });

  it("does not keep the hard-coded demo secret", () => {
    assert.equal(source.includes("proflow-qb-demo-local-secret"), false);
    assert.match(
      source,
      /export function getQuickBooksCookieSecret\(\): string \{\n  const secret = read\("QUICKBOOKS_COOKIE_SECRET"\);/,
    );
  });
});
