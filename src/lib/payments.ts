/** A payment received against an invoice (check, ACH, cash or card). */
export type InvoicePaymentMethod = "check" | "ach" | "cash" | "card";

export type InvoicePayment = {
  id: string;
  invoiceId: string;
  method: InvoicePaymentMethod;
  amountCents: number;
  /** ISO date YYYY-MM-DD the money was received (may be in the future). */
  receivedOn: string;
  /** Check number, ACH trace, card last-4… free text, may be empty. */
  reference: string;
  createdAt: string;
  updatedAt: string;
};

export type InvoicePaymentInput = {
  method: InvoicePaymentMethod;
  amountCents: number;
  receivedOn: string;
  reference: string;
};

export const INVOICE_PAYMENT_METHODS: { id: InvoicePaymentMethod; label: string }[] = [
  { id: "check", label: "Check" },
  { id: "ach", label: "ACH" },
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card" },
];

export function invoicePaymentMethodLabel(method: InvoicePaymentMethod): string {
  return INVOICE_PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

export function parseInvoicePaymentMethod(raw: unknown): InvoicePaymentMethod | null {
  return raw === "check" || raw === "ach" || raw === "cash" || raw === "card"
    ? raw
    : null;
}
