import { NextResponse } from "next/server";
import { requireOfficeForOrg } from "@/lib/credit-memo-office";
import { loadCreditMemo } from "@/lib/credit-memo-server";
import {
  creditMemoLinesArePositive,
  creditMemoTotalCents,
  type CreditMemoLine,
} from "@/lib/credit-memos";
import { createEntityId } from "@/lib/ids";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Row = Record<string, unknown>;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

function parseLines(raw: unknown): CreditMemoLine[] | null {
  if (!Array.isArray(raw)) return null;
  const lines: CreditMemoLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const row = item as Row;
    const description = typeof row.description === "string" ? row.description.trim() : "";
    const quantity = typeof row.quantity === "number" ? row.quantity : Number(row.quantity);
    const unitCents = typeof row.unitCents === "number" ? row.unitCents : Number(row.unitCents);
    if (!description || !Number.isFinite(quantity) || !Number.isFinite(unitCents)) return null;
    lines.push({
      id: typeof row.id === "string" && row.id ? row.id : createEntityId("cml"),
      description,
      quantity,
      unitCents: Math.round(unitCents),
      priceBookItemId: typeof row.priceBookItemId === "string" ? row.priceBookItemId : null,
    });
  }
  return lines;
}

/**
 * Create a draft credit memo against a sent, paid, or overdue invoice.
 * Office and above. The database assigns the number and enforces the cap.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { createClient } = await import("@/lib/supabase/server");
  const { isSupabaseConfigured } = await import("@/lib/supabase/env");
  if (!isSupabaseConfigured()) {
    return reply(503, { ok: false, message: "Sign in to a workspace first" });
  }
  const sb = await createClient();
  const { data: invoiceRow, error } = await sb
    .from("invoices")
    .select("id, organization_id, customer_id, job_id, status, tax_rate_bps")
    .eq("id", id)
    .maybeSingle();
  if (error) return reply(500, { ok: false, reason: "db_error", message: error.message });
  const orgId = invoiceRow ? String((invoiceRow as Row).organization_id) : null;
  const gate = await requireOfficeForOrg(
    invoiceRow ? orgId : null,
    "Sign in to issue a credit",
    "Only owners, admins, or office can issue a credit",
  );
  if (!gate.ok) return gate.response;
  if (!invoiceRow) return reply(404, { ok: false, reason: "not_found", message: "Invoice not found" });

  const invoice = invoiceRow as Row;
  const status = String(invoice.status);
  if (status !== "sent" && status !== "paid" && status !== "overdue") {
    return reply(409, {
      ok: false,
      reason: "invoice_not_open",
      message: "Credits are for invoices that are already sent, paid, or overdue",
    });
  }

  let body: Row = {};
  try {
    body = (await readJsonBody(request)) as Row;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }
  const lines = parseLines(body.lineItems ?? body.line_items);
  if (!lines || !creditMemoLinesArePositive(lines)) {
    return reply(400, {
      ok: false,
      reason: "bad_lines",
      message: "Add at least one credit line with a positive amount",
    });
  }
  const taxRateBps =
    typeof body.taxRateBps === "number"
      ? Math.round(body.taxRateBps)
      : Number(invoice.tax_rate_bps) || 0;
  const draft = {
    lineItems: lines,
    taxRateBps,
  };
  if (creditMemoTotalCents(draft) <= 0) {
    return reply(400, {
      ok: false,
      reason: "zero_total",
      message: "A credit memo total must be greater than zero",
    });
  }

  const memoId = createEntityId("cm");
  const { data, error: rpcError } = await gate.sb.rpc("create_credit_memo", {
    p_memo: {
      id: memoId,
      organization_id: gate.orgId,
      customer_id: invoice.customer_id,
      invoice_id: id,
      job_id: invoice.job_id,
      line_items: lines,
      tax_rate_bps: taxRateBps,
      memo: typeof body.memo === "string" ? body.memo : "",
      notes: typeof body.notes === "string" ? body.notes : "",
      activity: [
        {
          id: createEntityId("cmact"),
          at: new Date().toISOString(),
          label: "Draft credit memo created",
        },
      ],
    },
  });
  if (rpcError) {
    const message = rpcError.message || "Could not create the credit memo";
    const statusCode = /more than the invoice/i.test(message) ? 409 : 400;
    return reply(statusCode, { ok: false, reason: "create_failed", message });
  }
  const created = await loadCreditMemo(gate.sb, gate.orgId, memoId);
  return reply(200, {
    ok: true,
    message: "Draft credit memo created",
    creditMemo: created,
    created: (data as { created?: boolean } | null)?.created !== false,
  });
}
