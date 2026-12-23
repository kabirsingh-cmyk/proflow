import { NextResponse } from "next/server";
import { requestOrgSync, syncOrgQuickBooks } from "@/lib/quickbooks/org-sync";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

export type InvoicePaymentsQuickBooksResponse = {
  ok: boolean;
  /** Nothing was waiting, or another sync for the org is running and will send it. */
  skipped?: "nothing_queued" | "already_syncing";
  error?: string;
};

function reply(status: number, body: InvoicePaymentsQuickBooksResponse) {
  return NextResponse.json(body, { status });
}

/**
 * Send this invoice's recorded / edited / deleted payments to QuickBooks now,
 * instead of at the next webhook or 15-minute sync. Office+ only. The browser
 * calls it after a payment write; `{ "retryPaymentId": "pay_…" }` re-queues a
 * payment QuickBooks refused.
 *
 * Runs the org's whole sync (push, then pull) under the per-org lock, so a
 * payment push can never interleave with a pull. If a sync is already
 * running it is asked to go round again and picks the payment up.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) return reply(503, { ok: false, error: "Sign in to a workspace first" });
  const { id } = await context.params;
  let retryPaymentId: string | null = null;
  try {
    const body = (await readJsonBody(request)) as { retryPaymentId?: unknown };
    if (typeof body.retryPaymentId === "string") retryPaymentId = body.retryPaymentId;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    // No body.
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) return reply(401, { ok: false, error: "Sign in first" });

  // RLS limits this to invoices in the user's own orgs.
  const { data: row, error } = await sb
    .from("invoices")
    .select("organization_id")
    .eq("id", id)
    .maybeSingle();
  if (error) return reply(500, { ok: false, error: error.message });
  if (!row) return reply(404, { ok: false, error: "Invoice not found" });
  const orgId = String((row as Record<string, unknown>).organization_id);

  const { data: allowed } = await sb.rpc("current_user_is_office_or_above", { p_org: orgId });
  if (allowed !== true) {
    return reply(403, { ok: false, error: "Only owners, admins, or office can send payments to QuickBooks" });
  }

  const admin = createAdminClient();
  if (!admin) return reply(500, { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" });

  if (retryPaymentId) {
    await admin
      .from("payments")
      .update({ qbo_push_state: "pending", qbo_push_error: null })
      .eq("id", retryPaymentId)
      .eq("invoice_id", id)
      .eq("organization_id", orgId)
      .eq("qbo_push_state", "failed");
  }

  // Skip the full sync when this org has nothing waiting.
  const [queued, deletes] = await Promise.all([
    admin
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("qbo_push_state", ["pending", "pushing"]),
    admin
      .from("quickbooks_payment_deletes")
      .select("payment_id", { count: "exact", head: true })
      .eq("organization_id", orgId),
  ]);
  if ((queued.count ?? 0) === 0 && (deletes.count ?? 0) === 0) {
    return reply(200, { ok: true, skipped: "nothing_queued" });
  }

  await requestOrgSync(admin, orgId);
  const result = await syncOrgQuickBooks(admin, orgId);
  if (!result.ok) {
    return reply(502, { ok: false, error: typeof result.error === "string" ? result.error : "Sync failed" });
  }
  return reply(200, { ok: true, ...(result.skipped === "already_syncing" ? { skipped: "already_syncing" } : {}) });
}
