import { NextResponse, type NextRequest } from "next/server";
import {
  ensureFreshTokens,
  fetchCompanyName,
  pullQuickBooksData,
  QuickBooksAuthError,
} from "@/lib/quickbooks/api";
import {
  readConnection,
  recordSync,
  writeConnection,
} from "@/lib/quickbooks/connection";
import { scopeQuickBooksRecords } from "@/lib/quickbooks/map";
import { scopeErrorJson, scopeForRequest } from "@/lib/quickbooks/request";

/**
 * Manual "Sync now" — the v1 control plane. QBO → Jobsflow pull of Customers,
 * Invoices and Payments. No Intuit webhooks/CDC in v1.
 *
 * `?forceRefresh=1` forces an access-token refresh first (smoke-test hook for
 * the expiry path).
 */
export async function POST(request: NextRequest) {
  const resolved = await scopeForRequest(request);
  if (!resolved.ok) return scopeErrorJson(resolved);
  const { scope } = resolved;

  const existing = await readConnection(scope).catch(() => null);
  if (!existing) {
    return NextResponse.json(
      { ok: false, error: "QuickBooks is not connected", code: "not_connected" },
      { status: 400 },
    );
  }

  try {
    const force = request.nextUrl.searchParams.get("forceRefresh") === "1";
    let fresh = await ensureFreshTokens(existing.bundle, { force });
    let changed = fresh !== existing.bundle;
    const refreshed = changed;
    if (fresh.mode === "live" && !fresh.companyName) {
      const companyName = await fetchCompanyName(fresh);
      if (companyName) {
        fresh = { ...fresh, companyName };
        changed = true;
      }
    }
    if (changed) await writeConnection(scope, fresh);

    const payload = await pullQuickBooksData(fresh);
    const scoped = scopeQuickBooksRecords(
      {
        customers: payload.customers,
        invoices: payload.invoices,
        payments: payload.payments,
      },
      scope.idKey,
    );

    await recordSync(scope, {
      lastSyncAt: payload.syncedAt,
      lastSyncCustomers: scoped.customers.length,
      lastSyncInvoices: scoped.invoices.length,
    });

    return NextResponse.json({
      ok: true,
      ...payload,
      ...scoped,
      tokenRefreshed: refreshed,
      connectedAt: fresh.connectedAt,
      environment: fresh.environment,
      companyName: fresh.companyName,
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
