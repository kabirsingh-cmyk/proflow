import { NextResponse } from "next/server";
import { requireOfficeForCreditMemo } from "@/lib/credit-memo-office";
import { issuedCreditCents, loadCreditMemo } from "@/lib/credit-memo-server";
import { creditMemoTotalCents, creditFitsInvoice } from "@/lib/credit-memos";
import { invoiceFromRow, mergeInvoiceStaff } from "@/lib/workspace/mappers";
import { loadOneStaff } from "@/lib/workspace/staff-rows";
import { pushCreditMemoToQuickBooks } from "@/lib/quickbooks/credit-memo-push";
import { createEntityId } from "@/lib/ids";

type Row = Record<string, unknown>;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

/** Issue a draft credit memo. A second issue returns 409. Lines lock. */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const gate = await requireOfficeForCreditMemo(
    id,
    "Sign in to issue a credit memo",
    "Only owners, admins, or office can issue a credit memo",
  );
  if (!gate.ok) return gate.response;

  const memo = await loadCreditMemo(gate.sb, gate.orgId, id);
  if (!memo) return reply(404, { ok: false, reason: "not_found", message: "Credit memo not found" });
  if (memo.status === "issued") {
    return reply(409, {
      ok: false,
      reason: "already_issued",
      message: "This credit memo is already issued",
      creditMemo: memo,
    });
  }
  if (memo.status !== "draft") {
    return reply(409, {
      ok: false,
      reason: "not_draft",
      message: "Only a draft credit memo can be issued",
      creditMemo: memo,
    });
  }
  if (!memo.invoiceId) {
    return reply(409, { ok: false, reason: "no_invoice", message: "This credit memo has no invoice" });
  }

  const { data: invoiceRow, error: invoiceError } = await gate.sb
    .from("invoices")
    .select("*")
    .eq("id", memo.invoiceId)
    .eq("organization_id", gate.orgId)
    .maybeSingle();
  if (invoiceError) return reply(500, { ok: false, message: invoiceError.message });
  if (!invoiceRow) return reply(404, { ok: false, message: "Invoice not found" });
  const staff = await loadOneStaff(gate.sb, "invoice_staff", "invoice_id", memo.invoiceId, gate.orgId);
  const invoice = invoiceFromRow(mergeInvoiceStaff(invoiceRow as Row, staff));
  const already = await issuedCreditCents(gate.sb, invoice.id, memo.id);
  if (!creditFitsInvoice(invoice, creditMemoTotalCents(memo), already)) {
    return reply(409, {
      ok: false,
      reason: "exceeds_invoice",
      message: "This credit is more than the invoice can still take",
    });
  }

  const { data: updated, error: updateError } = await gate.sb
    .from("credit_memos")
    .update({ status: "issued", issued_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", gate.orgId)
    .eq("status", "draft")
    .select("id")
    .maybeSingle();
  if (updateError) {
    const message = updateError.message || "Could not issue the credit memo";
    return reply(/more than the invoice/i.test(message) ? 409 : 500, {
      ok: false,
      reason: "issue_failed",
      message,
    });
  }
  if (!updated) {
    return reply(409, {
      ok: false,
      reason: "already_issued",
      message: "This credit memo is already issued",
    });
  }

  const activity = [
    ...memo.activity,
    { id: createEntityId("cmact"), at: new Date().toISOString(), label: "Credit memo issued" },
  ];
  await gate.sb
    .from("credit_memo_staff")
    .update({
      activity,
      qbo_push_state: "pending",
      qbo_push_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("credit_memo_id", id)
    .eq("organization_id", gate.orgId);

  const pushed = await pushCreditMemoToQuickBooks(gate.sb, gate.orgId, id);
  const saved = await loadCreditMemo(gate.sb, gate.orgId, id);
  return reply(200, {
    ok: true,
    message:
      pushed.outcome === "skipped"
        ? "Credit memo issued"
        : `Credit memo issued. ${pushed.message}`,
    creditMemo: saved,
    quickbooks: { outcome: pushed.outcome, message: pushed.message },
  });
}
