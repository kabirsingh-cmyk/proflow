import type { SupabaseClient } from "@supabase/supabase-js";
import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";
import type { QuickBooksImportedPayment } from "@/lib/quickbooks/map";
import {
  customerToRow,
  invoiceToRow,
  noteToRow,
  siteToRow,
} from "@/lib/workspace/mappers";

/**
 * Write one QuickBooks pull into an org's tables, from the server — used by
 * "Sync now" (the office user's own client, so RLS applies) and by the
 * scheduled sync (service role).
 *
 * New QuickBooks customers and invoices are inserted whole. Existing ones get
 * only the fields QuickBooks owns, and only when they changed, so what JobsFlow
 * keeps on them (portal sign-in, labor rate, linked job, internal notes,
 * activity, sends) survives every sync and unchanged rows don't churn.
 * Payments then go through quickbooks_sync_payments.
 */

export type QuickBooksImportResult = {
  customersAdded: number;
  customersUpdated: number;
  invoicesAdded: number;
  invoicesUpdated: number;
  invoicesSkipped: number;
  paymentsAdded: number;
  paymentsChanged: number;
  paymentsRemoved: number;
  paymentsSkipped: number;
};

type Row = Record<string, unknown>;

const CUSTOMER_FIELDS = [
  "company_name",
  "customer_type",
  "first_name",
  "last_name",
  "phone",
  "email",
  "archived",
] as const;

const SITE_ADDRESS_FIELDS = [
  "name",
  "line1",
  "line2",
  "city",
  "state",
  "zip",
  "country",
] as const;

const INVOICE_FIELDS = [
  "number",
  "customer_id",
  "site_id",
  "status",
  "issue_date",
  "due_date",
  "line_items",
  "tax_rate_bps",
  "memo",
  "paid_at",
] as const;

const TIMESTAMP_FIELDS = new Set(["paid_at"]);

/** JSON with object keys sorted (jsonb comes back key-sorted). */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

function sameValue(field: string, a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == null && b == null;
  if (TIMESTAMP_FIELDS.has(field)) {
    return new Date(String(a)).getTime() === new Date(String(b)).getTime();
  }
  if (typeof a === "object" || typeof b === "object") return stable(a) === stable(b);
  return String(a) === String(b);
}

/** The fields in `next` that differ from `current`, or null if none. */
function changes(
  fields: readonly string[],
  current: Row,
  next: Row,
): Row | null {
  const out: Row = {};
  for (const field of fields) {
    if (!sameValue(field, current[field], next[field])) out[field] = next[field];
  }
  return Object.keys(out).length ? out : null;
}

async function loadRows(
  sb: SupabaseClient,
  table: string,
  columns: string,
  orgId: string,
  ids: string[],
): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb
      .from(table)
      .select(columns)
      .eq("organization_id", orgId)
      .in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`${table} read failed: ${error.message}`);
    for (const row of (data ?? []) as unknown as Row[]) out.set(String(row.id), row);
  }
  return out;
}

async function inChunks<T>(items: T[], run: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += 10) {
    await Promise.all(items.slice(i, i + 10).map(run));
  }
}

async function insertRows(sb: SupabaseClient, table: string, rows: Row[]) {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from(table).insert(rows.slice(i, i + 200));
    if (error) throw new Error(`${table} insert failed: ${error.message}`);
  }
}

async function updateRow(
  sb: SupabaseClient,
  table: string,
  orgId: string,
  id: string,
  patch: Row,
) {
  const { error } = await sb
    .from(table)
    .update(patch)
    .eq("organization_id", orgId)
    .eq("id", id);
  if (error) throw new Error(`${table} ${id} update failed: ${error.message}`);
}

export async function importQuickBooksForOrg(
  sb: SupabaseClient,
  orgId: string,
  pull: {
    customers: Customer[];
    invoices: Invoice[];
    payments: QuickBooksImportedPayment[];
    paymentsComplete: boolean;
  },
): Promise<QuickBooksImportResult> {
  const result: QuickBooksImportResult = {
    customersAdded: 0,
    customersUpdated: 0,
    invoicesAdded: 0,
    invoicesUpdated: 0,
    invoicesSkipped: 0,
    paymentsAdded: 0,
    paymentsChanged: 0,
    paymentsRemoved: 0,
    paymentsSkipped: 0,
  };

  // Customers (and their QuickBooks site + note).
  const existingCustomers = await loadRows(
    sb,
    "customers",
    ["id", ...CUSTOMER_FIELDS].join(","),
    orgId,
    pull.customers.map((c) => c.id),
  );
  const newCustomers = pull.customers.filter((c) => !existingCustomers.has(c.id));
  await insertRows(sb, "customers", newCustomers.map((c) => customerToRow(c, orgId)));
  await insertRows(
    sb,
    "sites",
    newCustomers.flatMap((c) => c.sites.map((site, i) => siteToRow(site, c.id, orgId, i))),
  );
  await insertRows(
    sb,
    "customer_notes",
    newCustomers.flatMap((c) => c.notes.map((note) => noteToRow(note, c.id, orgId))),
  );
  result.customersAdded = newCustomers.length;

  const oldCustomers = pull.customers.filter((c) => existingCustomers.has(c.id));
  const qbSiteIds = oldCustomers.flatMap((c) => c.sites.map((s) => s.id));
  const existingSites = await loadRows(
    sb,
    "sites",
    ["id", ...SITE_ADDRESS_FIELDS].join(","),
    orgId,
    qbSiteIds,
  );
  await inChunks(oldCustomers, async (customer) => {
    const patch = changes(
      CUSTOMER_FIELDS,
      existingCustomers.get(customer.id)!,
      customerToRow(customer, orgId),
    );
    if (patch) {
      await updateRow(sb, "customers", orgId, customer.id, {
        ...patch,
        updated_at: new Date().toISOString(),
      });
      result.customersUpdated += 1;
    }
    for (const [index, site] of customer.sites.entries()) {
      const current = existingSites.get(site.id);
      const next = siteToRow(site, customer.id, orgId, index);
      if (!current) {
        await insertRows(sb, "sites", [next]);
        continue;
      }
      const sitePatch = changes(SITE_ADDRESS_FIELDS, current, next);
      // A moved address makes the old map pin wrong: geocode again later.
      if (sitePatch) {
        await updateRow(sb, "sites", orgId, site.id, {
          ...sitePatch,
          lat: null,
          lng: null,
          place_id: null,
          updated_at: new Date().toISOString(),
        });
      }
    }
  });

  // Invoices. Skip any whose customer isn't here (e.g. past the pull's cap).
  const knownCustomers = await loadRows(
    sb,
    "customers",
    "id",
    orgId,
    [...new Set(pull.invoices.map((inv) => inv.customerId))],
  );
  const invoices = pull.invoices.filter((inv) => knownCustomers.has(inv.customerId));
  result.invoicesSkipped = pull.invoices.length - invoices.length;

  const existingInvoices = await loadRows(
    sb,
    "invoices",
    ["id", ...INVOICE_FIELDS].join(","),
    orgId,
    invoices.map((inv) => inv.id),
  );
  const newInvoices = invoices.filter((inv) => !existingInvoices.has(inv.id));
  await insertRows(sb, "invoices", newInvoices.map((inv) => invoiceToRow(inv, orgId)));
  result.invoicesAdded = newInvoices.length;

  await inChunks(
    invoices.filter((inv) => existingInvoices.has(inv.id)),
    async (invoice) => {
      const current = existingInvoices.get(invoice.id)!;
      const next = invoiceToRow(invoice, orgId);
      // QuickBooks can't see sends made from JobsFlow: don't turn an invoice
      // the office already sent back into a draft.
      if (next.status === "draft" && (current.status === "sent" || current.status === "overdue")) {
        next.status = current.status;
      }
      const patch = changes(INVOICE_FIELDS, current, next);
      if (!patch) return;
      await updateRow(sb, "invoices", orgId, invoice.id, {
        ...patch,
        updated_at: new Date().toISOString(),
      });
      result.invoicesUpdated += 1;
    },
  );

  // Payments.
  const { data, error } = await sb.rpc("quickbooks_sync_payments", {
    p_org: orgId,
    p_payments: pull.payments,
    p_complete: pull.paymentsComplete,
  });
  if (error) throw new Error(`QuickBooks payments sync failed: ${error.message}`);
  const counts = (data ?? {}) as Record<string, number>;
  result.paymentsAdded = counts.added ?? 0;
  result.paymentsChanged = counts.changed ?? 0;
  result.paymentsRemoved = counts.removed ?? 0;
  result.paymentsSkipped = counts.skipped ?? 0;

  return result;
}
