import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { Customer } from "./customers.ts";
import {
  invoicedAndCollectedByMonth,
  jobsNeedingInvoice,
  moneyNow,
  needsYouNow,
  quoteIsQuiet,
  stopIsLate,
  stopsByTech,
} from "./dashboard-today.ts";
import type { Invoice } from "./invoices.ts";
import type { InvoicePayment } from "./payments.ts";
import { paymentInDateRange } from "./payments-page.ts";
import type { Quote } from "./quotes.ts";
import type { Job } from "./schedule.ts";
import { resetWorkspace, setWorkspaceStateForTests } from "./workspace/store.ts";

/** A Wednesday. The week starts Monday 11. */
const TODAY = "2027-01-13";

const job = (patch: Partial<Job> & { id: string }) =>
  ({
    kind: "job",
    title: "Visit",
    customerId: "cus-1",
    status: "scheduled",
    date: TODAY,
    startTime: "09:00",
    crewId: null,
    assigneeId: "mem-a",
    invoiceId: null,
    seriesId: null,
    recurrence: "none",
    priceCents: null,
    sortOrder: 0,
    onDemand: false,
    ...patch,
  }) as Job;

const invoice = (patch: Partial<Invoice> & { id: string }, dollars = 100) =>
  ({
    customerId: "cus-1",
    jobId: null,
    status: "sent",
    issueDate: "2027-01-02",
    dueDate: "2027-01-31",
    lineItems: [{ id: "line", description: "Work", quantity: 1, unitCents: dollars * 100 }],
    taxRateBps: 0,
    ...patch,
  }) as Invoice;

const payment = (receivedOn: string, dollars: number) =>
  ({ id: receivedOn, invoiceId: "i", receivedOn, amountCents: dollars * 100 }) as InvoicePayment;

const quote = (patch: Partial<Quote>) =>
  ({ id: "q", status: "sent", sentAt: "2027-01-06T18:00:00Z", validUntil: "", services: [], taxRateBps: 0, ...patch }) as Quote;

const needs = (patch: Partial<Parameters<typeof needsYouNow>[0]>) =>
  needsYouNow({
    jobs: [],
    invoices: [],
    customers: [],
    quotes: [],
    newRequestDates: [],
    suggestionCount: 0,
    today: TODAY,
    ...patch,
  });

afterEach(() => resetWorkspace());

describe("Needs you now", () => {
  it("shows nothing when nothing is waiting", () => {
    assert.deepEqual(needs({ invoices: [invoice({ id: "paid", status: "paid" })] }), []);
  });

  it("counts overdue invoices by what is still owed", () => {
    const [row] = needs({
      invoices: [
        invoice({ id: "late", dueDate: "2027-01-03", amountPaidCents: 4000 }),
        invoice({ id: "not-due" }),
      ],
    });
    assert.equal(row.count, 1);
    assert.equal(row.cents, 6000);
    assert.equal(row.detail, "Oldest is 10 days late");
  });

  it("counts finished jobs with no live invoice", () => {
    const jobs = [
      job({ id: "none", status: "done", priceCents: 5000 }),
      job({ id: "unpriced", status: "done" }),
      job({ id: "voided", status: "done", invoiceId: "void" }),
      job({ id: "billed", status: "done", invoiceId: "live" }),
      job({ id: "billed-by-job", status: "done" }),
      job({ id: "open" }),
      job({ id: "lunch", kind: "stop", status: "done" }),
    ];
    const invoices = [
      invoice({ id: "void", status: "void", jobId: "voided" }),
      invoice({ id: "live", status: "draft" }),
      invoice({ id: "by-job", status: "paid", jobId: "billed-by-job" }),
    ];
    assert.deepEqual(
      jobsNeedingInvoice(jobs, invoices).map((item) => item.id),
      ["none", "unpriced", "voided"],
    );
    const row = needs({ jobs, invoices }).find((item) => item.id === "uninvoiced-jobs");
    assert.equal(row?.count, 3);
    assert.equal(row?.cents, 5000);
    assert.match(row?.detail ?? "", /2 with no price set/);
  });

  it("leaves out visits an agreement covers, and keeps the extra ones", (t) => {
    const visits = ["2027-01-04", "2027-01-05", "2027-01-06"].map((date, index) =>
      job({ id: `v${index}`, seriesId: "series", date, status: "done" }),
    );
    const scope = globalThis as unknown as { window?: unknown };
    scope.window = new EventTarget();
    t.after(() => {
      delete scope.window;
    });
    setWorkspaceStateForTests({
      ready: true,
      jobs: visits,
      customers: [
        {
          id: "cus-1",
          sites: [],
          agreements: [
            {
              id: "agr",
              customerId: "cus-1",
              seriesId: "series",
              termStartDate: "2027-01-01",
              endDate: "2027-12-31",
              visitAllowance: 2,
              status: "active",
            },
          ],
        } as unknown as Customer,
      ],
    });
    assert.deepEqual(
      jobsNeedingInvoice(visits, []).map((item) => item.id),
      ["v2"],
    );
  });

  it("counts quotes with no reply after 7 days, not expired or answered ones", () => {
    assert.equal(quoteIsQuiet(quote({}), TODAY), true);
    assert.equal(quoteIsQuiet(quote({ sentAt: "2027-01-07T18:00:00Z" }), TODAY), false);
    assert.equal(quoteIsQuiet(quote({ validUntil: "2027-01-10" }), TODAY), false);
    assert.equal(quoteIsQuiet(quote({ status: "accepted" }), TODAY), false);
  });

  it("splits visits with no tech from past visits still open", () => {
    const rows = needs({
      jobs: [
        job({ id: "today", assigneeId: null }),
        job({ id: "later", assigneeId: null, date: "2027-01-20" }),
        job({ id: "crew", assigneeId: null, crewId: "crew-1" }),
        job({ id: "past", date: "2027-01-12" }),
        job({ id: "past-done", date: "2027-01-12", status: "cancelled" }),
      ],
    });
    assert.deepEqual(
      rows.map((row) => [row.id, row.count, row.detail]),
      [
        ["no-tech", 2, "1 today"],
        ["past-visits", 1, "Oldest was yesterday"],
      ],
    );
  });

  it("puts money rows first", () => {
    const rows = needs({
      jobs: [job({ id: "a", assigneeId: null })],
      invoices: [invoice({ id: "late", dueDate: "2027-01-03" })],
      newRequestDates: [TODAY],
      suggestionCount: 2,
    });
    assert.deepEqual(
      rows.map((row) => row.id),
      ["overdue-invoices", "new-requests", "no-tech", "suggestions"],
    );
  });
});

describe("Money", () => {
  it("adds up owed, overdue, and this week's payments", () => {
    const payments = [payment("2027-01-10", 1), payment("2027-01-11", 20), payment(TODAY, 30)];
    const money = moneyNow({
      invoices: [
        invoice({ id: "late", dueDate: "2027-01-03" }),
        invoice({ id: "due-later" }),
        invoice({ id: "draft", status: "draft" }),
      ],
      payments,
      jobs: [],
      today: TODAY,
    });
    assert.deepEqual([money.owedCount, money.owedCents], [2, 20000]);
    assert.deepEqual([money.overdueCount, money.overdueCents], [1, 10000]);
    assert.deepEqual([money.collectedCount, money.collectedCents], [2, 5000]);
    const week = { date: "this_week" as const, customStart: "", customEnd: "" };
    assert.equal(
      payments.filter((item) => paymentInDateRange(item.receivedOn, week, TODAY)).length,
      money.collectedCount,
    );
  });
});

describe("Today's stops", () => {
  const names = {
    members: new Map([["mem-a", "Ana"], ["mem-b", "Ben"], ["mem-c", "Cy"]]),
    crews: new Map([["crew-1", "Crew One"]]),
  };

  it("lists no tech first, then late techs, then the rest by name", () => {
    const groups = stopsByTech(
      [
        job({ id: "a", status: "done" }),
        job({ id: "a2", startTime: "15:00" }),
        job({ id: "c", assigneeId: "mem-c" }),
        job({ id: "crew", assigneeId: null, crewId: "crew-1", status: "in_progress" }),
        job({ id: "none", assigneeId: null, startTime: "14:00" }),
        job({ id: "cancelled", assigneeId: "mem-b", status: "cancelled" }),
        job({ id: "tomorrow", date: "2027-01-14" }),
      ],
      names,
      TODAY,
      10 * 60,
    );
    assert.deepEqual(
      groups.map((group) => [group.name, group.stops.length, group.doneCount]),
      [["No tech assigned", 1, 0], ["Cy", 1, 0], ["Ana", 2, 1], ["Crew One", 1, 0]],
    );
  });

  it("calls a stop late only when it hasn't started", () => {
    assert.equal(stopIsLate(job({ id: "a" }), TODAY, 541), true);
    assert.equal(stopIsLate(job({ id: "a" }), TODAY, 540), false);
    assert.equal(stopIsLate(job({ id: "a", status: "en_route" }), TODAY, 541), false);
    assert.equal(stopIsLate(job({ id: "a", onDemand: true }), TODAY, 541), false);
  });
});

describe("invoiced and collected by month", () => {
  it("covers the last 6 full months, with tax, and skips drafts, voids, and this month", () => {
    const months = invoicedAndCollectedByMonth(
      [
        invoice({ id: "dec", issueDate: "2026-12-31", taxRateBps: 1000 }),
        invoice({ id: "jul", issueDate: "2026-07-01", status: "paid" }),
        invoice({ id: "jun", issueDate: "2026-06-30" }),
        invoice({ id: "now", issueDate: "2027-01-01" }),
        invoice({ id: "draft", issueDate: "2026-12-05", status: "draft" }),
        invoice({ id: "void", issueDate: "2026-12-05", status: "void" }),
      ],
      [payment("2026-12-02", 50), payment("2027-01-02", 70)],
      TODAY,
    );
    assert.deepEqual(months.map((row) => row.month), [
      "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
    ]);
    assert.deepEqual(months[0], { month: "2026-07", invoicedCents: 10000, collectedCents: 0 });
    assert.deepEqual(months[5], { month: "2026-12", invoicedCents: 11000, collectedCents: 5000 });
  });
});
