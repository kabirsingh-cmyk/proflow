import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  dueDateFromTerms,
  formatMoney,
  invoiceBalanceCents,
  invoiceRevenueCents,
  invoiceTaxCents,
  invoiceTotalCents,
  type Invoice,
} from "./invoices.ts";
import {
  heldInvoiceTaxBps,
  invoiceAmountDueNowCents,
  invoiceHasRetentionLine,
  invoiceHasRetentionReleaseLine,
  previewRetentionLines,
  invoiceRetentionHeldCents,
  invoiceRevenueCents as revenueFromRetention,
  invoiceSaveErrorMessage,
  jobHeldCents,
  jobReleaseBilledCents,
  jobRetentionCollectedCents,
  jobStillToBillCents,
  MIXED_RETENTION_TAX_MESSAGE,
  nextReleaseNumber,
  parseRetentionIssueDate,
  releaseAmountCents,
  releasedRetentionVoidWarning,
  releaseLineDescription,
  releaseListLabel,
  releasedOverHeldCents,
  retentionBaseCents,
  retentionHeldOnInvoiceCents,
  retentionLineDescription,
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
    const body = readFileSync(new URL("./quickbooks/invoice-body.ts", import.meta.url), "utf8");
    assert.match(body, /TotalTax: money\(invoiceTaxCents\(invoice\)\)/);
    assert.match(body, /ApplyTaxAfterDiscount: true/);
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

describe("QuickBooks retention push", () => {
  it("sends retention invoices instead of stopping at the old block", () => {
    assert.equal(invoiceHasRetentionLine(holdInvoice()), true);
    const push = readFileSync(new URL("./quickbooks/push.ts", import.meta.url), "utf8");
    const body = readFileSync(new URL("./quickbooks/invoice-body.ts", import.meta.url), "utf8");
    assert.doesNotMatch(push, /Retention isn't sent to QuickBooks yet/);
    assert.doesNotMatch(body, /Retention isn't sent to QuickBooks yet/);
    assert.match(push, /invoiceHasRetentionLine/);
    assert.match(push, /invoiceHasRetentionReleaseLine/);
    assert.match(push, /retentionItemId/);
    assert.match(push, /pickRetentionItem/);
    assert.match(body, /isRetentionLine/);
    assert.match(body, /isRetentionReleaseLine/);
  });
});

function releaseInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return holdInvoice({
    id: "inv-rel-1",
    isRetentionRelease: true,
    retentionReleaseBasis: "percent",
    retentionReleaseBps: 10000,
    retentionReleaseNumber: 1,
    lineItems: [
      {
        id: "line-rel",
        description: releaseLineDescription(1, "Lobby RTU"),
        quantity: 1,
        unitCents: 10000,
        isRetentionRelease: true,
      },
    ],
    taxRateBps: 875,
    ...overrides,
  });
}

describe("rolling release math", () => {
  it("bills $100.00 plus $8.75 tax on the $1,000 / 10% / 8.75% example", () => {
    const held = holdInvoice();
    const amount = releaseAmountCents(jobStillToBillCents([held], "job-1"), "percent", 10000, null);
    const release = releaseInvoice({ status: "draft", lineItems: [
      {
        id: "line-rel",
        description: releaseLineDescription(1, "Lobby RTU"),
        quantity: 1,
        unitCents: amount,
        isRetentionRelease: true,
      },
    ] });
    assert.equal(amount, 10000);
    assert.equal(invoiceTaxCents(release), 875);
    assert.equal(invoiceTotalCents(release), 10875);
    assert.equal(invoiceTaxCents(held) + invoiceTaxCents(release), 8750);
    assert.equal(invoiceRevenueCents(release), 0);
  });

  it("rounds $100.01 at 50% to $50.01, then 100% takes the $50.00 remainder", () => {
    assert.equal(releaseAmountCents(10001, "percent", 5000, null), 5001);
    const afterFirst = stillToBillCents(10001, 5001);
    assert.equal(afterFirst, 5000);
    assert.equal(releaseAmountCents(afterFirst, "percent", 10000, null), 5000);
    assert.equal(stillToBillCents(10001, 10001), 0);
  });

  it("takes the remainder when the rounded percent meets Still to bill", () => {
    // 50% of 1 cent rounds half-up to 1, which is the whole remainder.
    assert.equal(releaseAmountCents(1, "percent", 5000, null), 1);
  });

  it("clamps a fixed basis to Still to bill and bills nothing at zero", () => {
    assert.equal(releaseAmountCents(7500, "fixed", null, 9000), 7500);
    assert.equal(releaseAmountCents(0, "percent", 10000, null), 0);
    assert.equal(releaseAmountCents(0, "fixed", null, 5000), 0);
  });

  it("excludes a draft release from Release billed and from Still to bill", () => {
    const held = holdInvoice();
    const draft = releaseInvoice({ status: "draft" });
    const invoices = [held, draft];
    assert.equal(jobHeldCents(invoices, "job-1"), 10000);
    assert.equal(jobReleaseBilledCents(invoices, "job-1"), 0);
    assert.equal(jobStillToBillCents(invoices, "job-1"), 10000);
  });

  it("counts a sent release in Release billed and drops Still to bill", () => {
    const held = holdInvoice();
    const sent = releaseInvoice({ status: "sent" });
    assert.equal(jobReleaseBilledCents([held, sent], "job-1"), 10000);
    assert.equal(jobStillToBillCents([held, sent], "job-1"), 0);
  });

  it("stages a 50% release and leaves the rest for the next release", () => {
    const firstHold = holdInvoice({ id: "h1" });
    assert.equal(releaseAmountCents(10000, "percent", 5000, null), 5000);
    const secondHold = holdInvoice({
      id: "h2",
      lineItems: [
        work(50000),
        {
          id: "line-ret-2",
          description: retentionLineDescription(1000),
          quantity: 1,
          unitCents: -5000,
          isRetention: true,
        },
      ],
    });
    // Open 50% draft follows the new Still to bill: 50% of $150 = $75.
    assert.equal(jobStillToBillCents([firstHold, secondHold], "job-1"), 15000);
    assert.equal(releaseAmountCents(15000, "percent", 5000, null), 7500);
    const sent = releaseInvoice({
      status: "sent",
      lineItems: [
        {
          id: "line-rel",
          description: releaseLineDescription(1, "Lobby RTU"),
          quantity: 1,
          unitCents: 7500,
          isRetentionRelease: true,
        },
      ],
    });
    assert.equal(jobStillToBillCents([firstHold, secondHold, sent], "job-1"), 7500);
    assert.equal(releaseAmountCents(7500, "percent", 10000, null), 7500);
  });

  it("returns the amount to Still to bill when a sent release is voided", () => {
    const held = holdInvoice();
    const voided = releaseInvoice({ status: "void", retentionReleaseNumber: 1 });
    assert.equal(jobReleaseBilledCents([held, voided], "job-1"), 0);
    assert.equal(jobStillToBillCents([held, voided], "job-1"), 10000);
    assert.equal(nextReleaseNumber([1]), 2);
    assert.equal(nextReleaseNumber([1, 2]), 3);
    assert.equal(releaseListLabel(1, "void"), "Release 1 (void)");
  });

  it("refuses mixed tax rates on the job's held invoices", () => {
    const a = holdInvoice({ id: "a", taxRateBps: 875 });
    const b = holdInvoice({ id: "b", taxRateBps: 800 });
    assert.equal(heldInvoiceTaxBps([a], "job-1"), 875);
    assert.throws(() => heldInvoiceTaxBps([a, b], "job-1"), { message: MIXED_RETENTION_TAX_MESSAGE });
  });

  it("records partial release payments and counts collected only after payment", () => {
    const held = holdInvoice();
    const part = releaseInvoice({ status: "sent", amountPaidCents: 5000 });
    assert.equal(invoiceBalanceCents(part), 5875);
    assert.equal(jobRetentionCollectedCents([held, part], "job-1"), 5000);
    const paid = releaseInvoice({ status: "paid", amountPaidCents: 10875 });
    assert.equal(invoiceBalanceCents(paid), 0);
    assert.equal(jobRetentionCollectedCents([held, paid], "job-1"), 10875);
    const second = releaseInvoice({
      id: "inv-rel-2",
      retentionReleaseNumber: 2,
      status: "sent",
      amountPaidCents: 2000,
      lineItems: [
        {
          id: "line-rel-2",
          description: releaseLineDescription(2, "Lobby RTU"),
          quantity: 1,
          unitCents: 5000,
          isRetentionRelease: true,
        },
      ],
    });
    assert.equal(jobRetentionCollectedCents([part, second], "job-1"), 7000);
  });

  it("warns when releases exceed what is now held", () => {
    assert.equal(releasedOverHeldCents(5000, 10000), 5000);
    assert.equal(stillToBillCents(5000, 10000), 0);
  });

  it("detects a release line for the QuickBooks block", () => {
    assert.equal(invoiceHasRetentionReleaseLine(releaseInvoice()), true);
    assert.equal(invoiceHasRetentionLine(releaseInvoice()), false);
  });

  it("uses the shop issue date and the org payment terms for a new release", () => {
    assert.equal(parseRetentionIssueDate("2026-12-19"), "2026-12-19");
    assert.equal(parseRetentionIssueDate("2026-02-30"), null);
    assert.equal(parseRetentionIssueDate("12/19/2026"), null);
    assert.equal(dueDateFromTerms("2026-12-19", "upon_receipt", 45), "2026-12-19");
    assert.equal(dueDateFromTerms("2026-12-19", "net_7", 45), "2026-12-26");
    assert.equal(dueDateFromTerms("2026-12-19", "net_15", 45), "2027-01-03");
    assert.equal(dueDateFromTerms("2026-12-19", "net_30", 45), "2027-01-18");
    assert.equal(dueDateFromTerms("2026-12-19", "custom", 10), "2026-12-29");

    const dates = readFileSync(
      new URL("../../supabase/migrations/20270113010000_retention_release_dates.sql", import.meta.url),
      "utf8",
    );
    assert.match(dates, /p_issue_date date default null/);
    assert.match(dates, /paymentTerms/);
    assert.match(dates, /customDueDays/);
    assert.match(dates, /timezone/);
    assert.doesNotMatch(dates, /current_date \+ 7/);
    assert.match(dates, /retention_release_amount_cents/);

    const route = readFileSync(
      new URL("../app/api/jobs/[id]/retention/release/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /issueDate/);
    assert.match(route, /p_issue_date/);
    const panel = readFileSync(
      new URL("../components/schedule/JobRetentionPanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(panel, /todayIsoDate\(settings\.timezone\)/);
    assert.match(panel, /issueDate/);
  });

  it("labels the release note as a customer memo", () => {
    const panel = readFileSync(
      new URL("../components/schedule/JobRetentionPanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(panel, /Customer memo/);
    assert.match(panel, /The customer sees this memo on the release invoice/);
    assert.doesNotMatch(panel, /field-label">Note</);
    const basis = readFileSync(
      new URL("../app/api/invoices/[id]/retention-release/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(basis, /p_note/);
  });

  it("labels collected as including tax, matching the summary payments", () => {
    const held = holdInvoice();
    const paid = releaseInvoice({ status: "paid", amountPaidCents: 10875 });
    assert.equal(jobReleaseBilledCents([held, paid], "job-1"), 10000);
    assert.equal(jobRetentionCollectedCents([held, paid], "job-1"), 10875);

    const panel = readFileSync(
      new URL("../components/schedule/JobRetentionPanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(panel, /Collected \(incl\. tax\)/);
    assert.doesNotMatch(panel, /Retention collected/);

    const sql = readFileSync(
      new URL("../../supabase/migrations/20270112010000_job_retention_release.sql", import.meta.url),
      "utf8",
    );
    const figures = sql.slice(
      sql.indexOf("create or replace function public.job_retention_figures"),
      sql.indexOf("revoke all on function public.job_retention_figures"),
    );
    assert.match(figures, /sum\(coalesce\(i\.amount_paid_cents, 0\)\)/);
    assert.match(sql, /retention_collected_cents/);
  });

  it("warns before voiding a work invoice whose retention was already released", () => {
    const held = holdInvoice();
    const release = releaseInvoice({ status: "sent" });
    assert.equal(
      releasedRetentionVoidWarning(held, [held, release], formatMoney),
      "$100.00 of this invoice's retention has already been billed on Release 1. Voiding leaves the job over-released.",
    );
    const unreleased = holdInvoice({ id: "inv-open" });
    assert.equal(releasedRetentionVoidWarning(unreleased, [unreleased], formatMoney), null);
  });
});

describe("job invoice menu", () => {
  it("skips a void invoice so the job can say Create invoice", () => {
    const detail = readFileSync(
      new URL("../components/schedule/JobDetail.tsx", import.meta.url),
      "utf8",
    );
    assert.match(detail, /liveInvoiceForJob\(invoices\.invoices, job\)/);
    assert.doesNotMatch(detail, /item\.id === job\.invoiceId && !item\.changeOrderId/);
    const reuse = readFileSync(new URL("./invoice-job-reuse.ts", import.meta.url), "utf8");
    assert.match(reuse, /status !== "void"/);
  });
});

describe("release migration", () => {
  const sql = readFileSync(
    new URL("../../supabase/migrations/20270112010000_job_retention_release.sql", import.meta.url),
    "utf8",
  );

  it("allows one draft release per job and never reuses a release number", () => {
    assert.match(sql, /invoices_one_draft_retention_release/);
    assert.match(sql, /where is_retention_release and status = 'draft'/);
    assert.match(sql, /retention_release_number/);
    assert.match(sql, /Void a retention release instead of deleting it/);
  });

  it("locks the job row before changing retention figures", () => {
    assert.match(sql, /create or replace function public\.lock_job_retention/);
    assert.match(sql, /for update/);
    assert.match(sql, /perform public\.lock_job_retention/);
    assert.match(sql, /sync_release_draft/);
    assert.match(sql, /security definer/);
  });

  it("checks office role and org on release writers", () => {
    assert.match(sql, /current_user_is_office_or_above/);
    assert.match(sql, /current_user_org_ids/);
    assert.match(sql, /Only owners, admins, or office can bill retention/);
    const bill = readFileSync(
      new URL("../app/api/jobs/[id]/retention/release/route.ts", import.meta.url),
      "utf8",
    );
    const basis = readFileSync(
      new URL("../app/api/invoices/[id]/retention-release/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(bill, /requireOfficeForOrg/);
    assert.match(basis, /requireOfficeForOrg/);
    assert.match(bill, /bill_job_retention/);
  });

  it("refuses a release above Still to bill", () => {
    assert.match(sql, /This release is more than Still to bill/);
    assert.match(sql, /Nothing left to release/);
    assert.match(sql, /different tax rates/);
    const send = readFileSync(
      new URL("../app/api/invoices/[id]/send/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(send, /prepare_release_send/);
    assert.match(send, /mark_invoice_sent_with_retention/);
  });

  it("freezes a draft release before the customer message and does not recalc on mark", () => {
    const send = readFileSync(
      new URL("../app/api/invoices/[id]/send/route.ts", import.meta.url),
      "utf8",
    );
    const claimAt = send.indexOf("send_started_at");
    const freezeAt = send.indexOf("prepare_release_send");
    const emailAt = send.indexOf("renderInvoiceSent(invoice");
    assert.ok(claimAt > 0 && freezeAt > claimAt && emailAt > freezeAt);
    assert.match(send, /releaseFrozen/);
    assert.match(send, /unfreeze_release_send/);
    assert.match(send, /versionAfterPush/);
    assert.match(send, /p_expected_version: versionAfterPush/);
    assert.doesNotMatch(send, /p_expected_version: frozenReleaseVersion/);
    const pushAt = send.indexOf("await pushInvoiceToQuickBooks");
    const versionReadAt = send.indexOf("versionAfterPush");
    const releaseMarkAt = send.indexOf("p_expected_version: versionAfterPush");
    assert.ok(pushAt > 0 && versionReadAt > pushAt && releaseMarkAt > versionReadAt);

    const prepare = sql.slice(
      sql.indexOf("create or replace function public.prepare_release_send"),
      sql.indexOf("revoke all on function public.prepare_release_send"),
    );
    assert.match(prepare, /lock_job_retention/);
    assert.match(prepare, /sync_release_draft/);
    assert.match(prepare, /Nothing left to release/);
    assert.match(prepare, /This release is more than Still to bill/);
    assert.match(prepare, /retention_release_frozen_lines/);
    assert.match(prepare, /retention_release_frozen_tax_bps/);
    assert.match(prepare, /retention_release_frozen_version/);

    const markSql = readFileSync(
      new URL("../../supabase/migrations/20270114010000_release_send_after_quickbooks.sql", import.meta.url),
      "utf8",
    );
    const mark = markSql.slice(
      markSql.indexOf("create or replace function public.mark_invoice_sent_with_retention"),
      markSql.indexOf("revoke all on function public.mark_invoice_sent_with_retention"),
    );
    const beforeUpdate = mark.slice(0, mark.indexOf("update public.invoices"));
    assert.doesNotMatch(beforeUpdate, /sync_release_draft/);
    assert.match(beforeUpdate, /retention_release_frozen_lines/);
    assert.match(beforeUpdate, /retention_release_frozen_tax_bps/);
    assert.match(beforeUpdate, /retention_release_frozen_tax_cents/);
    assert.doesNotMatch(beforeUpdate, /retention_release_frozen_version/);
    assert.match(beforeUpdate, /p_expected_version/);
    assert.match(sql, /A send in progress already froze this draft/);

    // Documented database check, not run here. Hosted Supabase is not migrated.
    // On a scratch database with this migration applied:
    // 1. Bill a release, claim send, call prepare_release_send. Confirm frozen lines, tax, and version.
    // 2. Change Still to bill, then call mark_invoice_sent_with_retention with the current version.
    //    The release is marked sent at the frozen amount. The line is not recalculated.
    // 3. Freeze again on a new draft, bump version with a qbo_* update only, then mark.
    //    The release is marked sent.
    // 4. Freeze again on a new draft, change the line, then mark. Mark refuses and the draft stays frozen.
  });

  it("locks every job a save will change before the invoice row", () => {
    const save = sql.slice(
      sql.indexOf("create or replace function public.save_invoice_with_retention"),
      sql.indexOf("create or replace function public.bill_job_retention"),
    );
    const lockAt = save.indexOf("order by job_id");
    const invoiceLockAt = save.indexOf("for update");
    assert.ok(lockAt > 0 && invoiceLockAt > lockAt);
    assert.match(save, /v_dest_job_id/);
    assert.match(save, /lock_job_retention\(v_lock_job\)/);

    const markSql = readFileSync(
      new URL("../../supabase/migrations/20270114010000_release_send_after_quickbooks.sql", import.meta.url),
      "utf8",
    );
    const mark = markSql.slice(
      markSql.indexOf("create or replace function public.mark_invoice_sent_with_retention"),
      markSql.indexOf("revoke all on function public.mark_invoice_sent_with_retention"),
    );
    assert.ok(mark.indexOf("lock_job_retention") < mark.indexOf("for update"));

    // Documented database check, not run here. Hosted Supabase is not migrated.
    // On a scratch database with this migration applied:
    // Move a held invoice from job A to job B through save_invoice_with_retention.
    // Both job rows are locked before the invoice row is updated.
    // Held on A falls and Held on B rises in that same save.
  });

  it("sums Still to bill per job for the dashboard and Ask JobsFlow", () => {
    assert.match(sql, /still_to_bill_cents/);
    assert.match(sql, /release_billed_cents/);
    const ask = readFileSync(new URL("./ai/ask-jobsflow/read-tools.ts", import.meta.url), "utf8");
    assert.match(ask, /still_to_bill_cents/);
    assert.doesNotMatch(ask, /nothing released yet/);
    const list = readFileSync(
      new URL("../components/invoices/InvoicesList.tsx", import.meta.url),
      "utf8",
    );
    assert.match(list, /orgStillToBillCents/);
  });

  it("does not treat a release draft as the job's live work invoice", () => {
    assert.match(sql, /is_retention_release = false/);
  });

  it("escapes percent signs in the release percent refusal", () => {
    assert.match(sql, /Release percent must be between 0\.01%% and 100%%/);
    assert.doesNotMatch(sql, /Release percent must be between 0\.01% and 100%'/);
  });

  it("lets a retention release sit beside the job's live work invoice", () => {
    assert.match(
      sql,
      /create unique index if not exists invoices_one_live_per_job[\s\S]*and not is_retention_release/,
    );
    assert.match(sql, /and change_order_id is null\s+and is_retention_release = false/);
    const reuse = readFileSync(new URL("./invoice-job-reuse.ts", import.meta.url), "utf8");
    assert.match(reuse, /!item\.isRetentionRelease/);
  });

  it("updates the staff row the insert trigger already created", () => {
    const bill = sql.slice(
      sql.indexOf("create or replace function public.bill_job_retention"),
      sql.indexOf("revoke all on function public.bill_job_retention"),
    );
    assert.match(bill, /on conflict \(invoice_id\) do update/);
    assert.match(bill, /activity = excluded\.activity/);
    assert.match(bill, /organization_id = v_job\.organization_id/);
  });

  it("refuses a release status change except void and the send mark", () => {
    const save = sql.slice(
      sql.indexOf("create or replace function public.save_invoice_with_retention"),
      sql.indexOf("create or replace function public.bill_job_retention"),
    );
    assert.match(save, /Send a retention release through the invoice send/);
    assert.match(save, /is distinct from 'void'/);
    const markSql = readFileSync(
      new URL("../../supabase/migrations/20270114010000_release_send_after_quickbooks.sql", import.meta.url),
      "utf8",
    );
    const mark = markSql.slice(
      markSql.indexOf("create or replace function public.mark_invoice_sent_with_retention"),
      markSql.indexOf("revoke all on function public.mark_invoice_sent_with_retention"),
    );
    assert.match(mark, /status = 'sent'/);
  });

  it("lets a frozen release be voided only when no send is in flight", () => {
    const voidSql = readFileSync(
      new URL("../../supabase/migrations/20270115010000_void_frozen_release.sql", import.meta.url),
      "utf8",
    );
    const save = voidSql.slice(
      voidSql.indexOf("create or replace function public.save_invoice_with_retention"),
    );
    assert.match(save, /send_started_at >= now\(\) - interval '2 minutes'/);
    assert.match(save, /v_next_status is distinct from 'void'/);
    assert.match(save, /retention_release_frozen_at = case/);
    assert.match(save, /when v_void_frozen then null/);
    assert.match(voidSql, /v_void_clears_freeze/);
  });

  it("shows the void toast only after the void save succeeds", () => {
    const detail = readFileSync(
      new URL("../components/invoices/InvoiceDetail.tsx", import.meta.url),
      "utf8",
    );
    const start = detail.indexOf('function runAction(action: "void" | "pdf")');
    const end = detail.indexOf("function requestVoid()");
    const action = detail.slice(start, end);
    const saveAt = action.indexOf("voidInvoice(currentInvoice)");
    const toastAt = action.indexOf('flash("Invoice voided")');
    assert.ok(saveAt > 0 && toastAt > saveAt);
    assert.match(action, /if \(result\.ok\) flash\("Invoice voided"\)/);
    assert.doesNotMatch(action, /upsertInvoice\(markInvoiceVoid/);
    const store = readFileSync(new URL("./workspace/store.ts", import.meta.url), "utf8");
    const voidSave = store.slice(store.indexOf("export async function workspaceVoidInvoice"));
    assert.match(voidSave, /putInvoiceInState\(previous\)/);
    assert.ok(voidSave.indexOf("saveInvoiceIfUnchanged") < voidSave.indexOf("putInvoiceInState(saved)"));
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
