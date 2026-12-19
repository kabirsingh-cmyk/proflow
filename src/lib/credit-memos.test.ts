import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  balanceAfterCredits,
  creditFitsAmount,
  creditMemoTaxCents,
  creditMemoTotalCents,
  creditRoomCents,
  portalCreditMemoLine,
  type CreditMemoMathLine,
} from "./credit-memo-math.ts";
import {
  changeOrderCreditMemoLines,
  changeOrderCreditMemoTaxRateBps,
  changeOrderTotalCents,
  type ChangeOrderQuote,
} from "./change-orders.ts";

function line(unitCents: number, quantity = 1): CreditMemoMathLine {
  return { description: "Credit", quantity, unitCents };
}

describe("credit memo totals", () => {
  it("adds tax after the lines and rounds half cents up", () => {
    const memo = { lineItems: [line(333, 1.5)], taxRateBps: 875 };
    // 1.5 × 333 = 499.5 → 500. Tax 500 × 8.75% = 43.75 → 44.
    assert.equal(creditMemoTotalCents({ lineItems: [line(333, 1.5)], taxRateBps: 0 }), 500);
    assert.equal(creditMemoTaxCents(memo), 44);
    assert.equal(creditMemoTotalCents(memo), 544);
  });

  it("rounds a tax amount that lands on a half cent", () => {
    // 1000 × 8.75% = 87.5 → 88.
    assert.equal(creditMemoTaxCents({ lineItems: [line(1000)], taxRateBps: 875 }), 88);
  });
});

describe("credit memo invoice cap", () => {
  it("allows a credit up to the remaining balance plus what is already paid", () => {
    const room = creditRoomCents({
      status: "sent",
      totalCents: 10000,
      paidCents: 2500,
      issuedCreditCents: 0,
    });
    assert.equal(room, 10000);
    assert.equal(creditFitsAmount(10000, room), true);
    assert.equal(creditFitsAmount(10001, room), false);
  });

  it("still allows a credit on a paid invoice, up to the invoice total", () => {
    const room = creditRoomCents({
      status: "paid",
      totalCents: 10000,
      paidCents: 10000,
      issuedCreditCents: 0,
    });
    assert.equal(creditFitsAmount(10000, room), true);
    assert.equal(creditFitsAmount(10001, room), false);
  });

  it("subtracts credits already issued", () => {
    const room = creditRoomCents({
      status: "sent",
      totalCents: 10000,
      paidCents: 0,
      issuedCreditCents: 6000,
    });
    assert.equal(creditFitsAmount(4000, room), true);
    assert.equal(creditFitsAmount(4001, room), false);
  });

  it("reduces the invoice balance and never goes below zero", () => {
    assert.equal(
      balanceAfterCredits({
        status: "sent",
        totalCents: 10000,
        paidCents: 0,
        creditAppliedCents: 2500,
      }),
      7500,
    );
    assert.equal(
      balanceAfterCredits({
        status: "sent",
        totalCents: 10000,
        paidCents: 0,
        creditAppliedCents: 50000,
      }),
      0,
    );
  });
});

describe("portal credit line", () => {
  it("uses plain US wording", () => {
    assert.equal(
      portalCreditMemoLine({
        number: 12,
        lineItems: [line(12000)],
        taxRateBps: 0,
        issuedAt: "2026-12-18T20:00:00.000Z",
      }),
      "Credit CM-12 for $120.00 on Dec 18, 2026",
    );
  });
});

describe("change order credit lines", () => {
  it("turns credit change-order lines into positive amounts", () => {
    const quote = {
      id: "co-1",
      kind: "change_order",
      changeOrderNumber: 4,
      services: [
        {
          id: "s1",
          name: "Removed part",
          description: "",
          quantity: 1,
          unitCents: -12000,
          priceBookItemId: null,
          itemType: "material",
        },
      ],
    } as ChangeOrderQuote;
    const lines = changeOrderCreditMemoLines(quote);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.unitCents, 12000);
    assert.equal(lines[0]?.quantity, 1);
  });

  it("credits a mixed change order for the net amount, including tax", () => {
    const quote = {
      id: "co-mix",
      kind: "change_order",
      changeOrderNumber: 7,
      taxRateBps: 875,
      services: [
        {
          id: "add",
          name: "Added part",
          description: "",
          quantity: 1,
          unitCents: 20000,
          priceBookItemId: null,
          itemType: "material",
        },
        {
          id: "remove",
          name: "Removed part",
          description: "",
          quantity: 1,
          unitCents: -50000,
          priceBookItemId: null,
          itemType: "material",
        },
      ],
    } as ChangeOrderQuote;
    // Net subtotal -$300.00. Tax round(-30000 * 875 / 10000) = -$26.25.
    // Net credit is $326.25, not the $700 of the absolute line amounts.
    assert.equal(changeOrderTotalCents(quote), -32625);
    const lines = changeOrderCreditMemoLines(quote);
    const taxRateBps = changeOrderCreditMemoTaxRateBps(quote);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.description, "Credit for change order CO-7");
    assert.equal(
      creditMemoTotalCents({ lineItems: lines, taxRateBps }),
      Math.abs(changeOrderTotalCents(quote)),
    );
    assert.equal(creditMemoTotalCents({ lineItems: lines, taxRateBps }), 32625);
  });

  it("keeps a mixed credit equal to the net when negative tax rounds the other way", () => {
    const quote = {
      id: "co-half",
      kind: "change_order",
      changeOrderNumber: 8,
      taxRateBps: 875,
      services: [
        {
          id: "add",
          name: "Added part",
          description: "",
          quantity: 1,
          unitCents: 1000,
          priceBookItemId: null,
          itemType: "material",
        },
        {
          id: "remove",
          name: "Removed part",
          description: "",
          quantity: 1,
          unitCents: -2000,
          priceBookItemId: null,
          itemType: "material",
        },
      ],
    } as ChangeOrderQuote;
    // Net subtotal -$10.00. round(-87.5) = -87, so the net credit is $10.87.
    // Taxing $10.00 at 8.75% would round to $10.88.
    assert.equal(changeOrderTotalCents(quote), -1087);
    const lines = changeOrderCreditMemoLines(quote);
    const taxRateBps = changeOrderCreditMemoTaxRateBps(quote);
    assert.equal(
      creditMemoTotalCents({ lineItems: lines, taxRateBps }),
      Math.abs(changeOrderTotalCents(quote)),
    );
  });
});
