import type { SupabaseClient } from "@supabase/supabase-js";
import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";
import {
  scopeQuickBooksId,
  type QuickBooksImportedPayment,
} from "@/lib/quickbooks/map";
import { invoiceIdFromPrivateNote } from "@/lib/quickbooks/invoice-body";
import {
  customerStaffToRow,
  customerToRow,
  invoiceStaffToRow,
  invoiceTableRow,
  invoiceToRow,
  noteToRow,
  siteStaffToRow,
  siteToRow,
} from "@/lib/workspace/mappers";
import { updateStaffRows } from "@/lib/workspace/staff-rows";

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
  "tax_cents",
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

/**
 * Customers and invoices JobsFlow pushed to QuickBooks come back in every
 * pull, under the ids the pull gives QuickBooks records (qb-cus-…, qb-inv-…).
 * Map those ids to the JobsFlow records they are copies of.
 */
async function loadPushLinks(
  sb: SupabaseClient,
  orgId: string,
  idKey: string | null,
): Promise<{ customers: Map<string, string>; invoices: Map<string, string> }> {
  const [customerRes, invoiceRes] = await Promise.all([
    sb
      .from("customers")
      .select("id,qbo_customer_id")
      .eq("organization_id", orgId)
      .not("qbo_customer_id", "is", null),
    sb
      .from("invoices")
      .select("id,qbo_invoice_id")
      .eq("organization_id", orgId)
      .not("qbo_invoice_id", "is", null),
  ]);
  if (customerRes.error) throw new Error(`customers read failed: ${customerRes.error.message}`);
  if (invoiceRes.error) throw new Error(`invoices read failed: ${invoiceRes.error.message}`);
  const customers = new Map<string, string>();
  for (const row of (customerRes.data ?? []) as Row[]) {
    customers.set(scopeQuickBooksId(`qb-cus-${row.qbo_customer_id}`, idKey), String(row.id));
  }
  const invoices = new Map<string, string>();
  for (const row of (invoiceRes.data ?? []) as Row[]) {
    invoices.set(scopeQuickBooksId(`qb-inv-${row.qbo_invoice_id}`, idKey), String(row.id));
  }
  return { customers, invoices };
}

export async function importQuickBooksForOrg(
  sb: SupabaseClient,
  orgId: string,
  pulled: {
    customers: Customer[];
    invoices: Invoice[];
    payments: QuickBooksImportedPayment[];
    paymentsComplete: boolean;
    pulledAt?: string | null;
  },
  idKey: string | null,
): Promise<QuickBooksImportResult> {
  // Copies of what JobsFlow pushed are not imported again: a pushed invoice
  // is dropped and its payments go on the JobsFlow invoice; a customer made
  // here isn't added a second time, and QuickBooks invoices for it attach to
  // the JobsFlow customer.
  const links = await loadPushLinks(sb, orgId, idKey);
  const pull = {
    ...pulled,
    customers: pulled.customers.filter((c) => !links.customers.has(c.id)),
    invoices: pulled.invoices
      .filter((inv) => !links.invoices.has(inv.id))
      .map((inv) => {
        const customerId = links.customers.get(inv.customerId);
        return customerId ? { ...inv, customerId, siteId: null } : inv;
      }),
    payments: pulled.payments.map((payment) => {
      const invoiceId = links.invoices.get(payment.invoiceId);
      return invoiceId ? { ...payment, invoiceId } : payment;
    }),
  };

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
  await updateStaffRows(
    sb,
    "customer_staff",
    "customer_id",
    orgId,
    newCustomers.map((c) => customerStaffToRow(c, orgId)),
  );
  const newSites = newCustomers.flatMap((c) =>
    c.sites.map((site, i) => ({ site, row: siteToRow(site, c.id, orgId, i) })),
  );
  await insertRows(
    sb,
    "sites",
    newSites.map((item) => item.row),
  );
  await updateStaffRows(
    sb,
    "site_staff",
    "site_id",
    orgId,
    newSites.map((item) => siteStaffToRow(item.site, orgId)),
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
        await updateStaffRows(sb, "site_staff", "site_id", orgId, [
          siteStaffToRow(site, orgId),
        ]);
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
  const namedIds = [
    ...new Set(
      pull.invoices
        .map((inv) => invoiceIdFromPrivateNote(inv.notes))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const namedInvoices = await loadRows(sb, "invoices", "id,qbo_invoice_id", orgId, namedIds);
  const invoices = pull.invoices.filter((inv) => {
    if (!knownCustomers.has(inv.customerId)) return false;
    const named = invoiceIdFromPrivateNote(inv.notes);
    const local = named ? namedInvoices.get(named) : undefined;
    return !(local && local.qbo_invoice_id == null);
  });
  result.invoicesSkipped = pull.invoices.length - invoices.length;

  const existingInvoices = await loadRows(
    sb,
    "invoices",
    ["id", ...INVOICE_FIELDS].join(","),
    orgId,
    invoices.map((inv) => inv.id),
  );
  const newInvoices = invoices.filter((inv) => !existingInvoices.has(inv.id));
  await insertRows(sb, "invoices", newInvoices.map((inv) => invoiceTableRow(inv, orgId)));
  await updateStaffRows(
    sb,
    "invoice_staff",
    "invoice_id",
    orgId,
    newInvoices.map((inv) => invoiceStaffToRow(inv, orgId)),
  );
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
  const invoiceIds: string[] = [];
  for (const inv of pulled.invoices) {
    const jobsflowId = links.invoices.get(inv.id);
    if (jobsflowId && invoiceIdFromPrivateNote(inv.notes) === jobsflowId) {
      invoiceIds.push(jobsflowId);
    }
  }
  const { data, error } = await sb.rpc("quickbooks_sync_payments", {
    p_org: orgId,
    p_payments: pull.payments,
    p_complete: pull.paymentsComplete,
    p_pulled_at: pulled.pulledAt ?? null,
    p_invoice_ids: invoiceIds,
  });
  if (error) throw new Error(`QuickBooks payments sync failed: ${error.message}`);
  const counts = (data ?? {}) as Record<string, number>;
  result.paymentsAdded = counts.added ?? 0;
  result.paymentsChanged = counts.changed ?? 0;
  result.paymentsRemoved = counts.removed ?? 0;
  result.paymentsSkipped = counts.skipped ?? 0;

  return result;
}
