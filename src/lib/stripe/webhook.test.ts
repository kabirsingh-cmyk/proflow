import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import Stripe from "stripe";
import { verifyStripeWebhookEvent } from "./webhook.ts";

const PLATFORM_SECRET = "whsec_platform_test_secret";
const CONNECT_SECRET = "whsec_connect_test_secret";

const stripe = new Stripe("sk_test_webhook_unit_test", {
  apiVersion: "2026-02-25.clover",
});

function payload(account?: string) {
  return JSON.stringify({
    id: "evt_test_webhook",
    object: "event",
    type: "account.updated",
    ...(account ? { account } : {}),
    data: {
      object: {
        id: account || "acct_platform",
        object: "account",
      },
    },
  });
}

function sign(rawBody: string, secret: string) {
  return stripe.webhooks.generateTestHeaderString({
    payload: rawBody,
    secret,
  });
}

describe("stripe webhook dual-secret verification", () => {
  const originalPlatform = process.env.STRIPE_WEBHOOK_SECRET;
  const originalConnect = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;

  afterEach(() => {
    if (originalPlatform === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = originalPlatform;
    if (originalConnect === undefined) {
      delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    } else {
      process.env.STRIPE_CONNECT_WEBHOOK_SECRET = originalConnect;
    }
  });

  it("verifies a platform event signed with STRIPE_WEBHOOK_SECRET", () => {
    process.env.STRIPE_WEBHOOK_SECRET = PLATFORM_SECRET;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = CONNECT_SECRET;
    const rawBody = payload();
    const result = verifyStripeWebhookEvent(
      stripe,
      rawBody,
      sign(rawBody, PLATFORM_SECRET),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.secretKind, "platform");
    assert.equal(result.source, "platform");
    assert.equal(result.event.type, "account.updated");
    assert.equal(result.event.account, undefined);
  });

  it("verifies a connected-account event signed with STRIPE_CONNECT_WEBHOOK_SECRET", () => {
    process.env.STRIPE_WEBHOOK_SECRET = PLATFORM_SECRET;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = CONNECT_SECRET;
    const rawBody = payload("acct_connected_1");
    const result = verifyStripeWebhookEvent(
      stripe,
      rawBody,
      sign(rawBody, CONNECT_SECRET),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.secretKind, "connect");
    assert.equal(result.source, "connect");
    assert.equal(result.event.account, "acct_connected_1");
  });

  it("rejects a payload signed with neither configured secret", () => {
    process.env.STRIPE_WEBHOOK_SECRET = PLATFORM_SECRET;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = CONNECT_SECRET;
    const rawBody = payload("acct_connected_1");
    const result = verifyStripeWebhookEvent(
      stripe,
      rawBody,
      sign(rawBody, "whsec_wrong_secret"),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error, "bad_signature");
  });

  it("still verifies the remaining secret when one env var is missing", () => {
    process.env.STRIPE_WEBHOOK_SECRET = PLATFORM_SECRET;
    delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    const rawBody = payload();
    const result = verifyStripeWebhookEvent(
      stripe,
      rawBody,
      sign(rawBody, PLATFORM_SECRET),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.secretKind, "platform");
  });
});
