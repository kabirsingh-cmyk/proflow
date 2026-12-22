import { NextResponse } from "next/server";
import { pushInvoiceToQuickBooks, type QuickBooksPushResult } from "@/lib/quickbooks/push";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

export type InvoiceQuickBooksResponse = Pick<QuickBooksPushResult, "outcome" | "message" | "invoice"> & {
  ok: boolean;
};

function reply(status: number, body: InvoiceQuickBooksResponse) {
  return NextResponse.json(body, { status });
}

/**
 * Send an invoice (again) to QuickBooks. Office+ only.
 * - after an edit to a pushed invoice (the browser calls this when its save
 *   left the invoice pending)
 * - Retry (`{ "retry": true }`): also sends JobsFlow's version over a copy
 *   that was changed in QuickBooks
 * The scheduled sync pushes anything still pending as a backstop.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, { ok: false, outcome: "skipped", message: "Sign in to a workspace first", invoice: null });
  }
  const { id } = await context.params;
  let retry = false;
  try {
    retry = ((await readJsonBody(request)) as { retry?: unknown }).retry === true;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    // No body → not a retry.
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return reply(401, { ok: false, outcome: "skipped", message: "Sign in first", invoice: null });
  }

  // RLS limits this to invoices in the user's own orgs.
  const { data: row, error } = await sb
    .from("invoices")
    .select("organization_id")
    .eq("id", id)
    .maybeSingle();
  if (error) return reply(500, { ok: false, outcome: "failed", message: error.message, invoice: null });
  if (!row) return reply(404, { ok: false, outcome: "skipped", message: "Invoice not found", invoice: null });
  const orgId = String((row as Record<string, unknown>).organization_id);

  const { data: allowed } = await sb.rpc("current_user_is_office_or_above", { p_org: orgId });
  if (allowed !== true) {
    return reply(403, {
      ok: false,
      outcome: "skipped",
      message: "Only owners, admins, or office can send invoices to QuickBooks",
      invoice: null,
    });
  }

  try {
    const result = await pushInvoiceToQuickBooks(sb, orgId, id, { overwrite: retry });
    return reply(200, {
      ok: result.outcome === "synced" || result.outcome === "pending",
      ...result,
    });
  } catch (err) {
    return reply(500, {
      ok: false,
      outcome: "failed",
      message: err instanceof Error ? err.message : "Push to QuickBooks failed",
      invoice: null,
    });
  }
}
