import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildQbCreditMemoBody,
  qbCreditMemoDeleteRequest,
  type CreditMemoBodyInput,
} from "./credit-memo-body.ts";

function memo(taxRateBps: number): CreditMemoBodyInput {
  return {
    id: "cm_abc",
    number: 12,
    lineItems: [{ description: "Removed part", quantity: 1, unitCents: 12000 }],
    taxRateBps,
    memo: "Credit for the removed part",
    notes: "Office only",
    issuedAt: "2026-12-18T20:00:00.000Z",
    createdAt: "2026-12-18T19:00:00.000Z",
  };
}

describe("QuickBooks credit memo body", () => {
  it("sends tax after discount when the company uses sales tax", () => {
    const body = buildQbCreditMemoBody(
      memo(875),
      "pat@example.com",
      { customer: "55", item: "9", taxCode: "3" },
      { customNumbers: true, usingSalesTax: true },
    );
    assert.equal(body.ApplyTaxAfterDiscount, true);
    assert.equal(body.DocNumber, "CM-12");
    assert.match(String(body.PrivateNote), /^JobsFlow credit memo cm_abc/);
    const lines = body.Line as Array<{ SalesItemLineDetail?: { TaxCodeRef?: { value?: string } } }>;
    assert.equal(lines[0]?.SalesItemLineDetail?.TaxCodeRef?.value, "TAX");
    const tax = body.TxnTaxDetail as { TxnTaxCodeRef?: { value?: string }; TotalTax?: number };
    assert.equal(tax.TxnTaxCodeRef?.value, "3");
    assert.equal(tax.TotalTax, 10.5);
  });

  it("omits the tax code and tax detail when sales tax is off", () => {
    const body = buildQbCreditMemoBody(
      memo(875),
      "pat@example.com",
      { customer: "55", item: "9", taxCode: null },
      { customNumbers: false, usingSalesTax: false },
    );
    assert.equal(body.DocNumber, undefined);
    assert.equal(body.TxnTaxDetail, undefined);
    const lines = body.Line as Array<{ SalesItemLineDetail?: { TaxCodeRef?: unknown } }>;
    assert.equal(lines[0]?.SalesItemLineDetail?.TaxCodeRef, undefined);
    assert.equal(body.ApplyTaxAfterDiscount, true);
  });
});

describe("QuickBooks credit memo void", () => {
  it("deletes the credit memo, since QuickBooks has no void for CreditMemo", () => {
    const request = qbCreditMemoDeleteRequest("154", "3");
    assert.deepEqual(request.params, { operation: "delete" });
    assert.notEqual(request.params.operation, "void");
    assert.deepEqual(request.body, { Id: "154", SyncToken: "3" });
  });
});
