/** Local preview apply when there is no signed-in workspace. */

import {
  appendChangeOrderToDraftInvoice,
  applyChangeOrderToJob,
  changeOrderInvoiceLines,
  changeOrderTotalCents,
  formatChangeOrderNumber,
  planInvoiceForApprovedChangeOrder,
  type ChangeOrderInvoice,
} from "@/lib/change-orders";
import {
  emptyInvoice,
  getInvoicesSnapshot,
  upsertInvoice,
} from "@/lib/invoices";
import type { Quote } from "@/lib/quotes";
import { getJob, upsertJob } from "@/lib/schedule";

export function applyChangeOrderLocally(quote: Quote): void {
  if (quote.kind !== "change_order" || !quote.jobId || quote.status !== "accepted") {
    return;
  }
  const job = getJob(quote.jobId);
  if (!job) return;
  const applied = applyChangeOrderToJob(
    {
      id: job.id,
      title: job.title,
      service: job.service,
      priceCents: job.priceCents,
      priceBookLines: job.priceBookLines || [],
      activity: job.activity || [],
      invoiceId: job.invoiceId,
      customerId: job.customerId,
      siteId: job.siteId,
    },
    quote,
  );
  if (applied.applied) {
    upsertJob({
      ...job,
      priceBookLines: applied.job.priceBookLines,
      priceCents: applied.job.priceCents,
      activity: applied.job.activity,
    });
  }

  const invoices = getInvoicesSnapshot().invoices as unknown as ChangeOrderInvoice[];
  const plan = planInvoiceForApprovedChangeOrder(
    invoices,
    { id: job.id, invoiceId: job.invoiceId },
    quote,
  );
  if (plan.action === "update_draft") {
    const current = getInvoicesSnapshot().invoices.find(
      (invoice) => invoice.id === plan.invoiceId,
    );
    if (!current) return;
    const updated = appendChangeOrderToDraftInvoice(
      current as unknown as ChangeOrderInvoice,
      quote,
    );
    if (updated.applied) {
      upsertInvoice({
        ...current,
        lineItems: updated.invoice.lineItems,
        activity: updated.invoice.activity,
        updatedAt: updated.invoice.updatedAt,
      });
    }
  }
  if (plan.action === "create_separate") {
    const label = formatChangeOrderNumber(quote.changeOrderNumber ?? 0);
    const total = changeOrderTotalCents(quote);
    upsertInvoice(
      emptyInvoice({
        customerId: quote.customerId,
        siteId: quote.siteId || null,
        jobId: job.id,
        changeOrderId: quote.id,
        lineItems: changeOrderInvoiceLines(quote),
        taxRateBps: quote.taxRateBps,
        memo: `Invoice for change order ${label}`,
        notes:
          total < 0
            ? `Credit for change order ${label}. Review before sending.`
            : "",
      }),
    );
  }
}
