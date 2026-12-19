/**
 * Credit memos — money credited back on an invoice that is already sent,
 * paid, or overdue. Amounts on the memo are positive. QuickBooks stays the
 * money book when it is connected; otherwise an issued memo reduces the
 * invoice balance here.
 */

import {
  creditFitsAmount,
  creditMemoLineCents,
  creditMemoLinesArePositive,
  creditMemoSubtotalCents,
  creditMemoTaxCents,
  creditMemoTotalCents,
  creditRoomCents,
  formatCreditMemoNumber,
  portalCreditMemoLine,
} from "@/lib/credit-memo-math";
import {
  invoiceBalanceCents,
  invoicePaidCents,
  invoiceTotalCents,
  type Invoice,
  type QuickBooksPushState,
} from "@/lib/invoices";

export {
  creditMemoLineCents,
  creditMemoLinesArePositive,
  creditMemoSubtotalCents,
  creditMemoTaxCents,
  creditMemoTotalCents,
  formatCreditMemoNumber,
  portalCreditMemoLine,
};

export type CreditMemoStatus = "draft" | "issued" | "void";

export type CreditMemoLine = {
  id: string;
  description: string;
  quantity: number;
  /** Unit price in cents. Always positive. */
  unitCents: number;
  priceBookItemId?: string | null;
};

export type CreditMemoActivity = {
  id: string;
  at: string;
  label: string;
};

export type CreditMemo = {
  id: string;
  number: number;
  customerId: string;
  invoiceId: string | null;
  jobId: string | null;
  changeOrderId: string | null;
  status: CreditMemoStatus;
  lineItems: CreditMemoLine[];
  taxRateBps: number;
  memo: string;
  /** Office only. Portal loads never include this. */
  notes: string;
  issuedAt: string | null;
  voidedAt: string | null;
  activity: CreditMemoActivity[];
  version: number;
  qboId: string | null;
  qboSyncToken: string | null;
  qboPushState: QuickBooksPushState | null;
  qboPushError: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * How much more can still be credited on this invoice.
 * Remaining balance plus what has already been paid, minus credits already issued.
 * A paid invoice can still take a credit up to its total.
 */
export function invoiceCreditRoomCents(
  invoice: Invoice,
  issuedCreditCents: number,
): number {
  return creditRoomCents({
    status: invoice.status,
    totalCents: invoiceTotalCents(invoice),
    paidCents: invoicePaidCents(invoice),
    issuedCreditCents,
  });
}

export function creditFitsInvoice(
  invoice: Invoice,
  creditTotalCents: number,
  issuedCreditCents: number,
): boolean {
  return creditFitsAmount(creditTotalCents, invoiceCreditRoomCents(invoice, issuedCreditCents));
}

export function issuedCreditsForInvoice(
  memos: CreditMemo[],
  invoiceId: string,
): CreditMemo[] {
  return memos.filter(
    (memo) => memo.invoiceId === invoiceId && memo.status === "issued",
  );
}

export function issuedCreditCentsForInvoice(
  memos: CreditMemo[],
  invoiceId: string,
): number {
  return issuedCreditsForInvoice(memos, invoiceId).reduce(
    (sum, memo) => sum + creditMemoTotalCents(memo),
    0,
  );
}

/**
 * Attach credits that should reduce the JobsFlow balance.
 * When QuickBooks is connected, applying a credit happens there and the
 * payment pull records it, so the balance is left alone.
 */
export function invoicesWithAppliedCredits(
  invoices: Invoice[],
  memos: CreditMemo[],
  quickBooksConnected: boolean,
): Invoice[] {
  if (quickBooksConnected) {
    return invoices.map((invoice) =>
      invoice.creditAppliedCents ? { ...invoice, creditAppliedCents: 0 } : invoice,
    );
  }
  return invoices.map((invoice) => ({
    ...invoice,
    creditAppliedCents: issuedCreditCentsForInvoice(memos, invoice.id),
  }));
}

/** Balance the customer still owes after payments and, without QuickBooks, credits. */
export function invoiceBalanceAfterCredits(invoice: Invoice): number {
  return invoiceBalanceCents(invoice);
}
