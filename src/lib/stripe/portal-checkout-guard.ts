/** Portal card pay: refuse QuickBooks-imported invoices and a second charge. */

export function isQuickBooksImportedInvoiceId(invoiceId: string): boolean {
  return invoiceId.trim().toLowerCase().startsWith("qb-inv-");
}

export const QUICKBOOKS_INVOICE_CHECKOUT_ERROR =
  "Pay this invoice in QuickBooks. Card checkout is not available for QuickBooks-imported invoices.";

export const CHECKOUT_ALREADY_PAID_ERROR = "This invoice is already paid.";

export const CHECKOUT_IN_PROGRESS_ERROR =
  "A card payment for this invoice is already in progress.";

export type PortalCheckoutSession = {
  id: string;
  url: string | null;
  status: string | null;
  paymentStatus: string | null;
  invoiceId: string | null;
  amountTotal: number | null;
};

export function portalCheckoutRefusal(input: {
  invoiceId: string;
  balanceCents: number;
  invoiceStatus: string;
  /** Checkout session ids Jobsflow already recorded, including ones later refunded. */
  recordedStripeSessionIds: string[];
  sessions: PortalCheckoutSession[];
}):
  | { refuse: true; status: number; code: string; error: string }
  | { refuse: false; reuseUrl: string | null; expireSessionIds: string[] } {
  if (isQuickBooksImportedInvoiceId(input.invoiceId)) {
    return {
      refuse: true,
      status: 400,
      code: "quickbooks_invoice",
      error: QUICKBOOKS_INVOICE_CHECKOUT_ERROR,
    };
  }

  if (input.invoiceStatus === "paid" || input.balanceCents <= 0) {
    return {
      refuse: true,
      status: 400,
      code: "already_paid",
      error: CHECKOUT_ALREADY_PAID_ERROR,
    };
  }

  const mine = input.sessions.filter(
    (session) => session.invoiceId === input.invoiceId,
  );
  const recorded = new Set(input.recordedStripeSessionIds);
  const unrecordedPaid = mine.find(
    (session) =>
      session.status === "complete" &&
      session.paymentStatus === "paid" &&
      !recorded.has(session.id),
  );
  if (unrecordedPaid) {
    return {
      refuse: true,
      status: 409,
      code: "payment_already_taken",
      error: CHECKOUT_IN_PROGRESS_ERROR,
    };
  }

  const open = mine.filter(
    (session) => session.status === "open" && Boolean(session.url),
  );
  const matching = open.find(
    (session) => session.amountTotal === input.balanceCents,
  );
  const expireSessionIds = open
    .filter((session) => session.id !== matching?.id)
    .map((session) => session.id);
  return {
    refuse: false,
    reuseUrl: matching?.url ?? null,
    expireSessionIds,
  };
}

export function portalCheckoutIdempotencyKey(
  invoiceId: string,
  balanceCents: number,
  existingSessionCount: number,
): string {
  const count = Math.max(0, Math.trunc(existingSessionCount) || 0);
  return `portal-checkout:${invoiceId}:${balanceCents}:${count}`;
}

/** Record failures that mean the charge must not stay on the customer. */
export function stripeRecordFailureNeedsRefund(message: string): boolean {
  const text = message.toLowerCase();
  return (
    text.includes("already paid") ||
    text.includes("quickbooks-imported") ||
    text.includes("more than") ||
    text.includes("voided") ||
    text.includes("invoice not found")
  );
}
