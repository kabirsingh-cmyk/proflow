/**
 * Server-side draft purchase orders for Flow.
 * Port of createPurchaseOrder in src/lib/inventory.ts, using the signed-in
 * server client. Always status draft — never marks ordered, never emails.
 */

import { createEntityId } from "@/lib/ids";
import { sessionOrgId, type FlowContext, type FlowSupabase } from "@/lib/flow/context";
import { assertApprovedWrite, assertJobAllowsPurchaseOrder, type PoException } from "@/lib/flow/po-rules";

export type DraftPoLineInput = {
  item: string;
  qty: number;
};

export type DraftPoResult =
  | {
      ok: true;
      id: string;
      poNumber: string;
      supplierName: string;
      lineCount: number;
    }
  | { ok: false; reason: string };

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function nextPoNumber(existing: string[]): string {
  const nums = existing
    .map((po) => {
      const match = /^PO-(\d+)$/i.exec(po.trim());
      return match ? Number(match[1]) : 0;
    })
    .filter((n) => n > 0);
  const next = (nums.length ? Math.max(...nums) : 1040) + 1;
  return `PO-${next}`;
}

async function resolveSupplier(
  sb: FlowSupabase,
  orgId: string,
  supplier: string,
): Promise<{ id: string; name: string } | null> {
  const raw = supplier.trim();
  if (!raw) return null;
  const byId = await sb
    .from("inventory_suppliers")
    .select("id, name, active")
    .eq("organization_id", orgId)
    .eq("id", raw)
    .maybeSingle();
  if (byId.error) throw new Error(byId.error.message);
  if (byId.data) {
    const row = byId.data as Record<string, unknown>;
    return { id: text(row.id), name: text(row.name) || text(row.id) };
  }
  const list = await sb
    .from("inventory_suppliers")
    .select("id, name, active")
    .eq("organization_id", orgId)
    .limit(200);
  if (list.error) throw new Error(list.error.message);
  const needle = raw.toLowerCase();
  const match = ((list.data ?? []) as Array<Record<string, unknown>>).find((row) =>
    text(row.name).toLowerCase().includes(needle),
  );
  if (!match) return null;
  return { id: text(match.id), name: text(match.name) };
}

async function resolveItem(
  sb: FlowSupabase,
  orgId: string,
  item: string,
): Promise<Record<string, unknown> | null> {
  const raw = item.trim();
  if (!raw) return null;
  const byId = await sb
    .from("inventory_items")
    .select("id, sku, name, cost_cents, last_cost_cents, supplier_sku, active")
    .eq("organization_id", orgId)
    .eq("id", raw)
    .maybeSingle();
  if (byId.error) throw new Error(byId.error.message);
  if (byId.data) return byId.data as Record<string, unknown>;
  const list = await sb
    .from("inventory_items")
    .select("id, sku, name, cost_cents, last_cost_cents, supplier_sku, active")
    .eq("organization_id", orgId)
    .eq("active", true)
    .limit(300);
  if (list.error) throw new Error(list.error.message);
  const needle = raw.toLowerCase();
  return (
    ((list.data ?? []) as Array<Record<string, unknown>>).find((row) => {
      return (
        text(row.sku).toLowerCase() === needle ||
        text(row.name).toLowerCase().includes(needle)
      );
    }) ?? null
  );
}

async function warehouseLocationId(
  sb: FlowSupabase,
  orgId: string,
): Promise<string | null> {
  const res = await sb
    .from("inventory_locations")
    .select("id, location_type, active")
    .eq("organization_id", orgId)
    .eq("location_type", "warehouse")
    .limit(20);
  if (res.error) throw new Error(res.error.message);
  const row = ((res.data ?? []) as Array<Record<string, unknown>>).find(
    (loc) => loc.active !== false,
  );
  return row ? text(row.id) : null;
}

/**
 * Create a draft PO. `approved` must be true — the tool only calls this after
 * Mastra resumes an approved run.
 */
export async function createDraftPurchaseOrder(
  sb: FlowSupabase,
  ctx: FlowContext,
  input: {
    supplier: string;
    lines: DraftPoLineInput[];
    jobId?: string | null;
    exception?: PoException | null;
    approved: boolean;
    orgId?: unknown;
  },
): Promise<DraftPoResult> {
  assertApprovedWrite(input.approved);
  const orgId = sessionOrgId(ctx, input as Record<string, unknown>);

  const jobCheck = await assertJobAllowsPurchaseOrder(sb, ctx, {
    jobId: input.jobId,
    exception: input.exception,
  });
  if (!jobCheck.ok) return jobCheck;

  const supplier = await resolveSupplier(sb, orgId, input.supplier);
  if (!supplier) return { ok: false, reason: "Supplier not found in this shop." };

  const locationId = await warehouseLocationId(sb, orgId);
  if (!locationId) return { ok: false, reason: "No warehouse location for this shop." };

  const lines: Array<{
    itemId: string;
    qtyOrdered: number;
    qtyReceived: number;
    unitCostCents: number;
    supplierSku: string;
  }> = [];
  for (const line of input.lines) {
    const qty = Math.max(0, Math.round(line.qty));
    if (qty <= 0) continue;
    const item = await resolveItem(sb, orgId, line.item);
    if (!item) return { ok: false, reason: `Unknown item ${line.item}` };
    const last = typeof item.last_cost_cents === "number" ? item.last_cost_cents : 0;
    const cost = typeof item.cost_cents === "number" ? item.cost_cents : 0;
    lines.push({
      itemId: text(item.id),
      qtyOrdered: qty,
      qtyReceived: 0,
      unitCostCents: Math.max(0, Math.round(last || cost || 0)),
      supplierSku: text(item.supplier_sku),
    });
  }
  if (!lines.length) return { ok: false, reason: "Add at least one line." };

  const existing = await sb
    .from("inventory_purchase_orders")
    .select("po_number")
    .eq("organization_id", orgId)
    .limit(500);
  if (existing.error) return { ok: false, reason: existing.error.message };
  const poNumber = nextPoNumber(
    ((existing.data ?? []) as Array<Record<string, unknown>>).map((row) =>
      text(row.po_number),
    ),
  );

  const id = createEntityId("po");
  const note = input.jobId?.trim()
    ? `Flow draft for job ${input.jobId.trim()}`
    : "Flow draft";
  const insert = await sb.from("inventory_purchase_orders").insert({
    id,
    organization_id: orgId,
    po_number: poNumber,
    supplier_id: supplier.id,
    status: "draft",
    location_id: locationId,
    lines,
    note,
    expected_at: null,
    ordered_at: null,
    received_at: null,
    created_by_name: "Flow",
    received_by_name: "",
  });
  if (insert.error) {
      if (/duplicate|unique/i.test(insert.error.message)) {
      const retryNumber = nextPoNumber([
        ...((existing.data ?? []) as Array<Record<string, unknown>>).map((row) =>
          text(row.po_number),
        ),
        poNumber,
      ]);
      const retryId = createEntityId("po");
      const retry = await sb.from("inventory_purchase_orders").insert({
        id: retryId,
        organization_id: orgId,
        po_number: retryNumber,
        supplier_id: supplier.id,
        status: "draft",
        location_id: locationId,
        lines,
        note,
        expected_at: null,
        ordered_at: null,
        received_at: null,
        created_by_name: "Flow",
        received_by_name: "",
      });
      if (retry.error) return { ok: false, reason: retry.error.message };
      return {
        ok: true,
        id: retryId,
        poNumber: retryNumber,
        supplierName: supplier.name,
        lineCount: lines.length,
      };
    }
    return { ok: false, reason: insert.error.message };
  }

  return {
    ok: true,
    id,
    poNumber,
    supplierName: supplier.name,
    lineCount: lines.length,
  };
}

/** Used by beforeApproval so a refused job never pauses for a write. */
export async function previewDraftPurchaseOrder(
  sb: FlowSupabase,
  ctx: FlowContext,
  input: {
    supplier: string;
    lines: DraftPoLineInput[];
    jobId?: string | null;
    exception?: PoException | null;
  },
): Promise<
  | { ok: true; supplierName: string; lineCount: number; summary: string }
  | { ok: false; reason: string }
> {
  const jobCheck = await assertJobAllowsPurchaseOrder(sb, ctx, {
    jobId: input.jobId,
    exception: input.exception,
  });
  if (!jobCheck.ok) return jobCheck;
  const orgId = sessionOrgId(ctx, null);
  const supplier = await resolveSupplier(sb, orgId, input.supplier);
  if (!supplier) return { ok: false, reason: "Supplier not found in this shop." };
  const lineCount = input.lines.filter((line) => line.qty > 0).length;
  if (!lineCount) return { ok: false, reason: "Add at least one line." };
  return {
    ok: true,
    supplierName: supplier.name,
    lineCount,
    summary: `Draft PO to ${supplier.name}, ${lineCount} line${lineCount === 1 ? "" : "s"}`,
  };
}
