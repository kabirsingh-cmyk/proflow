/**
 * Apply an accepted change order onto its job and invoice.
 * Called from the approval routes after the quote is accepted.
 * Safe to call again: lines already tagged with this change order are left alone.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  appendChangeOrderToDraftInvoice,
  applyChangeOrderToJob,
  changeOrderCreditMemoLines,
  changeOrderCreditMemoTaxRateBps,
  changeOrderInvoiceLines,
  changeOrderTotalCents,
  formatChangeOrderNumber,
  planInvoiceForApprovedChangeOrder,
  type ChangeOrderJob,
  type ChangeOrderQuote,
} from "@/lib/change-orders";
import { creditMemoTotalCents } from "@/lib/credit-memo-math";
import { creditFitsInvoice } from "@/lib/credit-memos";
import { issuedCreditCents } from "@/lib/credit-memo-server";
import { emptyInvoice, type Invoice } from "@/lib/invoices";
import {
  invoiceFromRow,
  invoiceToRow,
  jobFromRow,
  jobToRow,
  mergeInvoiceStaff,
  mergeJobStaff,
  quoteFromRow,
} from "@/lib/workspace/mappers";
import { loadOneStaff, patchInvoiceStaff, updateJobStaff } from "@/lib/workspace/staff-rows";

type Row = Record<string, unknown>;

export type ApplyChangeOrderResult =
  | {
      ok: true;
      applied: boolean;
      invoiceAction: string;
      message: string;
    }
  | { ok: false; status: number; reason: string; message: string };

async function invoicesWithStaff(
  sb: SupabaseClient,
  orgId: string,
  rows: Row[],
): Promise<Invoice[]> {
  if (!rows.length) return [];
  const ids = rows.map((row) => String(row.id));
  const { data, error } = await sb
    .from("invoice_staff")
    .select("*")
    .eq("organization_id", orgId)
    .in("invoice_id", ids);
  if (error) throw new Error(error.message);
  const staffById = new Map<string, Row>();
  for (const staff of (data ?? []) as Row[]) {
    if (typeof staff.invoice_id === "string") staffById.set(staff.invoice_id, staff);
  }
  return rows.map((row) =>
    invoiceFromRow(mergeInvoiceStaff(row, staffById.get(String(row.id)))),
  );

}

function asQuote(row: Row): ChangeOrderQuote {
  const quote = quoteFromRow(row);
  return {
    id: quote.id,
    kind: quote.kind,
    number: quote.number,
    status: quote.status,
    title: quote.title,
    services: quote.services,
    taxRateBps: quote.taxRateBps,
    jobId: quote.jobId,
    parentQuoteId: quote.parentQuoteId,
    changeOrderNumber: quote.changeOrderNumber,
    customerId: quote.customerId,
    siteId: quote.siteId,
  };
}

/**
 * Before a credit change order is accepted, the job must have a customer.
 * A sent, paid, or overdue invoice no longer blocks the credit: approval
 * creates a draft credit memo for the office to review.
 */
export async function changeOrderCreditBlock(
  sb: SupabaseClient,
  quote: ChangeOrderQuote,
  orgId: string,
): Promise<ApplyChangeOrderResult | null> {
  if (quote.kind !== "change_order" || !quote.jobId) return null;
  if (changeOrderTotalCents(quote) >= 0) return null;

  const { data: jobRow, error: jobError } = await sb
    .from("jobs")
    .select("id, invoice_id, customer_id")
    .eq("id", quote.jobId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (jobError) {
    return { ok: false, status: 500, reason: "db_error", message: jobError.message };
  }
  if (!jobRow) {
    return { ok: false, status: 404, reason: "job_not_found", message: "Job not found" };
  }
  const jobCustomer =
    (typeof (jobRow as Row).customer_id === "string" && String((jobRow as Row).customer_id).trim()) ||
    quote.customerId.trim();
  if (!jobCustomer) {
    return {
      ok: false,
      status: 409,
      reason: "customer_required",
      message: "Add a customer to this job before approving a credit",
    };
  }

  const { data: invoiceRows, error: invoiceError } = await sb
    .from("invoices")
    .select("*")
    .eq("organization_id", orgId)
    .eq("job_id", quote.jobId);
  if (invoiceError) {
    return { ok: false, status: 500, reason: "db_error", message: invoiceError.message };
  }
  let invoices: Invoice[];
  try {
    invoices = await invoicesWithStaff(sb, orgId, (invoiceRows ?? []) as Row[]);
  } catch (error) {
    return {
      ok: false,
      status: 500,
      reason: "db_error",
      message: error instanceof Error ? error.message : "Could not load invoice notes",
    };
  }
  const plan = planInvoiceForApprovedChangeOrder(
    invoices,
    {
      id: String((jobRow as Row).id),
      invoiceId:
        typeof (jobRow as Row).invoice_id === "string"
          ? String((jobRow as Row).invoice_id)
          : null,
    },
    quote,
  );
  if (plan.action === "create_credit_memo") {
    const invoice = invoices.find((item) => item.id === plan.invoiceId);
    if (!invoice?.customerId?.trim()) {
      return {
        ok: false,
        status: 409,
        reason: "customer_required",
        message: "Add a customer to this job before approving a credit",
      };
    }
    const lines = changeOrderCreditMemoLines(quote);
    const taxRateBps = changeOrderCreditMemoTaxRateBps(quote);
    const creditTotal = creditMemoTotalCents({ lineItems: lines, taxRateBps });
    let already = 0;
    try {
      already = await issuedCreditCents(sb, plan.invoiceId);
    } catch (error) {
      return {
        ok: false,
        status: 500,
        reason: "db_error",
        message: error instanceof Error ? error.message : "Could not load issued credits",
      };
    }
    if (!creditFitsInvoice(invoice, creditTotal, already)) {
      return {
        ok: false,
        status: 409,
        reason: "exceeds_invoice",
        message: "This credit is more than the invoice can still take",
      };
    }
  }
  return null;
}

export async function applyApprovedChangeOrder(
  sb: SupabaseClient,
  quoteId: string,
  orgId: string,
): Promise<ApplyChangeOrderResult> {
  const { data: quoteRow, error: quoteError } = await sb
    .from("quotes")
    .select("*")
    .eq("id", quoteId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (quoteError) {
    return { ok: false, status: 500, reason: "db_error", message: quoteError.message };
  }
  if (!quoteRow) {
    return { ok: false, status: 404, reason: "not_found", message: "Change order not found" };
  }
  const quote = asQuote(quoteRow as Row);
  if (quote.kind !== "change_order" || !quote.jobId) {
    return { ok: true, applied: false, invoiceAction: "none", message: "Not a change order" };
  }
  if (quote.status !== "accepted") {
    return {
      ok: false,
      status: 409,
      reason: "not_accepted",
      message: "Change order is not approved",
    };
  }

  const { data: jobRow, error: jobError } = await sb
    .from("jobs")
    .select("*")
    .eq("id", quote.jobId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (jobError) {
    return { ok: false, status: 500, reason: "db_error", message: jobError.message };
  }
  if (!jobRow) {
    return { ok: false, status: 404, reason: "job_not_found", message: "Job not found" };
  }

  let jobStaff: Row | null = null;
  try {
    jobStaff = await loadOneStaff(sb, "job_staff", "job_id", quote.jobId, orgId);
  } catch (error) {
    return {
      ok: false,
      status: 500,
      reason: "db_error",
      message: error instanceof Error ? error.message : "Could not load job notes",
    };
  }
  const job = jobFromRow(mergeJobStaff(jobRow as Row, jobStaff));
  const jobView: ChangeOrderJob = {
    id: job.id,
    title: job.title,
    service: job.service,
    priceCents: job.priceCents,
    priceBookLines: job.priceBookLines || [],
    activity: job.activity || [],
    invoiceId: job.invoiceId,
    customerId: job.customerId,
    siteId: job.siteId,
  };
  const appliedJob = applyChangeOrderToJob(jobView, quote);
  if (appliedJob.applied) {
    const nextJob = {
      ...job,
      priceBookLines: appliedJob.job.priceBookLines,
      priceCents: appliedJob.job.priceCents,
      activity: appliedJob.job.activity,
      updatedAt: new Date().toISOString(),
    };
    const row = jobToRow(nextJob, orgId);
    const { error: jobUpdateError } = await sb
      .from("jobs")
      .update({
        price_book_lines: row.price_book_lines,
        price_cents: row.price_cents,
        updated_at: row.updated_at,
      })
      .eq("id", job.id)
      .eq("organization_id", orgId);
    if (jobUpdateError) {
      return {
        ok: false,
        status: 500,
        reason: "db_error",
        message: jobUpdateError.message,
      };
    }
    try {
      await updateJobStaff(sb, nextJob, orgId);
    } catch (error) {
      return {
        ok: false,
        status: 500,
        reason: "db_error",
        message: error instanceof Error ? error.message : "Could not save job activity",
      };
    }
  }

  const { data: invoiceRows, error: invoiceError } = await sb
    .from("invoices")
    .select("*")
    .eq("organization_id", orgId)
    .eq("job_id", job.id);
  if (invoiceError) {
    return {
      ok: false,
      status: 500,
      reason: "db_error",
      message: invoiceError.message,
    };
  }
  let invoices: Invoice[];
  try {
    invoices = await invoicesWithStaff(sb, orgId, (invoiceRows ?? []) as Row[]);
  } catch (error) {
    return {
      ok: false,
      status: 500,
      reason: "db_error",
      message: error instanceof Error ? error.message : "Could not load invoice notes",
    };
  }

  const plan = planInvoiceForApprovedChangeOrder(invoices, jobView, quote);
  if (plan.action === "blocked") {
    return {
      ok: false,
      status: 409,
      reason: "credits_unsupported",
      message: plan.message,
    };
  }

  if (plan.action === "create_credit_memo") {
    const customerId = (quote.customerId || job.customerId || "").trim();
    if (!customerId) {
      return {
        ok: false,
        status: 409,
        reason: "customer_required",
        message: "Add a customer to this job before approving a credit",
      };
    }
    const label = formatChangeOrderNumber(quote.changeOrderNumber ?? 0);
    const lines = changeOrderCreditMemoLines(quote);
    if (!lines.length) {
      return {
        ok: false,
        status: 409,
        reason: "no_credit_lines",
        message: "This credit change order has no lines to credit",
      };
    }
    const { data: created, error: memoError } = await sb.rpc("create_credit_memo", {
      p_memo: {
        id: `cm_${quote.id}`,
        organization_id: orgId,
        customer_id: customerId,
        invoice_id: plan.invoiceId,
        job_id: job.id,
        change_order_id: quote.id,
        line_items: lines,
        tax_rate_bps: changeOrderCreditMemoTaxRateBps(quote),
        memo: `Credit for change order ${label}`,
        notes: `Draft credit from change order ${label}. Review before issuing.`,
        activity: [
          {
            id: `cmact_${quote.id}`,
            at: new Date().toISOString(),
            label: `Draft credit memo from change order ${label}`,
          },
        ],
      },
    });
    if (memoError) {
      return {
        ok: false,
        status: 500,
        reason: "db_error",
        message: memoError.message,
      };
    }
    const payload = created as { created?: boolean } | null;
    return {
      ok: true,
      applied: appliedJob.applied || Boolean(payload?.created),
      invoiceAction: "create_credit_memo",
      message: `Draft credit memo for change order ${label} created`,
    };
  }

  if (plan.action === "update_draft") {
    const current = invoices.find((invoice) => invoice.id === plan.invoiceId);
    if (!current) {
      return { ok: false, status: 404, reason: "invoice_not_found", message: "Draft invoice not found" };
    }
    const updated = appendChangeOrderToDraftInvoice(current, quote);
    if (updated.applied) {
      const version = current.version ?? 1;
      const { data: saved, error: saveError } = await sb
        .from("invoices")
        .update({
          line_items: updated.invoice.lineItems,
          updated_at: updated.invoice.updatedAt,
        })
        .eq("id", current.id)
        .eq("organization_id", orgId)
        .eq("version", version)
        .eq("status", "draft")
        .select("id")
        .maybeSingle();
      if (saveError) {
        return { ok: false, status: 500, reason: "db_error", message: saveError.message };
      }
      if (!saved) {
        return {
          ok: false,
          status: 409,
          reason: "invoice_changed",
          message: "The draft invoice changed. Approve the change order again.",
        };
      }
      const { error: retentionError } = await sb.rpc("recalc_invoice_retention", {
        p_invoice_id: current.id,
      });
      if (retentionError) {
        return {
          ok: false,
          status: 500,
          reason: "db_error",
          message: retentionError.message,
        };
      }
      try {
        await patchInvoiceStaff(sb, current.id, orgId, {
          activity: updated.invoice.activity,
        });
      } catch (error) {
        return {
          ok: false,
          status: 500,
          reason: "db_error",
          message: error instanceof Error ? error.message : "Could not save invoice activity",
        };
      }
    }
    return {
      ok: true,
      applied: appliedJob.applied || updated.applied,
      invoiceAction: "update_draft",
      message: "Change order added to the draft invoice",
    };
  }

  if (plan.action === "create_separate") {
    const total = changeOrderTotalCents(quote);
    const label = formatChangeOrderNumber(quote.changeOrderNumber ?? 0);
    const draft = emptyInvoice({
      customerId: quote.customerId || job.customerId || "",
      siteId: quote.siteId || job.siteId,
      jobId: job.id,
      changeOrderId: quote.id,
      lineItems: changeOrderInvoiceLines(quote),
      taxRateBps: quote.taxRateBps,
      memo: `Invoice for change order ${label}`,
      notes: "",
      activity: [
        {
          id: `iact_${quote.id}`,
          at: new Date().toISOString(),
          label: `Invoice for change order ${label}`,
        },
      ],
    });
    const invoiceRow = invoiceToRow(draft, orgId);
    // Office approvals call create_invoice as the signed-in user. Portal
    // approvals use the service role, which has no office auth.uid(), so
    // numbering stays in create_change_order_invoice.
    const rpc = await sb.rpc("create_invoice", { p_invoice: invoiceRow });
    const officeOnly =
      rpc.error?.code === "42501" ||
      /only office/i.test(rpc.error?.message || "");
    const createdRpc = officeOnly
      ? await sb.rpc("create_change_order_invoice", { p_invoice: invoiceRow })
      : rpc;
    if (createdRpc.error) {
      return {
        ok: false,
        status: 500,
        reason: "db_error",
        message: createdRpc.error.message,
      };
    }
    const payload = createdRpc.data as { created?: boolean } | null;
    return {
      ok: true,
      applied: appliedJob.applied || Boolean(payload?.created),
      invoiceAction: "create_separate",
      message: `Draft invoice for change order ${label} created`,
    };
  }

  return {
    ok: true,
    applied: appliedJob.applied,
    invoiceAction: "none",
    message: appliedJob.applied
      ? "Change order approved"
      : "Change order already applied",
  };
}
