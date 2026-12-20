import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  invoiceBalanceCents,
  invoiceRevenueCents,
  invoiceTaxCents,
  invoiceTotalCents,
  type Invoice,
} from "./invoices.ts";
import {
  invoiceAmountDueNowCents,
  invoiceHasRetentionLine,
  previewRetentionLines,
  invoiceRetentionHeldCents,
  invoiceRevenueCents as revenueFromRetention,
  invoiceSaveErrorMessage,
  jobHeldCents,
  retentionBaseCents,
  retentionHeldOnInvoiceCents,
  retentionLineDescription,
  RETENTION_QBO_BLOCK_MESSAGE,
  stillToBillCents,
  withPreservedRetentionLines,
} from "./retention.ts";

function work(unitCents: number, extra: Partial<Invoice["lineItems"][number]> = {}) {
  return {
    id: extra.id ?? "line-work",
    description: extra.description ?? "Work",
    quantity: extra.quantity ?? 1,
    unitCents,
    ...extra,
  };
}

function holdInvoice(overrides: Partial<Invoice> = {}): Invoice {
  const held = retentionHeldOnInvoiceCents(100000, 1000);
  return {
    id: "inv-ret-1",
    number: 1,
    customerId: "cus-1",
    siteId: null,
    jobId: "job-1",
    status: "sent",
    issueDate: "2026-12-01",
    dueDate: "2026-12-08",
    lineItems: [
      work(100000),
      {
        id: "line-ret",
        description: retentionLineDescription(1000),
        quantity: 1,
        unitCents: -held,
        isRetention: true,
      },
    ],
    taxRateBps: 875,
    notes: "",
    memo: "",
    sentVia: "email",
    sentAt: "2026-12-01T00:00:00.000Z",
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    activity: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    retentionBps: 1000,
    retentionSnapshotted: true,
    ...overrides,
  };
}

describe("retention hold math", () => {
  it("holds 10% of $1,000 and taxes the amount due now", () => {
    const invoice = holdInvoice();
    assert.equal(invoiceRetentionHeldCents(invoice), 10000);
    assert.equal(invoice.lineItems[1]?.unitCents, -10000);
    assert.equal(invoiceTaxCents(invoice), 7875);
    assert.equal(invoiceTotalCents(invoice), 97875);
    assert.equal(invoiceBalanceCents(invoice), 97875);
  });

  it("marks the invoice paid when the customer pays the amount due now", () => {
    const invoice = holdInvoice({
      status: "paid",
      amountPaidCents: 97875,
    });
    assert.equal(invoiceBalanceCents(invoice), 0);
    assert.equal(invoiceRetentionHeldCents(invoice), 10000);
  });

  it("takes the discount before the retention percent", () => {
    const lines = [work(100000), work(-10000, { id: "line-disc", description: "Discount" })];
    assert.equal(retentionBaseCents(lines), 90000);
    assert.equal(retentionHeldOnInvoiceCents(90000, 1000), 9000);
  });

  it("leaves deposit and credit lines out of the base", () => {
    const lines = [
      work(100000),
      work(5000, { id: "dep", isDeposit: true }),
      work(-2000, { id: "cred", isCredit: true }),
    ];
    assert.equal(retentionBaseCents(lines), 100000);
  });

  it("recalculates the hold from the snapshot rate after a line edit", () => {
    const editedBase = 80000;
    assert.equal(retentionHeldOnInvoiceCents(editedBase, 1000), 8000);
    // Job rate later moves to 5%. The invoice snapshot stays 10%.
    assert.equal(retentionHeldOnInvoiceCents(editedBase, 1000), 8000);
    assert.notEqual(retentionHeldOnInvoiceCents(editedBase, 500), 8000);
  });

  it("rounds half a cent up", () => {
    // $10.05 × 10% = $1.005 → $1.01
    assert.equal(retentionHeldOnInvoiceCents(1005, 1000), 101);
  });
});

describe("Held", () => {
  it("excludes drafts and voids, and includes part-paid sent and overdue invoices", () => {
    const draft = holdInvoice({ id: "d", status: "draft" });
    const sent = holdInvoice({ id: "s", status: "sent", amountPaidCents: 1000 });
    const overdue = holdInvoice({ id: "o", status: "overdue", amountPaidCents: 2000 });
    const paid = holdInvoice({ id: "p", status: "paid", amountPaidCents: 97875 });
    const voided = holdInvoice({ id: "v", status: "void" });
    assert.equal(jobHeldCents([draft], "job-1"), 0);
    assert.equal(jobHeldCents([sent, overdue, paid, voided, draft], "job-1"), 30000);
    assert.equal(stillToBillCents(jobHeldCents([sent], "job-1")), 10000);
  });

  it("does not count another job", () => {
    assert.equal(jobHeldCents([holdInvoice({ jobId: "job-2" })], "job-1"), 0);
  });
});

describe("revenue", () => {
  it("counts the $1,000 of work and excludes the retention line", () => {
    const invoice = holdInvoice();
    assert.equal(invoiceRevenueCents(invoice), 100000);
    assert.equal(revenueFromRetention(invoice), 100000);
  });

  it("does not treat a release line as revenue", () => {
    const invoice = holdInvoice({
      isRetentionRelease: true,
      lineItems: [
        {
          id: "rel",
          description: "Retention release",
          quantity: 1,
          unitCents: 10000,
          isRetentionRelease: true,
        },
      ],
    });
    assert.equal(invoiceRevenueCents(invoice), 0);
  });
});

describe("invoice form preview", () => {
  it("previews a new job invoice at the job rate, matching the saved total", () => {
    const draft = holdInvoice({
      status: "draft",
      retentionBps: 0,
      retentionSnapshotted: false,
      lineItems: [work(100000)],
      taxRateBps: 875,
    });
    const previewLines = previewRetentionLines(draft, 1000);
    const preview = { ...draft, lineItems: previewLines };
    const saved = holdInvoice({ status: "draft", taxRateBps: 875 });
    assert.equal(previewLines.at(-1)?.unitCents, -10000);
    assert.equal(previewLines.at(-1)?.description, "Retention held (10%)");
    assert.equal(invoiceTotalCents(preview), 97875);
    assert.equal(invoiceTotalCents(preview), invoiceTotalCents(saved));
  });

  it("keeps a snapshotted invoice on its own rate after the job rate changes", () => {
    const invoice = holdInvoice({ retentionBps: 1000, retentionSnapshotted: true });
    const previewLines = previewRetentionLines(invoice, 500);
    assert.equal(previewLines.at(-1)?.unitCents, -10000);
  });
});

describe("Ask unpaid balance", () => {
  it("counts amount due now on a retained invoice, and less after a partial payment", () => {
    const invoice = holdInvoice();
    assert.equal(invoiceRevenueCents(invoice), 100000);
    assert.equal(invoiceAmountDueNowCents(invoice), 97875);
    assert.equal(
      invoiceAmountDueNowCents({ ...invoice, amountPaidCents: 20000 }),
      77875,
    );
    assert.equal(
      invoiceAmountDueNowCents({ ...invoice, amountPaidCents: 20000, creditAppliedCents: 1000 }),
      76875,
    );
    const ask = readFileSync(new URL("./ai/ask-jobsflow/read-tools.ts", import.meta.url), "utf8");
    assert.match(ask, /invoiceBalanceFromRow/);
    assert.match(ask, /creditAppliedCents/);
    assert.doesNotMatch(ask, /invoiceRevenueCents/);
  });
});

describe("tax paths for the hold example", () => {
  it("invoice totals tax the subtotal after retention", () => {
    const invoice = holdInvoice();
    assert.equal(invoiceTaxCents(invoice), 7875);
    assert.equal(invoiceTotalCents(invoice), 97875);
  });

  it("QuickBooks push taxes JobsFlow's invoice tax, which is already after retention", () => {
    const invoice = holdInvoice();
    assert.equal(invoiceTaxCents(invoice), 7875);
    const push = readFileSync(new URL("./quickbooks/push.ts", import.meta.url), "utf8");
    assert.match(push, /TotalTax: money\(invoiceTaxCents\(invoice\)\)/);
    assert.match(push, /ApplyTaxAfterDiscount: true/);
  });
});

describe("edit guard helpers", () => {
  it("keeps the loaded retention line when office edits work lines", () => {
    const loaded = holdInvoice().lineItems;
    const edited = [work(80000), { ...loaded[1]!, unitCents: -1 }];
    const saved = withPreservedRetentionLines(edited, loaded);
    assert.equal(saved.at(-1)?.unitCents, -10000);
    assert.equal(saved.at(-1)?.isRetention, true);
  });

  it("maps a payment lock to the credit memo message", () => {
    assert.equal(
      invoiceSaveErrorMessage("This invoice has payments recorded — delete them before changing its lines or tax"),
      "This invoice has payments. Issue a credit memo instead.",
    );
  });
});

describe("QuickBooks block", () => {
  it("detects a retention line and uses the slice 3a message", () => {
    assert.equal(invoiceHasRetentionLine(holdInvoice()), true);
    assert.equal(RETENTION_QBO_BLOCK_MESSAGE, "Retention isn't sent to QuickBooks yet.");
    const push = readFileSync(new URL("./quickbooks/push.ts", import.meta.url), "utf8");
    assert.match(push, /RETENTION_QBO_BLOCK_MESSAGE/);
    assert.match(push, /invoiceHasRetentionLine/);
  });
});

describe("migration", () => {
  const sql = readFileSync(
    new URL("../../supabase/migrations/20270111010000_job_retention.sql", import.meta.url),
    "utf8",
  );

  it("refuses retention basis points above 10000", () => {
    assert.match(sql, /retention_bps >= 0 and retention_bps <= 10000/);
    assert.match(sql, /jobs_retention_bps_range/);
  });

  it("checks office role and org inside the retention writers", () => {
    assert.match(sql, /current_user_is_office_or_above/);
    assert.match(sql, /current_user_org_ids/);
    assert.match(sql, /recalc_invoice_retention/);
    assert.match(sql, /security definer/);
  });

  it("refuses client writes to retention lines", () => {
    assert.match(sql, /current_user in \('authenticated', 'anon'\)/);
    assert.match(sql, /Retention lines are set by the server/);
  });

  it("requires the invoice save before an authenticated line edit", () => {
    assert.match(sql, /app\.invoice_retention_save/);
    assert.match(sql, /Save invoice lines through the invoice save/);
    assert.match(sql, /set_config\('app\.invoice_retention_save', 'on', true\)/);
  });

  it("sums still to bill for one organization the caller belongs to", () => {
    assert.match(sql, /org_retention_still_to_bill\(p_org uuid\)/);
    assert.match(sql, /i\.organization_id = p_org/);
    assert.doesNotMatch(sql, /create or replace function public\.org_retention_still_to_bill\(\)/);
    const summary = readFileSync(
      new URL("../app/api/retention/summary/route.ts", import.meta.url),
      "utf8",
    );
    const ask = readFileSync(new URL("./ai/ask-jobsflow/read-tools.ts", import.meta.url), "utf8");
    assert.match(summary, /p_org: orgId/);
    assert.match(ask, /org_retention_still_to_bill/);
    assert.match(ask, /p_org: orgId/);
  });

  it("counts Held only when status is not draft or void", () => {
    assert.match(sql, /status not in \('draft', 'void'\)/);
  });

  it("never puts a retention line on a release invoice or a QuickBooks import", () => {
    assert.match(sql, /qb-inv-%/);
    assert.match(sql, /is_retention_release/);
  });

  it("saves work lines and recalculates retention in one function", () => {
    assert.match(sql, /save_invoice_with_retention/);
    assert.match(sql, /perform public\.recalc_invoice_retention\(p_id\)/);
    assert.match(sql, /This invoice has payments\. Issue a credit memo instead\./);
    const store = readFileSync(new URL("./workspace/store.ts", import.meta.url), "utf8");
    const changeOrder = readFileSync(new URL("./change-order-apply.ts", import.meta.url), "utf8");
    assert.match(store, /save_invoice_with_retention/);
    assert.doesNotMatch(store, /\/api\/invoices\/\$\{encodeURIComponent\(invoiceId\)\}\/retention/);
    assert.match(changeOrder, /save_invoice_with_retention/);
    assert.doesNotMatch(changeOrder, /recalc_invoice_retention/);
  });

  it("leaves invoice_total_cents summing every line, so tax follows retention", () => {
    const totals = readFileSync(
      new URL("../../supabase/migrations/20261214010000_invoice_payments.sql", import.meta.url),
      "utf8",
    );
    assert.match(totals, /create or replace function public.invoice_total_cents/);
    assert.doesNotMatch(sql, /create or replace function public.invoice_total_cents/);
  });
});
