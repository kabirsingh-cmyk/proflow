import {
  ensureFreshTokens,
  fetchCompanyName,
  pullQuickBooksData,
} from "@/lib/quickbooks/api";
import {
  readConnection,
  recordSync,
  writeConnection,
  type QuickBooksScope,
} from "@/lib/quickbooks/connection";
import { scopeQuickBooksRecords } from "@/lib/quickbooks/map";
import {
  importQuickBooksForOrg,
  type QuickBooksImportResult,
} from "@/lib/quickbooks/server-import";
import type { QuickBooksSyncPayload, QuickBooksTokenBundle } from "@/lib/quickbooks/types";

export type QuickBooksRunResult = {
  payload: Omit<QuickBooksSyncPayload, "ok">;
  bundle: QuickBooksTokenBundle;
  tokenRefreshed: boolean;
  /** Set when the pull was written to the org's tables on the server. */
  imported: QuickBooksImportResult | null;
};

/**
 * One QuickBooks sync: refresh tokens, pull, and — for an org — write it to
 * the database here. A local (no Supabase) scope gets the records back for
 * the browser to apply. Throws QuickBooksAuthError when the org must
 * reconnect. Returns null when QuickBooks isn't connected.
 */
export async function runQuickBooksSync(
  scope: QuickBooksScope,
  options: { forceRefresh?: boolean } = {},
): Promise<QuickBooksRunResult | null> {
  const existing = await readConnection(scope).catch(() => null);
  if (!existing) return null;

  let fresh = await ensureFreshTokens(existing.bundle, { force: options.forceRefresh });
  let changed = fresh !== existing.bundle;
  const tokenRefreshed = changed;
  if (fresh.mode === "live" && !fresh.companyName) {
    const companyName = await fetchCompanyName(fresh);
    if (companyName) {
      fresh = { ...fresh, companyName };
      changed = true;
    }
  }
  if (changed) await writeConnection(scope, fresh);

  const pulledAt = new Date().toISOString();
  const pulled = await pullQuickBooksData(fresh);
  const scoped = scopeQuickBooksRecords(
    {
      customers: pulled.customers,
      invoices: pulled.invoices,
      payments: pulled.payments,
    },
    scope.idKey,
  );
  const payload = { ...pulled, ...scoped };

  const imported =
    scope.kind === "org"
      ? await importQuickBooksForOrg(scope.sb, scope.orgId, {
          ...scoped,
          paymentsComplete: pulled.paymentsComplete,
          pulledAt,
        }, scope.idKey)
      : null;

  await recordSync(scope, {
    lastSyncAt: payload.syncedAt,
    lastSyncCustomers: scoped.customers.length,
    lastSyncInvoices: scoped.invoices.length,
  });

  return { payload, bundle: fresh, tokenRefreshed, imported };
}
