import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyAssessment } from "./assessments.ts";
import {
  billedCustomerIds,
  canDeleteCustomer,
  customerDeposits,
  customerProfileInvoices,
  customerProfileJobs,
  customerProfileQuotes,
  customerProfileRequests,
  customerInvoiceTerms,
  invoiceMatchesCustomerFilter,
  jobsMoreHref,
  lastFive,
  paymentsMoreHref,
  quotesMoreHref,
  requestsMoreHref,
} from "./customer-profile.ts";
import { DEFAULT_CUSTOMERS, emptyCustomer } from "./customers.ts";
import { emptyInvoice } from "./invoices.ts";
import { emptyQuote } from "./quotes.ts";
import { emptyRequest, requestsWithAssessments } from "./requests.ts";
import type { Job } from "./schedule.ts";

function job(partial: Partial<Job> & Pick<Job, "id" | "customerId">): Job {
  return {
    title: partial.title ?? "Job",
    date: partial.date ?? "2026-12-20",
    startTime: "09:00",
    durationMinutes: 60,
    status: "scheduled",
    kind: "job",
    siteId: "site-1",
    ...partial,
  } as Job;
}

describe("customer profile lists", () => {
  it("keeps the last five rows", () => {
    assert.deepEqual(lastFive([1, 2, 3, 4, 5, 6]), [1, 2, 3, 4, 5]);
  });

  it("lists service jobs, including completed, and leaves assessments off", () => {
    const rows = customerProfileJobs(
      [
        job({ id: "job-done", customerId: "cus-chen", status: "done", date: "2026-12-01" }),
        job({ id: "job-open", customerId: "cus-chen", date: "2026-12-20" }),
        job({
          id: "job-asm",
          customerId: "cus-chen",
          kind: "assessment",
          date: "2026-12-21",
        }),
        job({ id: "job-other", customerId: "cus-ortiz" }),
      ],
      "cus-chen",
    );
    assert.deepEqual(
      rows.map((row) => row.id),
      ["job-open", "job-done"],
    );
  });

  it("shows assessments as requests and keeps change orders in quotes", () => {
    const assessment = emptyAssessment({
      id: "asm-1",
      customerId: "cus-nguyen",
      siteId: "site-nguyen-1",
    });
    const requests = customerProfileRequests(
      [
        emptyRequest({
          id: "req-1",
          customerId: "cus-nguyen",
          createdAt: "2026-12-19T18:00:00.000Z",
        }),
      ],
      [assessment],
      "cus-nguyen",
    );
    assert.equal(requests.some((row) => row.kind === "assessment"), true);
    assert.equal(
      requestsWithAssessments([], [assessment])[0]?.id,
      "req-from-asm-1",
    );

    const quotes = customerProfileQuotes(
      [
        emptyQuote({
          id: "quo-1",
          customerId: "cus-chen",
          createdAt: "2026-12-05T16:20:00.000Z",
        }),
        emptyQuote({
          id: "quo-co",
          kind: "change_order",
          customerId: "cus-chen",
          createdAt: "2026-12-10T16:20:00.000Z",
        }),
      ],
      "cus-chen",
    );
    assert.deepEqual(
      quotes.map((row) => row.id),
      ["quo-co", "quo-1"],
    );
  });

  it("puts a billed child's invoices on the parent", () => {
    const parent = { ...emptyCustomer(), id: "cus-parent" };
    const child = {
      ...emptyCustomer(),
      id: "cus-child",
      parentCustomerId: "cus-parent",
      billToParent: true,
    };
    const invoices = [
      emptyInvoice({ id: "inv-parent", customerId: "cus-parent", number: 1 }),
      emptyInvoice({ id: "inv-child", customerId: "cus-child", number: 2 }),
    ];
    assert.deepEqual(
      [...billedCustomerIds(parent, [parent, child])].sort(),
      ["cus-child", "cus-parent"],
    );
    assert.deepEqual(
      customerProfileInvoices(invoices, parent, [parent, child]).map(
        (row) => row.id,
      ),
      ["inv-child", "inv-parent"],
    );
    assert.equal(
      invoiceMatchesCustomerFilter("cus-child", "cus-parent", [parent, child]),
      true,
    );
  });

  it("reuses quote deposits and blocks delete when jobs or invoices exist", () => {
    const quotes = [
      emptyQuote({ id: "quo-dep", customerId: "cus-ortiz", depositCents: 25000 }),
      emptyQuote({ id: "quo-none", customerId: "cus-ortiz", depositCents: 0 }),
    ];
    assert.deepEqual(
      customerDeposits(quotes, "cus-ortiz").map((row) => row.id),
      ["quo-dep"],
    );
    assert.equal(
      canDeleteCustomer({
        customerId: "cus-new",
        jobs: [],
        invoices: [],
        quotes: [],
        assessments: [],
        customers: [],
      }),
      true,
    );
    assert.equal(
      canDeleteCustomer({
        customerId: "cus-chen",
        jobs: [{ customerId: "cus-chen" }],
        invoices: [],
        quotes: [],
        assessments: [],
        customers: DEFAULT_CUSTOMERS,
      }),
      false,
    );
  });

  it("blocks delete when the customer has a quote or an assessment", () => {
    assert.equal(
      canDeleteCustomer({
        customerId: "cus-new",
        jobs: [],
        invoices: [],
        quotes: [{ customerId: "cus-new" }],
        assessments: [],
        customers: [],
      }),
      false,
    );
    assert.equal(
      canDeleteCustomer({
        customerId: "cus-new",
        jobs: [],
        invoices: [],
        quotes: [],
        assessments: [{ customerId: "cus-new" }],
        customers: [],
      }),
      false,
    );
    assert.equal(
      canDeleteCustomer({
        customerId: "cus-new",
        jobs: [],
        invoices: [],
        quotes: [{ customerId: "cus-other" }],
        assessments: [{ customerId: "cus-other" }],
        customers: [],
      }),
      true,
    );
  });

  it("uses this customer's payment terms on a new invoice", () => {
    const customer = {
      ...emptyCustomer(),
      id: "cus-chen",
      paymentTerms: "net_15" as const,
    };
    assert.deepEqual(
      customerInvoiceTerms(customer, [customer], "net_7", 45),
      { terms: "net_15", customDueDays: 45 },
    );
  });

  it("uses shop custom days unless the customer terms are custom", () => {
    const shopTermsCustomer = {
      ...emptyCustomer(),
      id: "cus-shop",
      paymentTerms: null,
      customDueDays: 12,
    };
    assert.deepEqual(
      customerInvoiceTerms(shopTermsCustomer, [shopTermsCustomer], "net_7", 45),
      { terms: "net_7", customDueDays: 45 },
    );
    const customCustomer = {
      ...emptyCustomer(),
      id: "cus-custom",
      paymentTerms: "custom" as const,
      customDueDays: 12,
    };
    assert.deepEqual(
      customerInvoiceTerms(customCustomer, [customCustomer], "net_7", 45),
      { terms: "custom", customDueDays: 12 },
    );
  });

  it("opens More on the shop list filtered to this customer", () => {
    const filters = {
      status: "sent",
      siteId: "site-chen-1",
      method: "check",
      date: "this_month",
    };
    assert.equal(
      requestsMoreHref("cus-chen", filters),
      "/requests?customer=cus-chen&status=sent&site=site-chen-1",
    );
    assert.equal(
      quotesMoreHref("cus-chen", filters),
      "/sales?type=quotes&layout=list&customer=cus-chen&status=sent&site=site-chen-1",
    );
    assert.equal(
      jobsMoreHref("cus-chen", filters),
      "/jobs?view=list&customer=cus-chen&status=sent&site=site-chen-1",
    );
    assert.equal(
      paymentsMoreHref("cus-chen", filters),
      "/payments?customer=cus-chen&method=check&date=this_month",
    );
  });
});
