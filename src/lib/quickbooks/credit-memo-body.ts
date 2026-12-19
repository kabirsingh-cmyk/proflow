/**
 * QuickBooks CreditMemo body. Pure so the tax-on and tax-off cases can be tested
 * without loading the QuickBooks client.
 */

import {
  creditMemoLineCents,
  creditMemoTaxCents,
  type CreditMemoMathLine,
} from "../credit-memo-math";

type Row = Record<string, unknown>;

export type CreditMemoBodyInput = {
  id: string;
  number: number;
  lineItems: CreditMemoMathLine[];
  taxRateBps: number;
  memo: string;
  notes: string;
  issuedAt: string | null;
  createdAt: string;
};

function money(cents: number): number {
  return Math.round(cents) / 100;
}

export function creditMemoMarker(id: string): string {
  return `JobsFlow credit memo ${id}`;
}

export function buildQbCreditMemoBody(
  memo: CreditMemoBodyInput,
  customerEmail: string,
  ids: { customer: string; item: string; taxCode: string | null },
  prefs: { customNumbers: boolean; usingSalesTax: boolean },
): Row {
  const taxable = prefs.usingSalesTax && memo.taxRateBps > 0 && ids.taxCode !== null;
  const taxCode = prefs.usingSalesTax ? { TaxCodeRef: { value: taxable ? "TAX" : "NON" } } : {};
  const lines: Row[] = [];
  for (const line of memo.lineItems) {
    const amount = creditMemoLineCents(line);
    if (amount <= 0) continue;
    lines.push({
      DetailType: "SalesItemLineDetail",
      Amount: money(amount),
      Description: line.description.trim().slice(0, 4000) || undefined,
      SalesItemLineDetail: {
        ItemRef: { value: ids.item },
        Qty: line.quantity,
        UnitPrice: line.unitCents / 100,
        ...taxCode,
      },
    });
  }
  const notes = memo.notes.trim();
  const email = customerEmail.trim();
  return {
    CustomerRef: { value: ids.customer },
    ...(prefs.customNumbers ? { DocNumber: `CM-${memo.number}` } : {}),
    TxnDate: (memo.issuedAt ?? memo.createdAt).slice(0, 10),
    Line: lines,
    ApplyTaxAfterDiscount: true,
    PrivateNote: `${creditMemoMarker(memo.id)}${notes ? `\n${notes}` : ""}`.slice(0, 4000),
    CustomerMemo: { value: memo.memo.trim().slice(0, 1000) },
    ...(email ? { BillEmail: { Address: email } } : {}),
    ...(taxable
      ? {
          TxnTaxDetail: {
            TxnTaxCodeRef: { value: ids.taxCode },
            TotalTax: money(creditMemoTaxCents(memo)),
          },
        }
      : {}),
  };
}

/**
 * QuickBooks has no void operation for CreditMemo ("Operation void is not
 * supported"). Removing one is a delete with its Id and SyncToken.
 */
export function qbCreditMemoDeleteRequest(
  qbId: string,
  syncToken: string | null | undefined,
): { params: Record<string, string>; body: Row } {
  return {
    params: { operation: "delete" },
    body: { Id: qbId, SyncToken: syncToken ?? undefined },
  };
}
