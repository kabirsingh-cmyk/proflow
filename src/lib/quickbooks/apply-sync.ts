"use client";

import { upsertCustomer, type Customer } from "@/lib/customers";
import { upsertInvoice, type Invoice } from "@/lib/invoices";
import { getSettingsSnapshot, saveSettings } from "@/lib/settings";
import { writeClientQuickBooksMeta } from "@/lib/quickbooks/client-meta";
import type { QuickBooksImportedPayment } from "@/lib/quickbooks/map";
import type { QuickBooksMode } from "@/lib/quickbooks/types";
import {
  getWorkspaceState,
  workspaceSavesSettled,
  workspaceSyncQuickBooksPayments,
} from "@/lib/workspace/store";

/**
 * Apply a sync. Signed in to a shop, each step waits for the one before to
 * reach the database: invoices need their customers, payments their invoices.
 */
export async function applyQuickBooksSync(input: {
  mode: QuickBooksMode;
  companyName: string | null;
  realmId: string;
  customers: Customer[];
  invoices: Invoice[];
  payments: QuickBooksImportedPayment[];
  paymentsComplete: boolean;
  syncedAt: string;
  connectedAt?: string | null;
  environment?: "sandbox" | "production" | null;
}): Promise<{
  customers: number;
  invoices: number;
  payments: number;
  paymentsError: string | null;
}> {
  for (const customer of input.customers) {
    upsertCustomer(customer);
  }
  await workspaceSavesSettled();
  for (const invoice of input.invoices) {
    upsertInvoice(invoice);
  }
  await workspaceSavesSettled();

  let payments = 0;
  let paymentsError: string | null = null;
  if (getWorkspaceState().orgId) {
    const result = await workspaceSyncQuickBooksPayments(
      input.payments,
      input.paymentsComplete,
    );
    if (result.ok) payments = input.payments.length - result.skipped;
    else paymentsError = result.reason;
  }

  const maxNumber = input.invoices.reduce(
    (max, invoice) => Math.max(max, invoice.number || 0),
    0,
  );
  const settings = getSettingsSnapshot();
  if (maxNumber >= settings.nextInvoiceNumber) {
    saveSettings({ nextInvoiceNumber: maxNumber + 1 });
  }

  writeClientQuickBooksMeta({
    connected: true,
    mode: input.mode,
    realmId: input.realmId,
    companyName: input.companyName,
    environment: input.environment ?? (input.mode === "demo" ? "sandbox" : null),
    connectedAt: input.connectedAt ?? input.syncedAt,
    lastSyncAt: input.syncedAt,
    lastSyncCustomers: input.customers.length,
    lastSyncInvoices: input.invoices.length,
  });

  return {
    customers: input.customers.length,
    invoices: input.invoices.length,
    payments,
    paymentsError,
  };
}
