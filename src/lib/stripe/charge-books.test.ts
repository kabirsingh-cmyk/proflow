import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  disputeHeldCents,
  disputeHoldsFunds,
  stripeChargeCollectedCents,
  stripePaymentAmountToKeep,
} from "./charge-books.ts";

describe("stripe refund and dispute books", () => {
  it("holds funds for open and lost disputes only", () => {
    assert.equal(disputeHoldsFunds("needs_response"), true);
    assert.equal(disputeHoldsFunds("under_review"), true);
    assert.equal(disputeHoldsFunds("lost"), true);
    assert.equal(disputeHoldsFunds("won"), false);
    assert.equal(disputeHoldsFunds("warning_needs_response"), false);
  });

  it("subtracts refunds and held disputes from the charge", () => {
    assert.equal(
      stripeChargeCollectedCents({
        amountCents: 8000,
        amountRefundedCents: 1500,
        disputeHeldCents: 0,
      }),
      6500,
    );
    assert.equal(
      disputeHeldCents([
        { status: "needs_response", amount: 8000 },
        { status: "won", amount: 8000 },
      ]),
      8000,
    );
    assert.equal(
      stripeChargeCollectedCents({
        amountCents: 8000,
        amountRefundedCents: 0,
        disputeHeldCents: 8000,
      }),
      0,
    );
  });

  it("never keeps more than the payment that was recorded", () => {
    assert.equal(
      stripePaymentAmountToKeep({ originalCents: 8000, collectedCents: 8000 }),
      8000,
    );
    assert.equal(
      stripePaymentAmountToKeep({ originalCents: 8000, collectedCents: 2500 }),
      2500,
    );
    assert.equal(
      stripePaymentAmountToKeep({ originalCents: 8000, collectedCents: 0 }),
      0,
    );
  });
});
