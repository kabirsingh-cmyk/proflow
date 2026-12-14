/**
 * A payment received against an invoice (check, ACH, cash or card).
 * "other" is only set by QuickBooks sync, for a payment method we can't map.
 */
export type InvoicePaymentMethod = "check" | "ach" | "cash" | "card" | "other";

/** Where a payment came from: entered in JobsFlow, or read from QuickBooks. */
export type InvoicePaymentSource = "jobsflow" | "quickbooks";

export type InvoicePayment = {
  id: string;
  invoiceId: string;
  method: InvoicePaymentMethod;
  amountCents: number;
  /** ISO date YYYY-MM-DD the money was received (may be in the future). */
  receivedOn: string;
  /** Check number, ACH trace, card last-4… free text, may be empty. */
  reference: string;
  source: InvoicePaymentSource;
  /**
   * JobsFlow payments on an invoice that's in QuickBooks: null = not going
   * there, pending/pushing = on its way, synced = in QuickBooks,
   * failed = QuickBooks refused it (qboPushError says why).
   */
  qboPushState: "pending" | "pushing" | "synced" | "failed" | null;
  qboPushError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type InvoicePaymentInput = {
  method: InvoicePaymentMethod;
  amountCents: number;
  receivedOn: string;
  reference: string;
};

/** Methods the office can pick when recording a payment. */
export const INVOICE_PAYMENT_METHODS: { id: InvoicePaymentMethod; label: string }[] = [
  { id: "check", label: "Check" },
  { id: "ach", label: "ACH" },
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card" },
];

export function invoicePaymentMethodLabel(method: InvoicePaymentMethod): string {
  if (method === "other") return "Other";
  return INVOICE_PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

export function parseInvoicePaymentMethod(raw: unknown): InvoicePaymentMethod | null {
  return raw === "check" ||
    raw === "ach" ||
    raw === "cash" ||
    raw === "card" ||
    raw === "other"
    ? raw
    : null;
}
