/**
 * F4 Reply-To tokens (D12): one shared inbound subdomain; opaque token in the
 * local-part identifies org + invoice/quote/customer.
 */

import { createEntityId } from "@/lib/ids";
import { getResendInboundDomain } from "@/lib/inbound/env";
import type { SupabaseClient } from "@supabase/supabase-js";

export type InboundEntityType = "invoice" | "quote" | "customer";

export type InboundReplyToken = {
  id: string;
  organizationId: string;
  entityType: InboundEntityType;
  entityId: string;
  customerId: string | null;
};

/** Build `token@inbound.domain` when inbound domain is configured. */
export function buildInboundReplyAddress(tokenId: string): string | null {
  const domain = getResendInboundDomain();
  if (!domain) return null;
  const local = tokenId.trim().toLowerCase();
  if (!local) return null;
  return `${local}@${domain}`;
}

/** Extract token id from a To / Delivered-To / recipient address. */
export function extractTokenFromAddress(address: string): string | null {
  const trimmed = address.trim().toLowerCase();
  const match = trimmed.match(/^(?:.+<)?([a-z0-9_]+)@([^>\s]+)>?$/i);
  if (!match) return null;
  const local = match[1] ?? "";
  const domain = (match[2] ?? "").toLowerCase();
  const expected = getResendInboundDomain();
  if (expected && domain !== expected) {
    // Still accept if local looks like our token prefix (misconfigured domain tests).
    if (!local.startsWith("irt")) return null;
  }
  if (!local.startsWith("irt")) return null;
  return local;
}

export async function ensureReplyToken(
  sb: SupabaseClient,
  opts: {
    organizationId: string;
    entityType: InboundEntityType;
    entityId: string;
    customerId?: string | null;
  },
): Promise<InboundReplyToken | null> {
  const orgId = opts.organizationId.trim();
  const entityId = opts.entityId.trim();
  if (!orgId || !entityId) return null;

  const { data: existing, error: readErr } = await sb
    .from("inbound_reply_tokens")
    .select("id, organization_id, entity_type, entity_id, customer_id")
    .eq("organization_id", orgId)
    .eq("entity_type", opts.entityType)
    .eq("entity_id", entityId)
    .maybeSingle();
  if (readErr) {
    // Table missing (migration not applied) — soft-fail.
    console.error("[inbound_reply_tokens] read", readErr.message);
    return null;
  }
  if (existing?.id) {
    return {
      id: String(existing.id),
      organizationId: String(existing.organization_id),
      entityType: existing.entity_type as InboundEntityType,
      entityId: String(existing.entity_id),
      customerId:
        typeof existing.customer_id === "string" ? existing.customer_id : null,
    };
  }

  const id = createEntityId("irt");
  const { data: inserted, error: insertErr } = await sb
    .from("inbound_reply_tokens")
    .insert({
      id,
      organization_id: orgId,
      entity_type: opts.entityType,
      entity_id: entityId,
      customer_id: opts.customerId?.trim() || null,
    })
    .select("id, organization_id, entity_type, entity_id, customer_id")
    .maybeSingle();
  if (insertErr) {
    // Race: unique org+entity — re-read.
    if (insertErr.code === "23505") {
      const { data: raced } = await sb
        .from("inbound_reply_tokens")
        .select("id, organization_id, entity_type, entity_id, customer_id")
        .eq("organization_id", orgId)
        .eq("entity_type", opts.entityType)
        .eq("entity_id", entityId)
        .maybeSingle();
      if (raced?.id) {
        return {
          id: String(raced.id),
          organizationId: String(raced.organization_id),
          entityType: raced.entity_type as InboundEntityType,
          entityId: String(raced.entity_id),
          customerId:
            typeof raced.customer_id === "string" ? raced.customer_id : null,
        };
      }
    }
    console.error("[inbound_reply_tokens] insert", insertErr.message);
    return null;
  }
  if (!inserted?.id) return null;
  return {
    id: String(inserted.id),
    organizationId: String(inserted.organization_id),
    entityType: inserted.entity_type as InboundEntityType,
    entityId: String(inserted.entity_id),
    customerId:
      typeof inserted.customer_id === "string" ? inserted.customer_id : null,
  };
}

export async function lookupReplyToken(
  sb: SupabaseClient,
  tokenId: string,
): Promise<InboundReplyToken | null> {
  const id = tokenId.trim().toLowerCase();
  if (!id) return null;
  const { data, error } = await sb
    .from("inbound_reply_tokens")
    .select("id, organization_id, entity_type, entity_id, customer_id")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("[inbound_reply_tokens] lookup", error.message);
    return null;
  }
  if (!data?.id) return null;
  void sb
    .from("inbound_reply_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);
  return {
    id: String(data.id),
    organizationId: String(data.organization_id),
    entityType: data.entity_type as InboundEntityType,
    entityId: String(data.entity_id),
    customerId: typeof data.customer_id === "string" ? data.customer_id : null,
  };
}

/** Ensure token + return Reply-To address, or null if inbound not configured. */
export async function resolveInvoiceReplyTo(
  sb: SupabaseClient,
  opts: {
    organizationId: string;
    invoiceId: string;
    customerId?: string | null;
  },
): Promise<string | null> {
  if (!getResendInboundDomain()) return null;
  const token = await ensureReplyToken(sb, {
    organizationId: opts.organizationId,
    entityType: "invoice",
    entityId: opts.invoiceId,
    customerId: opts.customerId,
  });
  if (!token) return null;
  return buildInboundReplyAddress(token.id);
}
