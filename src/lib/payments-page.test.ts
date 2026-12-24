import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Customer } from "./customers.ts";
import type { Invoice } from "./invoices.ts";
import type { InvoicePayment } from "./payments.ts";
import {
  can,
  capabilityForPath,
} from "./permissions.ts";
import {
  defaultPaymentListFilters,
  filterPaymentRows,
  paymentListMetrics,
  paymentListRows,
  paymentPaidThrough,
  shopCollectedPayments,
} from "./payments-page.ts";
import { screenLoadPlan } from "./workspace/screen-plan.ts";

function customer(partial: Partial<Customer> & Pick<Customer, "id">): Customer {
  return {
    companyName: "",
    customerType: "commercial",
    firstName: "Diego",
    lastName: "Ortiz",
    phone: "",
    email: "",
    contactPreference: null,
    deliveryPreference: "email",
    tags: [],
    archived: false,
    fromImport: false,
    hasJob: true,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    authUserId: null,
    sites: [],
    agreements: [],
    notes: [],
    createdAt: "2026-11-05T16:00:00.000Z",
    updatedAt: "2026-11-05T16:00:00.000Z",
    ...partial,
  };
}

function invoice(partial: Partial<Invoice> & Pick<Invoice, "id">): Invoice {
  return {
    number: 317,
    customerId: "cus-ortiz",
    siteId: null,
    jobId: null,
    status: "paid",
    issueDate: "2026-11-05",
    dueDate: "2026-11-12",
    lineItems: [],
    taxRateBps: 0,
    notes: "",
    memo: "",
    sentVia: "email",
    sentAt: "2026-11-05T17:30:00.000Z",
    paidAt: "2026-11-10T16:05:00.000Z",
    paymentMethod: null,
    paymentIntentId: null,
    activity: [],
    createdAt: "2026-11-05T16:00:00.000Z",
    updatedAt: "2026-11-05T16:00:00.000Z",
    ...partial,
  };
}

function payment(
  partial: Partial<InvoicePayment> & Pick<InvoicePayment, "id" | "invoiceId">,
): InvoicePayment {
  return {
    method: "check",
    amountCents: 100000,
    receivedOn: "2026-11-07",
    reference: "Check 1842",
    source: "jobsflow",
    qboPushState: null,
    qboPushError: null,
    createdAt: "2026-11-07T17:40:00.000Z",
    updatedAt: "2026-11-07T17:40:00.000Z",
    ...partial,
  };
}

const ortiz = customer({
  id: "cus-ortiz",
  companyName: "Ortiz Facilities Group",
});
const shopInvoice = invoice({ id: "inv-ortiz-317" });
const shopPayment = payment({ id: "pay-317-check", invoiceId: "inv-ortiz-317" });

describe("payments list", () => {
  it("builds collected rows from this shop's payment records in integer cents", () => {
    const rows = paymentListRows([shopPayment], [shopInvoice], [ortiz]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.customerLabel, "Ortiz Facilities Group · Diego Ortiz");
    assert.equal(rows[0]?.receivedOn, "2026-11-07");
    assert.equal(rows[0]?.status, "Succeeded");
    assert.equal(rows[0]?.methodLabel, "Check");
    assert.equal(rows[0]?.amountCents, 100000);
    assert.equal(Number.isInteger(rows[0]?.amountCents), true);
    assert.equal(rows[0]?.invoiceLabel, "#00317");
  });

  it("filters by status, method, date, and search", () => {
    const card = payment({
      id: "pay-317-card",
      invoiceId: "inv-ortiz-317",
      method: "card",
      amountCents: 100268,
      receivedOn: "2026-11-10",
      reference: "stripe:cs_test_ortiz",
    });
    const rows = paymentListRows(
      [shopPayment, card],
      [shopInvoice],
      [ortiz],
    );
    const byCustomer = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      customerId: "cus-ortiz",
    });
    assert.equal(byCustomer.length, 2);
    const byOtherCustomer = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      customerId: "cus-chen",
    });
    assert.equal(byOtherCustomer.length, 0);
    const byMethod = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      method: "card",
    });
    assert.deepEqual(
      byMethod.map((row) => row.id),
      ["pay-317-card"],
    );
    const byDate = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      date: "custom",
      customStart: "2026-11-08",
      customEnd: "2026-11-30",
    });
    assert.deepEqual(
      byDate.map((row) => row.id),
      ["pay-317-card"],
    );
    const bySearch = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      query: "check 1842",
    });
    assert.deepEqual(
      bySearch.map((row) => row.id),
      ["pay-317-check"],
    );
    const byDateSearch = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      query: "Nov 10",
    });
    assert.deepEqual(
      byDateSearch.map((row) => row.id),
      ["pay-317-card"],
    );
    const byPlainAmount = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      query: "1002.68",
    });
    const byGroupedAmount = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      query: "1,002.68",
    });
    assert.deepEqual(
      byPlainAmount.map((row) => row.id),
      ["pay-317-card"],
    );
    assert.deepEqual(
      byGroupedAmount.map((row) => row.id),
      ["pay-317-card"],
    );
    const byStatus = filterPaymentRows(rows, {
      ...defaultPaymentListFilters("2026-12-23"),
      status: "Succeeded",
    });
    assert.equal(byStatus.length, 2);
  });

  it("sorts amount by integer cents", () => {
    const smaller = payment({
      id: "pay-small",
      invoiceId: "inv-ortiz-317",
      amountCents: 50000,
      receivedOn: "2026-11-08",
    });
    const rows = filterPaymentRows(
      paymentListRows([shopPayment, smaller], [shopInvoice], [ortiz]),
      {
        ...defaultPaymentListFilters("2026-12-23"),
        sortKey: "amount",
        sortDir: "desc",
      },
    );
    assert.deepEqual(
      rows.map((row) => row.amountCents),
      [100000, 50000],
    );
  });

  it("reads paid-through from the stored source, not a new rail", () => {
    assert.equal(paymentPaidThrough(shopPayment), "Recorded in Jobsflow");
    assert.equal(
      paymentPaidThrough(
        payment({
          id: "pay-qb",
          invoiceId: "inv-ortiz-317",
          source: "quickbooks",
        }),
      ),
      "QuickBooks",
    );
    assert.equal(
      paymentPaidThrough(
        payment({
          id: "pay-card",
          invoiceId: "inv-ortiz-317",
          method: "card",
          reference: "stripe:cs_live_1",
        }),
      ),
      "Customer portal",
    );
  });

  it("computes invoice payment time from paid invoices", () => {
    const metrics = paymentListMetrics([shopInvoice], [shopPayment], "2026-12-23");
    assert.equal(metrics.paidCount, 1);
    assert.equal(metrics.paymentTimeDays, 2);
  });

  it("counts a QuickBooks invoice on time from its payment date, not paidAt", () => {
    const qbInvoice = invoice({
      id: "qb-inv-317",
      sentAt: null,
      paidAt: "2026-11-20T18:00:00.000Z",
      dueDate: "2026-11-12",
      issueDate: "2026-11-05",
    });
    const qbPayment = payment({
      id: "pay-qb-317",
      invoiceId: "qb-inv-317",
      receivedOn: "2026-11-10",
      source: "quickbooks",
    });
    const metrics = paymentListMetrics(
      [qbInvoice],
      [qbPayment],
      "2026-12-23",
    );
    assert.equal(metrics.paidCount, 1);
    assert.equal(metrics.recentPaidCount, 1);
    assert.equal(metrics.onTimePct, 100);
    assert.equal(metrics.paymentTimeDays, 5);
  });
});

describe("payments org isolation", () => {
  it("drops a payment whose invoice is not in this shop's book", () => {
    const otherOrgPayment = payment({
      id: "pay-other-org",
      invoiceId: "inv-other-org",
      amountCents: 2500,
    });
    const kept = shopCollectedPayments(
      [shopPayment, otherOrgPayment],
      [shopInvoice],
    );
    assert.deepEqual(
      kept.map((row) => row.id),
      ["pay-317-check"],
    );
    const rows = paymentListRows(
      [shopPayment, otherOrgPayment],
      [shopInvoice],
      [ortiz],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.id, "pay-317-check");
  });

  it("loads payments for /payments with the signed-in organization filter", () => {
    const store = readFileSync(
      new URL("./workspace/store.ts", import.meta.url),
      "utf8",
    );
    assert.match(
      store,
      /runScopedSelect\(sb, "payments", orgId/,
    );
    assert.match(
      store,
      /\.from\(readTable\(table, state\.membershipRole\)\)\s*\.select\("\*"\)\s*\.eq\("organization_id", orgId\)/,
    );
    const migration = readFileSync(
      new URL(
        "../../supabase/migrations/20261214010000_invoice_payments.sql",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(
      migration,
      /organization_id in \(select public\.current_user_org_ids\(\)\)/,
    );
  });

  it("loads customers, invoices, and payments for the list and a detail route", () => {
    for (const path of ["/payments", "/payments/pay-317-check"]) {
      const plan = screenLoadPlan(path, "");
      assert.ok(plan, path);
      assert.equal(plan.scope.payments, true, path);
      assert.equal(plan.scope.invoices.kind, "all", path);
      assert.equal(plan.scope.customers.kind, "all", path);
    }
  });
});

describe("payments permissions", () => {
  it("opens Payments for the same roles that can see Invoices", () => {
    assert.equal(capabilityForPath("/payments"), "nav.invoices");
    assert.equal(capabilityForPath("/payments/pay-317-check"), "nav.invoices");
    for (const role of ["owner", "admin", "office"] as const) {
      assert.equal(can(role, "nav.invoices"), true, role);
    }
    assert.equal(can("tech", "nav.invoices"), false);
  });

  it("keeps Payments in the left nav on the invoices capability and leaves Ask hidden", () => {
    const shell = readFileSync(
      new URL("../components/AppShell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(shell, /href: "\/payments"/);
    assert.match(shell, /label: "Payments"/);
    assert.match(shell, /capability: "nav.invoices"/);
    const page = readFileSync(
      new URL("../components/payments/PaymentsPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(page, /ClickableRow/);
    assert.match(page, /href=\{`\/payments\/\$\{row\.id\}`\}/);
    assert.match(page, /\/invoices\/\$\{row\.invoiceId\}/);
    assert.doesNotMatch(shell, /AskJobsFlow/);
    assert.doesNotMatch(shell, /Search or jump to/);
  });
});
