import { NextResponse, type NextRequest } from "next/server";
import { QuickBooksAuthError } from "@/lib/quickbooks/api";
import { scopeErrorJson, scopeForRequest } from "@/lib/quickbooks/request";
import { runQuickBooksSync } from "@/lib/quickbooks/run-sync";

/**
 * Manual "Sync now". QBO → Jobsflow pull of Customers, Invoices and Payments.
 * Signed in to an org, the server writes it (as the office user, so RLS
 * applies) and the browser just reloads; the scheduled sync runs the same
 * code (see ../cron). Local demo (no Supabase) returns the records for the
 * browser to apply.
 *
 * `?forceRefresh=1` forces an access-token refresh first (smoke-test hook for
 * the expiry path).
 */
export async function POST(request: NextRequest) {
  const resolved = await scopeForRequest(request);
  if (!resolved.ok) return scopeErrorJson(resolved);
  const { scope } = resolved;

  try {
    const run = await runQuickBooksSync(scope, {
      forceRefresh: request.nextUrl.searchParams.get("forceRefresh") === "1",
    });
    if (!run) {
      return NextResponse.json(
        { ok: false, error: "QuickBooks is not connected", code: "not_connected" },
        { status: 400 },
      );
    }
    const { payload, bundle, tokenRefreshed, imported } = run;
    return NextResponse.json({
      ok: true,
      mode: payload.mode,
      companyName: bundle.companyName,
      realmId: payload.realmId,
      syncedAt: payload.syncedAt,
      // Already written on the server for an org; only local mode applies these.
      customers: imported ? [] : payload.customers,
      invoices: imported ? [] : payload.invoices,
      imported,
      counts: {
        customers: payload.customers.length,
        invoices: payload.invoices.length,
        payments: payload.payments.length,
      },
      tokenRefreshed,
      connectedAt: bundle.connectedAt,
      environment: bundle.environment,
    });
  } catch (err) {
    const reauth = err instanceof QuickBooksAuthError;
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Sync failed",
        code: reauth ? "reauth_required" : "sync_failed",
      },
      { status: reauth ? 401 : 502 },
    );
  }
}
