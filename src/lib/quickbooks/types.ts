import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";
import type { QuickBooksImportedPayment } from "@/lib/quickbooks/map";

export type QuickBooksMode = "demo" | "live";

export type QuickBooksConnectionMeta = {
  connected: boolean;
  mode: QuickBooksMode | null;
  realmId: string | null;
  companyName: string | null;
  environment: "sandbox" | "production" | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastSyncCustomers: number;
  lastSyncInvoices: number;
  configured: boolean;
  missingEnv: string[];
  /** INTUIT_ENVIRONMENT this deployment would use for a new live connect. */
  configuredEnvironment?: "sandbox" | "production" | null;
  /** Where tokens live for this request: org row (prod) or local cookie (dev). */
  storage?: "organization" | "browser_cookie" | null;
};

export type QuickBooksTokenBundle = {
  mode: QuickBooksMode;
  realmId: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  refreshTokenExpiresAt: number | null;
  companyName: string | null;
  environment: "sandbox" | "production";
  connectedAt: string;
};

export type QuickBooksSyncPayload = {
  ok: true;
  mode: QuickBooksMode;
  companyName: string | null;
  realmId: string;
  customers: Customer[];
  invoices: Invoice[];
  payments: QuickBooksImportedPayment[];
  /** Every QuickBooks payment was read (not cut off by the row cap). */
  paymentsComplete: boolean;
  syncedAt: string;
};

export type QuickBooksSyncError = {
  ok: false;
  error: string;
  code?: string;
};
