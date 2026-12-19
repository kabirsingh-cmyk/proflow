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

export async function upsertCustomerStaff(
  sb: SupabaseClient,
  customer: Customer,
  orgId: string,
) {
  const { error } = await sb
    .from("customer_staff")
    .upsert(customerStaffToRow(customer, orgId), { onConflict: "customer_id" });
  if (error) throw error;
}

export async function upsertSiteStaff(
  sb: SupabaseClient,
  sites: Site[],
  orgId: string,
) {
  if (!sites.length) return;
  const { error } = await sb.from("site_staff").upsert(
    sites.map((site) => siteStaffToRow(site, orgId)),
    { onConflict: "site_id" },
  );
  if (error) throw error;
}

export async function upsertJobStaff(sb: SupabaseClient, job: Job, orgId: string) {
  const { error } = await sb
    .from("job_staff")
    .upsert(jobStaffToRow(job, orgId), { onConflict: "job_id" });
  if (error) throw error;
}

export async function upsertQuoteStaff(
  sb: SupabaseClient,
  quote: Quote,
  orgId: string,
) {
  const { error } = await sb
    .from("quote_staff")
    .upsert(quoteStaffToRow(quote, orgId), { onConflict: "quote_id" });
  if (error) throw error;
}

export async function upsertInvoiceStaff(
  sb: SupabaseClient,
  invoice: Invoice,
  orgId: string,
) {
  const { error } = await sb
    .from("invoice_staff")
    .upsert(invoiceStaffToRow(invoice, orgId), { onConflict: "invoice_id" });
  if (error) throw error;
}

export async function patchInvoiceStaff(
  sb: SupabaseClient,
  invoiceId: string,
  orgId: string,
  patch: Row,
) {
  const { data: existing, error: readError } = await sb
    .from("invoice_staff")
    .select("invoice_id")
    .eq("invoice_id", invoiceId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (readError) throw readError;
  if (!existing) {
    const { error } = await sb.from("invoice_staff").insert({
      invoice_id: invoiceId,
      organization_id: orgId,
      ...patch,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    return;
  }
  const { error } = await sb
    .from("invoice_staff")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("invoice_id", invoiceId)
    .eq("organization_id", orgId);
  if (error) throw error;
}

export {
  mergeCustomerStaff,
  mergeInvoiceStaff,
  mergeJobStaff,
  mergeQuoteStaff,
  mergeSiteStaff,
};
