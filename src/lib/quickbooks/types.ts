import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";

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
  syncedAt: string;
};

export type QuickBooksSyncError = {
  ok: false;
  error: string;
  code?: string;
};
