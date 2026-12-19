import type { SupabaseClient } from "@supabase/supabase-js";
import type { Customer, Site } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";
import type { Quote } from "@/lib/quotes";
import type { Job } from "@/lib/schedule";
import {
  customerStaffToRow,
  invoiceStaffToRow,
  jobStaffToRow,
  mergeCustomerStaff,
  mergeInvoiceStaff,
  mergeJobStaff,
  mergeQuoteStaff,
  mergeSiteStaff,
  quoteStaffToRow,
  siteStaffToRow,
} from "@/lib/workspace/mappers";

type Row = Record<string, unknown>;

function indexBy(rows: Row[] | null, key: string): Map<string, Row> {
  const map = new Map<string, Row>();
  for (const row of rows ?? []) {
    const id = row[key];
    if (typeof id === "string") map.set(id, row);
  }
  return map;
}

export async function loadStaffMaps(
  sb: SupabaseClient,
  orgId: string,
): Promise<{
  customers: Map<string, Row>;
  sites: Map<string, Row>;
  quotes: Map<string, Row>;
  jobs: Map<string, Row>;
  invoices: Map<string, Row>;
}> {
  const [customers, sites, quotes, jobs, invoices] = await Promise.all([
    sb.from("customer_staff").select("*").eq("organization_id", orgId),
    sb.from("site_staff").select("*").eq("organization_id", orgId),
    sb.from("quote_staff").select("*").eq("organization_id", orgId),
    sb.from("job_staff").select("*").eq("organization_id", orgId),
    sb.from("invoice_staff").select("*").eq("organization_id", orgId),
  ]);
  const firstError =
    customers.error || sites.error || quotes.error || jobs.error || invoices.error;
  if (firstError) throw firstError;
  return {
    customers: indexBy((customers.data ?? []) as Row[], "customer_id"),
    sites: indexBy((sites.data ?? []) as Row[], "site_id"),
    quotes: indexBy((quotes.data ?? []) as Row[], "quote_id"),
    jobs: indexBy((jobs.data ?? []) as Row[], "job_id"),
    invoices: indexBy((invoices.data ?? []) as Row[], "invoice_id"),
  };
}

export async function loadOneStaff(
  sb: SupabaseClient,
  table: "customer_staff" | "site_staff" | "quote_staff" | "job_staff" | "invoice_staff",
  key: string,
  id: string,
  orgId: string,
): Promise<Row | null> {
  const { data, error } = await sb
    .from(table)
    .select("*")
    .eq(key, id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  return (data as Row | null) ?? null;
}

// Parent inserts create the staff row (AFTER INSERT triggers). Saves update
// that row. An upsert checks the INSERT policy even when the row exists, and
// staff INSERT is office-or-above, so a tech save would fail.
async function updateStaffRow(
  sb: SupabaseClient,
  table: "customer_staff" | "site_staff" | "quote_staff" | "job_staff" | "invoice_staff",
  key: string,
  id: string,
  orgId: string,
  row: Row,
) {
  const patch = { ...row };
  delete patch[key];
  delete patch.organization_id;
  const { data, error } = await sb
    .from(table)
    .update(patch)
    .eq(key, id)
    .eq("organization_id", orgId)
    .select(key);
  if (error) throw error;
  if (!data?.length) {
    throw new Error(`${table} row missing for ${id}`);
  }
}

export async function updateCustomerStaff(
  sb: SupabaseClient,
  customer: Customer,
  orgId: string,
) {
  await updateStaffRow(
    sb,
    "customer_staff",
    "customer_id",
    customer.id,
    orgId,
    customerStaffToRow(customer, orgId),
  );
}

export async function updateSiteStaff(
  sb: SupabaseClient,
  sites: Site[],
  orgId: string,
) {
  for (const site of sites) {
    await updateStaffRow(
      sb,
      "site_staff",
      "site_id",
      site.id,
      orgId,
      siteStaffToRow(site, orgId),
    );
  }
}

export async function updateJobStaff(sb: SupabaseClient, job: Job, orgId: string) {
  await updateStaffRow(
    sb,
    "job_staff",
    "job_id",
    job.id,
    orgId,
    jobStaffToRow(job, orgId),
  );
}

export async function updateQuoteStaff(
  sb: SupabaseClient,
  quote: Quote,
  orgId: string,
) {
  await updateStaffRow(
    sb,
    "quote_staff",
    "quote_id",
    quote.id,
    orgId,
    quoteStaffToRow(quote, orgId),
  );
}

export async function updateInvoiceStaff(
  sb: SupabaseClient,
  invoice: Invoice,
  orgId: string,
) {
  await updateStaffRow(
    sb,
    "invoice_staff",
    "invoice_id",
    invoice.id,
    orgId,
    invoiceStaffToRow(invoice, orgId),
  );
}

export async function updateStaffRows(
  sb: SupabaseClient,
  table: "customer_staff" | "site_staff" | "quote_staff" | "job_staff" | "invoice_staff",
  key: string,
  orgId: string,
  rows: Row[],
) {
  for (const row of rows) {
    const id = row[key];
    if (typeof id !== "string") throw new Error(`${table} row is missing ${key}`);
    await updateStaffRow(sb, table, key, id, orgId, row);
  }
}

export async function patchInvoiceStaff(
  sb: SupabaseClient,
  invoiceId: string,
  orgId: string,
  patch: Row,
) {
  const { data, error } = await sb
    .from("invoice_staff")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("invoice_id", invoiceId)
    .eq("organization_id", orgId)
    .select("invoice_id");
  if (error) throw error;
  if (!data?.length) {
    throw new Error(`invoice_staff row missing for ${invoiceId}`);
  }
}

export {
  mergeCustomerStaff,
  mergeInvoiceStaff,
  mergeJobStaff,
  mergeQuoteStaff,
  mergeSiteStaff,
};
