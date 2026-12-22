import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  CHECKOUT_ALREADY_PAID_ERROR,
  CHECKOUT_IN_PROGRESS_ERROR,
  portalCheckoutIdempotencyKey,
  portalCheckoutRefusal,
  QUICKBOOKS_INVOICE_CHECKOUT_ERROR,
  stripeRecordFailureNeedsRefund,
} from "./portal-checkout-guard.ts";
import { consumeRateLimit, resetRateLimitForTests } from "../rate-limit.ts";
import { liveQuickBooksBlocksDemo } from "../quickbooks/demo-guard.ts";

describe("portal checkout money guards", () => {
  it("refuses QuickBooks-imported invoices before a charge", () => {
    const decision = portalCheckoutRefusal({
      invoiceId: "qb-inv-5001",
      balanceCents: 12000,
      invoiceStatus: "sent",
      recordedStripeSessionIds: [],
      sessions: [],
    });
    assert.equal(decision.refuse, true);
    if (decision.refuse) {
      assert.equal(decision.error, QUICKBOOKS_INVOICE_CHECKOUT_ERROR);
      assert.equal(decision.code, "quickbooks_invoice");
    }
  });

  it("refuses a second checkout after the invoice is paid or a card payment exists", () => {
    const paid = portalCheckoutRefusal({
      invoiceId: "inv_1",
      balanceCents: 0,
      invoiceStatus: "paid",
      recordedStripeSessionIds: [],
      sessions: [],
    });
    assert.equal(paid.refuse, true);
    if (paid.refuse) assert.equal(paid.error, CHECKOUT_ALREADY_PAID_ERROR);

    const taken = portalCheckoutRefusal({
      invoiceId: "inv_1",
      balanceCents: 5000,
      invoiceStatus: "sent",
      recordedStripeSessionIds: [],
      sessions: [
        {
          id: "cs_paid",
          url: null,
          status: "complete",
          paymentStatus: "paid",
          invoiceId: "inv_1",
          amountTotal: 5000,
        },
      ],
    });
    assert.equal(taken.refuse, true);
    if (taken.refuse) assert.equal(taken.error, CHECKOUT_IN_PROGRESS_ERROR);
  });

  it("allows a new checkout after a refund when the balance is still owed", () => {
    const fullRefund = portalCheckoutRefusal({
      invoiceId: "inv_1",
      balanceCents: 5000,
      invoiceStatus: "sent",
      recordedStripeSessionIds: ["cs_paid"],
      sessions: [
        {
          id: "cs_paid",
          url: null,
          status: "complete",
          paymentStatus: "paid",
          invoiceId: "inv_1",
          amountTotal: 5000,
        },
      ],
    });
    assert.equal(fullRefund.refuse, false);

    const partialRefund = portalCheckoutRefusal({
      invoiceId: "inv_1",
      balanceCents: 2000,
      invoiceStatus: "sent",
      recordedStripeSessionIds: ["cs_paid"],
      sessions: [
        {
          id: "cs_paid",
          url: null,
          status: "complete",
          paymentStatus: "paid",
          invoiceId: "inv_1",
          amountTotal: 5000,
        },
      ],
    });
    assert.equal(partialRefund.refuse, false);
  });

  it("reuses an open checkout instead of starting a second charge", () => {
    const decision = portalCheckoutRefusal({
      invoiceId: "inv_1",
      balanceCents: 5000,
      invoiceStatus: "sent",
      recordedStripeSessionIds: [],
      sessions: [
        {
          id: "cs_open",
          url: "https://checkout.stripe.test/cs_open",
          status: "open",
          paymentStatus: "unpaid",
          invoiceId: "inv_1",
          amountTotal: 5000,
        },
      ],
    });
    assert.equal(decision.refuse, false);
    if (!decision.refuse) {
      assert.equal(decision.reuseUrl, "https://checkout.stripe.test/cs_open");
      assert.deepEqual(decision.expireSessionIds, []);
    }
  });

  it("changes the checkout key after a refund and keeps it for a double click", () => {
    const firstClick = portalCheckoutIdempotencyKey("inv_1", 5000, 0);
    const secondClick = portalCheckoutIdempotencyKey("inv_1", 5000, 0);
    assert.equal(firstClick, "portal-checkout:inv_1:5000:0");
    assert.equal(secondClick, firstClick);

    const afterRefund = portalCheckoutIdempotencyKey("inv_1", 5000, 1);
    assert.equal(afterRefund, "portal-checkout:inv_1:5000:1");
    assert.notEqual(afterRefund, firstClick);

    const source = readFileSync(
      new URL(
        "../../app/api/portal/invoices/[id]/checkout/route.ts",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(source, /sessions\.length/);
  });

  it("expires an open checkout whose amount no longer matches the balance", () => {
    const decision = portalCheckoutRefusal({
      invoiceId: "inv_1",
      balanceCents: 3500,
      invoiceStatus: "sent",
      recordedStripeSessionIds: [],
      sessions: [
        {
          id: "cs_stale",
          url: "https://checkout.stripe.test/cs_stale",
          status: "open",
          paymentStatus: "unpaid",
          invoiceId: "inv_1",
          amountTotal: 5000,
        },
      ],
    });
    assert.equal(decision.refuse, false);
    if (!decision.refuse) {
      assert.equal(decision.reuseUrl, null);
      assert.deepEqual(decision.expireSessionIds, ["cs_stale"]);
    }
  });

  it("expires mismatched open sessions from the portal checkout route", () => {
    const source = readFileSync(
      new URL(
        "../../app/api/portal/invoices/[id]/checkout/route.ts",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(source, /amount_total/);
    assert.match(source, /expirePortalCheckoutSessions/);
    assert.match(source, /decision\.expireSessionIds/);
  });

  it("treats an unrecordable paid checkout as a refund case, not a success", () => {
    assert.equal(
      stripeRecordFailureNeedsRefund("This invoice is already paid"),
      true,
    );
    assert.equal(
      stripeRecordFailureNeedsRefund(
        "Record payments for QuickBooks-imported invoices in QuickBooks",
      ),
      true,
    );
    assert.equal(stripeRecordFailureNeedsRefund("connection reset"), false);
  });
});

describe("quickbooks demo guard", () => {
  it("blocks demo connect when the live connection exists", () => {
    assert.equal(liveQuickBooksBlocksDemo("live"), true);
    assert.equal(liveQuickBooksBlocksDemo("demo"), false);
    assert.equal(liveQuickBooksBlocksDemo(null), false);
  });
});

describe("per-user rate limit", () => {
  it("allows a burst under the cap and then refuses", () => {
    resetRateLimitForTests();
    const now = 1_000_000;
    assert.equal(
      consumeRateLimit({ key: "openai:user-1", limit: 2, windowMs: 1000, now }).ok,
      true,
    );
    assert.equal(
      consumeRateLimit({ key: "openai:user-1", limit: 2, windowMs: 1000, now }).ok,
      true,
    );
    const blocked = consumeRateLimit({
      key: "openai:user-1",
      limit: 2,
      windowMs: 1000,
      now,
    });
    assert.equal(blocked.ok, false);
    assert.equal(
      consumeRateLimit({ key: "openai:user-2", limit: 2, windowMs: 1000, now }).ok,
      true,
    );
  });
});
