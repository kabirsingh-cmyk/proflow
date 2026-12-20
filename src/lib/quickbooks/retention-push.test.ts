import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyCustomer } from "../customers.ts";
import { emptyInvoice, invoiceSubtotalCents, invoiceTaxCents } from "../invoices.ts";
import { buildQbInvoiceBody } from "./invoice-body.ts";
import {
  pickRetentionItem,
  retentionItemProblem,
  RETENTION_ITEM_MISSING_MESSAGE,
} from "./retention-item.ts";

const customer = emptyCustomer();
customer.email = "pat@example.com";

function holdInvoice() {
  return emptyInvoice({
    id: "inv-hold",
    number: 12,
    customerId: customer.id,
    jobId: "job-1",
    status: "sent",
    issueDate: "2026-12-19",
    dueDate: "2026-12-26",
    taxRateBps: 1000,
    memo: "Thanks",
    notes: "",
    lineItems: [
      { id: "work", description: "Lobby RTU", quantity: 1, unitCents: 100000 },
      { id: "discount", description: "Goodwill", quantity: 1, unitCents: -5000 },
      {
        id: "hold",
        description: "Retention held (10%)",
        quantity: 1,
        unitCents: -9500,
        isRetention: true,
      },
    ],
  });
}

function releaseInvoice() {
  return emptyInvoice({
    id: "inv-release",
    number: 13,
    customerId: customer.id,
    jobId: "job-1",
    status: "sent",
    issueDate: "2026-12-20",
    dueDate: "2027-01-19",
    taxRateBps: 1000,
    isRetentionRelease: true,
    lineItems: [
      {
        id: "release",
        description: "Retention release 1 — Lobby RTU",
        quantity: 1,
        unitCents: 9500,
        isRetentionRelease: true,
      },
    ],
  });
}

type Line = {
  DetailType?: string;
  Amount?: number;
  Description?: string;
  SalesItemLineDetail?: { ItemRef?: { value?: string }; UnitPrice?: number; TaxCodeRef?: { value?: string } };
  DiscountLineDetail?: { PercentBased?: boolean };
};

describe("QuickBooks retention item", () => {
  it("prefers a service item named Retention", () => {
    const picked = pickRetentionItem([
      { Id: "1", Name: "Services", Type: "Service" },
      { Id: "2", Name: "Retainage", Type: "Service" },
      { Id: "3", Name: "Retention", Type: "Service" },
      { Id: "4", Name: "Retention", Type: "Inventory" },
    ]);
    assert.equal(picked?.Id, "3");
  });

  it("accepts Retainage when Retention is missing, and ignores other items", () => {
    assert.equal(
      pickRetentionItem([
        { Id: "1", Name: "Services", Type: "Service" },
        { Id: "9", Name: " retainage ", Type: "NonInventory" },
      ])?.Id,
      "9",
    );
    assert.equal(pickRetentionItem([{ Id: "1", Name: "Services", Type: "Service" }]), null);
  });

  it("requires the item to post to an Other Current Asset", () => {
    const item = {
      Id: "3",
      Name: "Retention",
      Type: "Service",
      Taxable: true,
      IncomeAccountRef: { value: "88", name: "Retainage Receivable" },
    };
    assert.equal(
      retentionItemProblem(item, { Id: "88", Name: "Retainage Receivable", AccountType: "Other Current Asset" }, { requireTaxable: true }),
      null,
    );
    assert.match(
      retentionItemProblem(item, { Id: "88", Name: "Services", AccountType: "Income" }, { requireTaxable: false }) ?? "",
      /posts to Services/,
    );
    assert.match(
      retentionItemProblem({ ...item, Taxable: false }, { Id: "88", Name: "Retainage Receivable", AccountType: "Other Current Asset" }, { requireTaxable: true }) ?? "",
      /not taxable/,
    );
    assert.equal(
      retentionItemProblem({ ...item, Taxable: false }, { Id: "88", Name: "Retainage Receivable", AccountType: "Other Current Asset" }, { requireTaxable: false }),
      null,
    );
  });
});

describe("QuickBooks invoice body with retention", () => {
  it("books the hold on the Retention item and leaves a real discount as a discount", () => {
    const invoice = holdInvoice();
    const body = buildQbInvoiceBody(
      invoice,
      customer,
      { customer: "55", item: "7", retentionItem: "3", taxCode: "4" },
      { customNumbers: true, usingSalesTax: true },
    );
    const lines = body.Line as Line[];
    const work = lines.find((line) => line.Description === "Lobby RTU");
    const hold = lines.find((line) => line.Description === "Retention held (10%)");
    const discount = lines.find((line) => line.DetailType === "DiscountLineDetail");
    assert.equal(work?.SalesItemLineDetail?.ItemRef?.value, "7");
    assert.equal(hold?.DetailType, "SalesItemLineDetail");
    assert.equal(hold?.Amount, -95);
    assert.equal(hold?.SalesItemLineDetail?.ItemRef?.value, "3");
    assert.equal(hold?.SalesItemLineDetail?.UnitPrice, -95);
    assert.equal(hold?.SalesItemLineDetail?.TaxCodeRef?.value, "TAX");
    assert.equal(discount?.Amount, 50);
    assert.equal(discount?.Description, "Goodwill");
    assert.equal(lines.filter((line) => line.DetailType === "DiscountLineDetail").length, 1);
    const preTax = lines.reduce((sum, line) => {
      const amount = Math.round((line.Amount ?? 0) * 100);
      return line.DetailType === "DiscountLineDetail" ? sum - amount : sum + amount;
    }, 0);
    assert.equal(preTax, invoiceSubtotalCents(invoice));
    const tax = body.TxnTaxDetail as { TotalTax?: number };
    assert.equal(tax.TotalTax, invoiceTaxCents(invoice) / 100);
  });

  it("books a release on the same Retention item", () => {
    const body = buildQbInvoiceBody(
      releaseInvoice(),
      customer,
      { customer: "55", item: "7", retentionItem: "3", taxCode: "4" },
      { customNumbers: false, usingSalesTax: true },
    );
    const lines = body.Line as Line[];
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.Amount, 95);
    assert.equal(lines[0]?.SalesItemLineDetail?.ItemRef?.value, "3");
    assert.equal(lines[0]?.SalesItemLineDetail?.UnitPrice, 95);
  });

  it("refuses to fold a retention line into a discount when the item is missing", () => {
    assert.throws(
      () =>
        buildQbInvoiceBody(
          holdInvoice(),
          customer,
          { customer: "55", item: "7", taxCode: null },
          { customNumbers: false, usingSalesTax: false },
        ),
      (err: unknown) => err instanceof Error && err.message === RETENTION_ITEM_MISSING_MESSAGE,
    );
  });

  it("still sends an ordinary invoice with no Retention item", () => {
    const invoice = emptyInvoice({
      lineItems: [
        { id: "work", description: "Tune-up", quantity: 1, unitCents: 20000 },
        { id: "discount", description: "Coupon", quantity: 1, unitCents: -2000 },
      ],
      taxRateBps: 0,
    });
    const body = buildQbInvoiceBody(
      invoice,
      customer,
      { customer: "55", item: "7", taxCode: null },
      { customNumbers: false, usingSalesTax: false },
    );
    const lines = body.Line as Line[];
    assert.equal(lines[0]?.SalesItemLineDetail?.ItemRef?.value, "7");
    assert.equal(lines[1]?.DetailType, "DiscountLineDetail");
    assert.equal(lines[1]?.Amount, 20);
  });
});
