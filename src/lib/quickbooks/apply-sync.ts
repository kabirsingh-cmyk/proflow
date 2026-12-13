"use client";

import { upsertCustomer, type Customer } from "@/lib/customers";
import { upsertInvoice, type Invoice } from "@/lib/invoices";
import { getSettingsSnapshot, saveSettings } from "@/lib/settings";
import { writeClientQuickBooksMeta } from "@/lib/quickbooks/client-meta";
import type { QuickBooksMode } from "@/lib/quickbooks/types";

/**
 * Local demo only (no Supabase): apply a sync in the browser. Signed in to an
 * org, the server writes the sync itself (see run-sync.ts).
 */
export function applyQuickBooksSync(input: {
  mode: QuickBooksMode;
  companyName: string | null;
  realmId: string;
  customers: Customer[];
  invoices: Invoice[];
  syncedAt: string;
  connectedAt?: string | null;
  environment?: "sandbox" | "production" | null;
}): { customers: number; invoices: number } {
  for (const customer of input.customers) {
    upsertCustomer(customer);
  }
  for (const invoice of input.invoices) {
    upsertInvoice(invoice);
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
  };
}
