import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendChangeOrderToDraftInvoice,
  applyChangeOrderToJob,
  changeOrderTotalCents,
  formatChangeOrderLabel,
  formatSignedMoney,
  jobChangeOrderTotals,
  planInvoiceForApprovedChangeOrder,
  type ChangeOrderInvoice,
  type ChangeOrderJob,
  type ChangeOrderQuote,
} from "./change-orders.ts";

function line(
  id: string,
  unitCents: number,
  quantity = 1,
): ChangeOrderQuote["services"][number] {
  return {
    id,
    name: id,
    description: "",
    quantity,
    unitCents,
    priceBookItemId: null,
    itemType: "labor",
  };
}

function co(
  partial: Partial<ChangeOrderQuote> & Pick<ChangeOrderQuote, "id" | "services">,
): ChangeOrderQuote {
  return {
    kind: "change_order",
    number: 2000,
    status: "accepted",
    title: "Change",
    taxRateBps: 0,
    jobId: "job-1",
    parentQuoteId: "quo-1",
    changeOrderNumber: 1,
    customerId: "cus-1",
    siteId: "site-1",
    ...partial,
  };
}

describe("change order totals", () => {
  it("prices a positive change with tax", () => {
    const quote = co({
      id: "co-pos",
      taxRateBps: 875,
      services: [line("disconnect", 34000)],
    });
    // 34000 + round(34000 * 875 / 10000) = 34000 + 2975
    assert.equal(changeOrderTotalCents(quote), 36975);
  });

  it("prices a negative change with tax as a credit", () => {
    const quote = co({
      id: "co-neg",
      taxRateBps: 875,
      changeOrderNumber: 2,
      services: [line("credit", -12000)],
    });
    // -12000 + round(-12000 * 875 / 10000) = -12000 - 1050
    assert.equal(changeOrderTotalCents(quote), -13050);
    assert.equal(formatSignedMoney(-12000), "−$120");
    assert.equal(formatSignedMoney(34000), "+$340");
  });

  it("prices a mixed change with tax", () => {
    const quote = co({
      id: "co-mix",
      taxRateBps: 1000,
      services: [line("add", 20000), line("remove", -5000)],
    });
    // subtotal 15000, tax 1500
    assert.equal(changeOrderTotalCents(quote), 16500);
  });

  it("leaves pending, declined, and void changes out of the job total", () => {
    const parent = {
      services: [line("original", 100000)],
      taxRateBps: 0,
    };
    const quotes = [
      co({ id: "a", status: "accepted", services: [line("add", 34000)] }),
      co({
        id: "b",
        status: "sent",
        changeOrderNumber: 2,
        services: [line("pending", 5000)],
      }),
      co({
        id: "c",
        status: "declined",
        changeOrderNumber: 3,
        services: [line("no", 9000)],
      }),
      co({
        id: "d",
        status: "void",
        changeOrderNumber: 4,
        services: [line("void", 1000)],
      }),
    ];
    const totals = jobChangeOrderTotals(
      { id: "job-1", priceCents: 134000 },
      quotes,
      parent,
    );
    assert.equal(totals.originalCents, 100000);
    assert.equal(totals.approvedChangesCents, 34000);
    assert.equal(totals.jobTotalCents, 134000);
  });

  it("labels a change order with the original quote number", () => {
    assert.equal(
      formatChangeOrderLabel(
        { changeOrderNumber: 1, parentQuoteId: "quo-1" },
        1042,
      ),
      "Q-1042 · CO-1",
    );
  });
});

describe("applying a change order", () => {
  const job: ChangeOrderJob = {
    id: "job-1",
    title: "RTU",
    service: "Repair",
    priceCents: 100000,
    priceBookLines: [],
    activity: [],
    invoiceId: null,
    customerId: "cus-1",
    siteId: "site-1",
  };

  it("adds lines once when approval is retried", () => {
    const quote = co({
      id: "co-1",
      taxRateBps: 0,
      services: [line("Disconnect", 34000)],
    });
    const first = applyChangeOrderToJob(job, quote, "2026-12-18T00:00:00.000Z");
    assert.equal(first.applied, true);
    assert.equal(first.job.priceBookLines.length, 1);
    assert.equal(first.job.priceBookLines[0]?.name, "CO-1: Disconnect");
    assert.equal(first.job.priceBookLines[0]?.changeOrderId, "co-1");
    assert.equal(first.job.priceCents, 134000);
    assert.equal(
      first.job.activity?.[0]?.label,
      "Change order CO-1 approved (+$340)",
    );

    const second = applyChangeOrderToJob(first.job, quote);
    assert.equal(second.applied, false);
    assert.equal(second.job.priceBookLines.length, 1);
    assert.equal(second.job.priceCents, 134000);
  });

  it("adds a credit line to a draft invoice once", () => {
    const quote = co({
      id: "co-2",
      changeOrderNumber: 2,
      services: [line("Removed part", -12000)],
    });
    const draft: ChangeOrderInvoice = {
      id: "inv-1",
      number: 10,
      customerId: "cus-1",
      siteId: "site-1",
      jobId: "job-1",
      status: "draft",
      lineItems: [
        {
          id: "l1",
          description: "Original",
          quantity: 1,
          unitCents: 100000,
        },
      ],
      taxRateBps: 0,
      notes: "",
      memo: "",
      activity: [],
      version: 3,
      updatedAt: "2026-12-18T00:00:00.000Z",
    };
    const first = appendChangeOrderToDraftInvoice(draft, quote);
    assert.equal(first.applied, true);
    assert.equal(
      first.invoice.lineItems.some((item) => item.unitCents === -12000),
      true,
    );
    assert.match(first.invoice.activity[0]?.label ?? "", /CO-2/);
    const second = appendChangeOrderToDraftInvoice(first.invoice, quote);
    assert.equal(second.applied, false);
    assert.equal(second.invoice.lineItems.length, first.invoice.lineItems.length);
  });

  it("plans a separate invoice when the job invoice is already sent", () => {
    const quote = co({ id: "co-3", changeOrderNumber: 3, services: [line("x", 1000)] });
    const sent: ChangeOrderInvoice = {
      id: "inv-sent",
      number: 11,
      customerId: "cus-1",
      siteId: null,
      jobId: "job-1",
      status: "sent",
      lineItems: [],
      taxRateBps: 0,
      notes: "",
      memo: "",
      activity: [],
      version: 4,
      updatedAt: "2026-12-18T00:00:00.000Z",
      qboSyncToken: "7",
    };
    const plan = planInvoiceForApprovedChangeOrder(
      [sent],
      { id: "job-1", invoiceId: "inv-sent" },
      quote,
    );
    assert.equal(plan.action, "create_separate");
  });

  it("blocks a credit when the job invoice is already sent or paid", () => {
    const quote = co({
      id: "co-credit",
      changeOrderNumber: 4,
      services: [line("Removed part", -12000)],
    });
    const sent: ChangeOrderInvoice = {
      id: "inv-sent",
      number: 11,
      customerId: "cus-1",
      siteId: null,
      jobId: "job-1",
      status: "sent",
      lineItems: [],
      taxRateBps: 0,
      notes: "",
      memo: "",
      activity: [],
      version: 4,
      updatedAt: "2026-12-18T00:00:00.000Z",
      qboSyncToken: "7",
    };
    const plan = planInvoiceForApprovedChangeOrder(
      [sent],
      { id: "job-1", invoiceId: "inv-sent" },
      quote,
    );
    assert.equal(plan.action, "blocked");
    if (plan.action === "blocked") {
      assert.equal(
        plan.message,
        "This job's invoice is already sent. Issue a credit or refund instead.",
      );
    }

    const paid = planInvoiceForApprovedChangeOrder(
      [{ ...sent, id: "inv-paid", status: "paid" }],
      { id: "job-1", invoiceId: "inv-paid" },
      quote,
    );
    assert.equal(paid.action, "blocked");
  });
});
