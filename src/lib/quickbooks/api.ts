import { apiBaseUrl, refreshAccessToken } from "@/lib/quickbooks/oauth";
import {
  mapQbCustomer,
  mapQbInvoice,
  mapQbPayments,
  type QbPaymentMethod,
} from "@/lib/quickbooks/map";
import { demoQuickBooksPull } from "@/lib/quickbooks/demo";
import type {
  QuickBooksSyncPayload,
  QuickBooksTokenBundle,
} from "@/lib/quickbooks/types";
import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";

const MINOR_VERSION = "75";
/** QBO query API caps a page at 1000 rows. */
const PAGE_SIZE = 1000;
/** Safety cap per entity per manual sync (v1: not a full history import). */
const MAX_ROWS_PER_ENTITY = 5000;

export class QuickBooksAuthError extends Error {
  readonly code = "reauth_required";
}

async function qbQuery<T>(
  bundle: QuickBooksTokenBundle,
  sql: string,
): Promise<T[]> {
  const base = apiBaseUrl(bundle.environment);
  const url = new URL(
    `${base}/v3/company/${encodeURIComponent(bundle.realmId)}/query`,
  );
  url.searchParams.set("query", sql);
  url.searchParams.set("minorversion", MINOR_VERSION);

  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${bundle.accessToken}`,
    },
  });

  const json = (await res.json().catch(() => ({}))) as {
    QueryResponse?: Record<string, T[] | undefined>;
    Fault?: { Error?: Array<{ Message?: string; Detail?: string }> };
  };

  if (!res.ok) {
    const fault = json.Fault?.Error?.[0];
    if (res.status === 401 || res.status === 403) {
      throw new QuickBooksAuthError(
        `QuickBooks rejected the token (${res.status}). Check that INTUIT_ENVIRONMENT matches the key pair and company (sandbox vs production), or reconnect.`,
      );
    }
    throw new Error(
      fault?.Detail || fault?.Message || `QuickBooks query failed (${res.status})`,
    );
  }

  const response = json.QueryResponse || {};
  for (const value of Object.values(response)) {
    if (Array.isArray(value)) return value;
  }
  return [];
}

export async function fetchCompanyName(
  bundle: QuickBooksTokenBundle,
): Promise<string | null> {
  // Dedicated read endpoint; `select CompanyName from CompanyInfo`
  // (column projection) came back empty against live sandbox.
  try {
    const base = apiBaseUrl(bundle.environment);
    const realm = encodeURIComponent(bundle.realmId);
    const url = new URL(`${base}/v3/company/${realm}/companyinfo/${realm}`);
    url.searchParams.set("minorversion", MINOR_VERSION);
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${bundle.accessToken}`,
      },
    });
    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        CompanyInfo?: { CompanyName?: string; LegalName?: string };
      };
      const name =
        json.CompanyInfo?.CompanyName?.trim() ||
        json.CompanyInfo?.LegalName?.trim();
      if (name) return name;
    }
  } catch {
    // fall through to query
  }
  try {
    const rows = await qbQuery<{ CompanyName?: string }>(
      bundle,
      "select * from CompanyInfo",
    );
    return rows[0]?.CompanyName?.trim() || null;
  } catch {
    return null;
  }
}

async function qbQueryAll<T>(
  bundle: QuickBooksTokenBundle,
  entity: "Customer" | "Invoice" | "Payment" | "PaymentMethod",
): Promise<T[]> {
  const rows: T[] = [];
  for (let start = 1; rows.length < MAX_ROWS_PER_ENTITY; start += PAGE_SIZE) {
    const page = await qbQuery<T>(
      bundle,
      `select * from ${entity} startposition ${start} maxresults ${PAGE_SIZE}`,
    );
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows.slice(0, MAX_ROWS_PER_ENTITY);
}

/** Refresh when the access token is within 5 minutes of expiry (or `force`). */
export async function ensureFreshTokens(
  bundle: QuickBooksTokenBundle,
  options: { force?: boolean } = {},
): Promise<QuickBooksTokenBundle> {
  if (bundle.mode === "demo") return bundle;
  if (!options.force && bundle.accessTokenExpiresAt > Date.now() + 5 * 60_000) {
    return bundle;
  }
  if (
    bundle.refreshTokenExpiresAt !== null &&
    bundle.refreshTokenExpiresAt <= Date.now()
  ) {
    throw new QuickBooksAuthError(
      "QuickBooks refresh token expired — disconnect and reconnect.",
    );
  }
  try {
    return await refreshAccessToken(bundle);
  } catch (err) {
    throw new QuickBooksAuthError(
      `QuickBooks token refresh failed: ${err instanceof Error ? err.message : "unknown error"}. Reconnect QuickBooks.`,
    );
  }
}

export async function pullQuickBooksData(
  bundle: QuickBooksTokenBundle,
): Promise<Omit<QuickBooksSyncPayload, "ok">> {
  if (bundle.mode === "demo") {
    const demo = demoQuickBooksPull();
    return {
      mode: "demo",
      companyName: bundle.companyName,
      realmId: bundle.realmId,
      customers: demo.customers,
      invoices: demo.invoices,
      payments: [],
      paymentsComplete: false,
      syncedAt: new Date().toISOString(),
    };
  }

  const customerRows = await qbQueryAll<Record<string, unknown>>(
    bundle,
    "Customer",
  );
  const invoiceRows = await qbQueryAll<Record<string, unknown>>(
    bundle,
    "Invoice",
  );

  const paymentRows = await qbQueryAll<Record<string, unknown>>(
    bundle,
    "Payment",
  );
  const methodRows = await qbQueryAll<QbPaymentMethod>(bundle, "PaymentMethod");
  const methods = new Map(
    methodRows
      .filter((row) => row.Id)
      .map((row) => [row.Id as string, row] as const),
  );

  const customers = customerRows
    .map((row) => mapQbCustomer(row))
    .filter((row): row is Customer => Boolean(row));

  const invoices = invoiceRows
    .map((row) => mapQbInvoice(row))
    .filter((row): row is Invoice => Boolean(row));

  return {
    mode: "live",
    companyName: bundle.companyName,
    realmId: bundle.realmId,
    customers,
    invoices,
    payments: paymentRows.flatMap((row) => mapQbPayments(row, methods)),
    // Below the cap we saw every payment, so missing ones were deleted in QBO.
    paymentsComplete: paymentRows.length < MAX_ROWS_PER_ENTITY,
    syncedAt: new Date().toISOString(),
  };
}
