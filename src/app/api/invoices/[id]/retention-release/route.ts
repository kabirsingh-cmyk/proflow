import { NextResponse } from "next/server";
import { invoiceFromRow } from "@/lib/workspace/mappers";
import { requireOfficeForOrg } from "@/lib/credit-memo-office";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { invoiceSaveErrorMessage } from "@/lib/retention";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Row = Record<string, unknown>;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

/** Change a draft release basis or note. The server recalculates the amount. */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, { ok: false, message: "Sign in to a workspace first" });
  }
  const { id } = await context.params;
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return reply(401, { ok: false, message: "Sign in first" });
  }

  const { data: row, error } = await sb
    .from("invoices")
    .select("id, organization_id, is_retention_release, status")
    .eq("id", id)
    .maybeSingle();
  if (error) return reply(500, { ok: false, message: error.message });
  if (!row || (row as Row).is_retention_release !== true) {
    return reply(404, { ok: false, message: "Retention release not found" });
  }

  const gate = await requireOfficeForOrg(
    String((row as Row).organization_id),
    "Sign in to edit a retention release",
    "Only owners, admins, or office can edit a retention release",
  );
  if (!gate.ok) return gate.response;

  let basis = "";
  let bps: number | null = null;
  let cents: number | null = null;
  let note: string | null = null;
  try {
    const body = (await readJsonBody(request)) as {
      basis?: unknown;
      bps?: unknown;
      cents?: unknown;
      note?: unknown;
    };
    basis = typeof body.basis === "string" ? body.basis : "";
    if (body.bps !== undefined && body.bps !== null && body.bps !== "") {
      bps = typeof body.bps === "number" ? body.bps : Number(body.bps);
    }
    if (body.cents !== undefined && body.cents !== null && body.cents !== "") {
      cents = typeof body.cents === "number" ? body.cents : Number(body.cents);
    }
    if (typeof body.note === "string") note = body.note;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return reply(400, { ok: false, message: "Release basis is required" });
  }

  if (basis !== "percent" && basis !== "fixed") {
    return reply(400, { ok: false, message: "Release basis must be percent or fixed" });
  }
  if (basis === "percent" && (!Number.isInteger(bps) || bps! < 1 || bps! > 10000)) {
    return reply(400, { ok: false, message: "Release percent must be between 0.01% and 100%" });
  }
  if (basis === "fixed" && (!Number.isInteger(cents) || cents! <= 0)) {
    return reply(400, { ok: false, message: "Fixed release amount must be greater than zero" });
  }

  const { data, error: saveError } = await gate.sb.rpc("set_retention_release_basis", {
    p_invoice_id: id,
    p_basis: basis,
    p_bps: basis === "percent" ? bps : null,
    p_cents: basis === "fixed" ? cents : null,
    p_note: note,
  });
  if (saveError) {
    const status = saveError.code === "42501" ? 403 : saveError.code === "P0002" ? 404 : 400;
    return reply(status, { ok: false, message: invoiceSaveErrorMessage(saveError.message) });
  }
  if (!data || typeof data !== "object") {
    return reply(500, { ok: false, message: "Retention release wasn't updated" });
  }
  return reply(200, { ok: true, invoice: invoiceFromRow(data as Row) });
}
