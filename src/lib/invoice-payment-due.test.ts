import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  invoiceCollectibleCents,
  paymentFitsStillOwed,
  paymentStillOwedCents,
} from "./invoice-payment-due.ts";

describe("invoice payment due after credits", () => {
  it("subtracts issued credits when QuickBooks is not connected", () => {
    assert.equal(
      paymentStillOwedCents({
        totalCents: 10000,
        paidCents: 0,
        issuedCreditCents: 4000,
        quickBooksConnected: false,
      }),
      6000,
    );
    assert.equal(
      invoiceCollectibleCents({
        totalCents: 10000,
        issuedCreditCents: 4000,
        quickBooksConnected: false,
      }),
      6000,
    );
  });

  it("does not subtract credits when QuickBooks is connected", () => {
    assert.equal(
      paymentStillOwedCents({
        totalCents: 10000,
        paidCents: 2500,
        issuedCreditCents: 4000,
        quickBooksConnected: true,
      }),
      7500,
    );
  });

  it("refuses a payment larger than the credited balance", () => {
    const owed = paymentStillOwedCents({
      totalCents: 10000,
      paidCents: 1000,
      issuedCreditCents: 4000,
      quickBooksConnected: false,
    });
    assert.equal(owed, 5000);
    assert.equal(paymentFitsStillOwed(5000, owed), true);
    assert.equal(paymentFitsStillOwed(5001, owed), false);
    assert.equal(paymentFitsStillOwed(0, owed), false);
  });
});
