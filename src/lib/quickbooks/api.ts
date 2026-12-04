import { apiBaseUrl, refreshAccessToken } from "@/lib/quickbooks/oauth";
import { mapQbCustomer, mapQbInvoice } from "@/lib/quickbooks/map";
import { demoQuickBooksPull } from "@/lib/quickbooks/demo";
import type {
  QuickBooksSyncPayload,
  QuickBooksTokenBundle,
} from "@/lib/quickbooks/types";
import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";

const MINOR_VERSION = "75";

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
  try {
    const rows = await qbQuery<{ CompanyName?: string }>(
      bundle,
      "select CompanyName from CompanyInfo",
    );
    return rows[0]?.CompanyName?.trim() || null;
  } catch {
    return null;
  }
}

export async function ensureFreshTokens(
  bundle: QuickBooksTokenBundle,
): Promise<QuickBooksTokenBundle> {
  if (bundle.mode === "demo") return bundle;
  if (bundle.accessTokenExpiresAt > Date.now() + 60_000) return bundle;
  return refreshAccessToken(bundle);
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
      syncedAt: new Date().toISOString(),
    };
  }

  const customerRows = await qbQuery<Record<string, unknown>>(
    bundle,
    "select * from Customer maxresults 100",
  );
  const invoiceRows = await qbQuery<Record<string, unknown>>(
    bundle,
    "select * from Invoice maxresults 100",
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
    syncedAt: new Date().toISOString(),
  };
}
