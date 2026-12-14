/**
 * Attach F4 Reply-To on invoice (and quote) outbound email when inbound is configured.
 */

import { resolveInvoiceReplyTo } from "@/lib/inbound/tokens";
import type { NotifyEventKind } from "@/lib/notify/types";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

const INVOICE_KINDS = new Set<NotifyEventKind>([
  "invoice_sent",
  "invoice_followup",
  "invoice_due",
]);

/**
 * Resolve Reply-To for a notify send. Uses service role when available so
 * token inserts work from the email route (user JWT may lack insert policy).
 */
export async function replyToForNotify(opts: {
  kind: NotifyEventKind;
  entityId: string;
  customerId?: string | null;
  /** Prefer caller's org when known; otherwise looked up from the invoice. */
  organizationId?: string | null;
  sb?: SupabaseClient | null;
}): Promise<string | null> {
  if (!INVOICE_KINDS.has(opts.kind)) return null;
  const invoiceId = opts.entityId?.trim();
  if (!invoiceId) return null;

  const admin = createAdminClient();
  const sb = admin ?? opts.sb ?? null;
  if (!sb) return null;

  let organizationId = opts.organizationId?.trim() || "";
  let customerId = opts.customerId?.trim() || null;

  if (!organizationId) {
    const { data } = await sb
      .from("invoices")
      .select("organization_id, customer_id")
      .eq("id", invoiceId)
      .maybeSingle();
    if (!data?.organization_id) return null;
    organizationId = String(data.organization_id);
    if (!customerId && typeof data.customer_id === "string") {
      customerId = data.customer_id;
    }
  }

  return resolveInvoiceReplyTo(sb, {
    organizationId,
    invoiceId,
    customerId,
  });
}
