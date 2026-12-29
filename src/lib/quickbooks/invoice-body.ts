/**
 * QuickBooks invoice body. Pure so retention, discount, and tax cases can be
 * tested without loading the QuickBooks client.
 */

import type { Customer } from "@/lib/customers";
import {
  invoiceTaxCents,
  lineSubtotalCents,
  type Invoice,
} from "@/lib/invoices";
import { isRetentionLine, isRetentionReleaseLine } from "@/lib/retention";
import { RETENTION_ITEM_MISSING_MESSAGE } from "@/lib/quickbooks/retention-item";

type Row = Record<string, unknown>;

export type InvoicePushPrefs = {
  customNumbers: boolean;
  usingSalesTax: boolean;
};

/** Written into the QuickBooks invoice's private note; finds it again on a retry. */
export function invoiceMarker(invoiceId: string): string {
  return `JobsFlow invoice ${invoiceId}`;
}

/** The JobsFlow invoice id on the first line of a private note, if any. */
export function invoiceIdFromPrivateNote(note: string | null | undefined): string | null {
  const first = note?.split("\n")[0]?.trim() ?? "";
  const prefix = "JobsFlow invoice ";
  if (!first.startsWith(prefix)) return null;
  const id = first.slice(prefix.length).trim();
  return id || null;
}

function money(cents: number): number {
  return Math.round(cents) / 100;
}

function salesItemLine(
  line: Invoice["lineItems"][number],
  itemId: string,
  taxCode: Row,
): Row {
  const amount = lineSubtotalCents(line);
  return {
    DetailType: "SalesItemLineDetail",
    Amount: money(amount),
    Description: line.description.trim().slice(0, 4000) || undefined,
    SalesItemLineDetail: {
      ItemRef: { value: itemId },
      Qty: line.quantity,
      UnitPrice: line.unitCents / 100,
      ...taxCode,
    },
  };
}

/**
 * The QuickBooks invoice body. Work lines go 1:1 onto one service item.
 * Ordinary negative lines (discounts, credits) become one amount discount,
 * taken before tax, which is how JobsFlow taxes (tax = rate × subtotal after
 * discounts). A retention hold stays a negative sales line on the Retention
 * item, and a release stays a positive sales line on that same item, so the
 * hold is not booked as a discount. Tax is sent as JobsFlow's amount under a
 * QuickBooks tax code (QuickBooks ignores an amount without one); the total
 * check after the push catches any difference.
 */
export function buildQbInvoiceBody(
  invoice: Invoice,
  customer: Customer,
  ids: { customer: string; item: string; retentionItem?: string | null; taxCode: string | null },
  prefs: InvoicePushPrefs,
): Row {
  const taxable = prefs.usingSalesTax && invoice.taxRateBps > 0 && ids.taxCode !== null;
  const taxCode = prefs.usingSalesTax ? { TaxCodeRef: { value: taxable ? "TAX" : "NON" } } : {};
  const lines: Row[] = [];
  let discountCents = 0;
  const discountNames: string[] = [];
  for (const line of invoice.lineItems) {
    if (line.heading) continue;
    const amount = lineSubtotalCents(line);
    if (isRetentionLine(line) || isRetentionReleaseLine(line)) {
      if (amount === 0 && !line.description.trim()) continue;
      if (!ids.retentionItem) throw new Error(RETENTION_ITEM_MISSING_MESSAGE);
      lines.push(salesItemLine(line, ids.retentionItem, taxCode));
      continue;
    }
    if (amount < 0) {
      discountCents += -amount;
      if (line.description.trim()) discountNames.push(line.description.trim());
      continue;
    }
    if (amount === 0 && !line.description.trim()) continue;
    lines.push(salesItemLine(line, ids.item, taxCode));
  }
  if (discountCents > 0) {
    lines.push({
      DetailType: "DiscountLineDetail",
      Amount: money(discountCents),
      Description: discountNames.join("; ").slice(0, 4000) || "Discount",
      DiscountLineDetail: { PercentBased: false },
    });
  }

  const notes = invoice.notes.trim();
  const email = customer.email.trim();
  return {
    CustomerRef: { value: ids.customer },
    // Only when the company numbers its own invoices; otherwise QuickBooks
    // numbers it (sending one then risks duplicates, per Intuit).
    ...(prefs.customNumbers ? { DocNumber: String(invoice.number) } : {}),
    TxnDate: invoice.issueDate,
    DueDate: invoice.dueDate,
    Line: lines,
    ApplyTaxAfterDiscount: true,
    PrivateNote: `${invoiceMarker(invoice.id)}${notes ? `\n${notes}` : ""}`.slice(0, 4000),
    CustomerMemo: { value: invoice.memo.trim().slice(0, 1000) },
    ...(email ? { BillEmail: { Address: email } } : {}),
    ...(taxable
      ? {
          TxnTaxDetail: {
            TxnTaxCodeRef: { value: ids.taxCode },
            TotalTax: money(invoiceTaxCents(invoice)),
          },
        }
      : {}),
  };
}
