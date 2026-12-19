/**
 * Apply an accepted change order onto its job and invoice.
 * Called from the approval routes after the quote is accepted.
 * Safe to call again: lines already tagged with this change order are left alone.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  appendChangeOrderToDraftInvoice,
  applyChangeOrderToJob,
  changeOrderInvoiceLines,
  changeOrderTotalCents,
  formatChangeOrderNumber,
  planInvoiceForApprovedChangeOrder,
  type ChangeOrderInvoice,
  type ChangeOrderJob,
  type ChangeOrderQuote,
} from "@/lib/change-orders";
import { emptyInvoice } from "@/lib/invoices";
import {
  invoiceFromRow,
  invoiceToRow,
  jobFromRow,
  jobToRow,
  mergeInvoiceStaff,
  mergeJobStaff,
  quoteFromRow,
} from "@/lib/workspace/mappers";
import { loadOneStaff, patchInvoiceStaff, upsertJobStaff } from "@/lib/workspace/staff-rows";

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
): Promise<ChangeOrderInvoice[]> {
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
  ) as unknown as ChangeOrderInvoice[];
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
 * Refuse a credit before the change order is accepted when the job's primary
 * invoice is no longer a draft. Otherwise the quote would be accepted with
 * no invoice to put the credit on.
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
    .select("id, invoice_id")
    .eq("id", quote.jobId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (jobError) {
    return { ok: false, status: 500, reason: "db_error", message: jobError.message };
  }
  if (!jobRow) {
    return { ok: false, status: 404, reason: "job_not_found", message: "Job not found" };
  }

  const { data: invoiceRows, error: invoiceError } = await sb
    .from("invoices")
    .select("*")
    .eq("organization_id", orgId)
    .eq("job_id", quote.jobId);
  if (invoiceError) {
    return { ok: false, status: 500, reason: "db_error", message: invoiceError.message };
  }
  let invoices: ChangeOrderInvoice[];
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
  if (plan.action !== "blocked") return null;
  return {
    ok: false,
    status: 409,
    reason: "credits_unsupported",
    message: plan.message,
  };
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
      await upsertJobStaff(sb, nextJob, orgId);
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
  let invoices: ChangeOrderInvoice[];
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
      notes:
        total < 0
          ? `Credit for change order ${label}. Review before sending.`
          : "",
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
