import { NextResponse } from "next/server";
import { invoiceFromRow } from "@/lib/workspace/mappers";
import { requireOfficeForOrg } from "@/lib/credit-memo-office";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { invoiceSaveErrorMessage } from "@/lib/retention";

type Row = Record<string, unknown>;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

/**
 * Recalculate the retention line from the invoice snapshot rate.
 * Office and above. The database function is the only writer of that line.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, { ok: false, message: "Sign in to a workspace first", invoice: null });
  }
  const { id } = await context.params;
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return reply(401, { ok: false, message: "Sign in first", invoice: null });
  }

  const { data: row, error } = await sb
    .from("invoices")
    .select("id, organization_id")
    .eq("id", id)
    .maybeSingle();
  if (error) return reply(500, { ok: false, message: error.message, invoice: null });
  if (!row) return reply(404, { ok: false, message: "Invoice not found", invoice: null });

  const orgId = String((row as Row).organization_id);
  const gate = await requireOfficeForOrg(
    orgId,
    "Sign in to update retention",
    "Only owners, admins, or office can update retention",
  );
  if (!gate.ok) return gate.response;

  const { data, error: recalcError } = await gate.sb.rpc("recalc_invoice_retention", {
    p_invoice_id: id,
  });
  if (recalcError) {
    const message = invoiceSaveErrorMessage(recalcError.message);
    const status = recalcError.code === "42501" ? 403 : 400;
    return reply(status, { ok: false, message, invoice: null });
  }
  if (!data || typeof data !== "object") {
    return reply(500, { ok: false, message: "Retention wasn't updated", invoice: null });
  }
  return reply(200, { ok: true, invoice: invoiceFromRow(data as Row) });
}
