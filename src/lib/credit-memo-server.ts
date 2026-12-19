import type { SupabaseClient } from "@supabase/supabase-js";
import {
  creditMemoTotalCents,
  invoicesWithAppliedCredits,
  type CreditMemo,
} from "@/lib/credit-memos";
import type { Invoice } from "@/lib/invoices";
import { creditMemoFromRow, invoiceFromRow, mergeInvoiceStaff } from "@/lib/workspace/mappers";
import { loadOneStaff } from "@/lib/workspace/staff-rows";

type Row = Record<string, unknown>;

export async function orgQuickBooksConnected(
  sb: SupabaseClient,
  orgId: string,
): Promise<boolean> {
  const { data, error } = await sb.rpc("org_quickbooks_connected", { p_org: orgId });
  if (error) throw new Error(error.message);
  return data === true;
}

export async function loadCreditMemos(
  sb: SupabaseClient,
  orgId: string,
): Promise<CreditMemo[]> {
  const { data, error } = await sb
    .from("credit_memos")
    .select("*")
    .eq("organization_id", orgId);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Row[];
  if (!rows.length) return [];
  const ids = rows.map((row) => String(row.id));
  const staffRes = await sb
    .from("credit_memo_staff")
    .select("*")
    .eq("organization_id", orgId)
    .in("credit_memo_id", ids);
  // Portal sessions cannot read staff rows. That is expected, not a failure.
  const staffById = new Map<string, Row>();
  if (!staffRes.error) {
    for (const staff of (staffRes.data ?? []) as Row[]) {
      if (typeof staff.credit_memo_id === "string") {
        staffById.set(staff.credit_memo_id, staff);
      }
    }
  }
  return rows.map((row) => creditMemoFromRow(row, staffById.get(String(row.id)) ?? null));
}

export async function loadCreditMemo(
  sb: SupabaseClient,
  orgId: string,
  id: string,
): Promise<CreditMemo | null> {
  const { data, error } = await sb
    .from("credit_memos")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const staff = await sb
    .from("credit_memo_staff")
    .select("*")
    .eq("credit_memo_id", id)
    .eq("organization_id", orgId)
    .maybeSingle();
  return creditMemoFromRow(data as Row, (staff.data as Row | null) ?? null);
}

export async function issuedCreditCents(
  sb: SupabaseClient,
  invoiceId: string,
  exceptId?: string,
): Promise<number> {
  const { data, error } = await sb
    .from("credit_memos")
    .select("id, line_items, tax_rate_bps, status")
    .eq("invoice_id", invoiceId)
    .eq("status", "issued");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[])
    .filter((row) => row.id !== exceptId)
    .reduce((sum, row) => {
      const memo = creditMemoFromRow(row);
      return sum + creditMemoTotalCents(memo);
    }, 0);
}

export async function invoiceWithCredits(
  sb: SupabaseClient,
  orgId: string,
  invoice: Invoice,
): Promise<Invoice> {
  const connected = await orgQuickBooksConnected(sb, orgId);
  if (connected) return { ...invoice, creditAppliedCents: 0 };
  const cents = await issuedCreditCents(sb, invoice.id);
  return { ...invoice, creditAppliedCents: cents };
}

export async function loadInvoiceWithCredits(
  sb: SupabaseClient,
  orgId: string,
  invoiceId: string,
): Promise<Invoice | null> {
  const { data, error } = await sb
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const staff = await loadOneStaff(sb, "invoice_staff", "invoice_id", invoiceId, orgId);
  const invoice = invoiceFromRow(mergeInvoiceStaff(data as Row, staff));
  return invoiceWithCredits(sb, orgId, invoice);
}

export function applyCreditsToInvoices(
  invoices: Invoice[],
  memos: CreditMemo[],
  quickBooksConnected: boolean,
): Invoice[] {
  return invoicesWithAppliedCredits(invoices, memos, quickBooksConnected);
}
