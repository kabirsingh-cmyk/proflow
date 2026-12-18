import { NextResponse, type NextRequest } from "next/server";
import { isSmsNotifyKind } from "@/lib/notify/sms-request";
import { smsKindsForEntity } from "@/lib/twilio/delivery-display";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Office list of failed outbound texts for a job or invoice.
 * Does not return message bodies.
 */

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true, failures: [] });
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return NextResponse.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const organizationId = (sp.get("organizationId") || "").trim();
  const entityType = (sp.get("entityType") || "").trim();
  const entityId = (sp.get("entityId") || "").trim();

  if (!organizationId || !entityId) {
    return NextResponse.json(
      { ok: false, error: "organizationId and entityId required" },
      { status: 400 },
    );
  }
  if (entityType !== "job" && entityType !== "invoice") {
    return NextResponse.json(
      { ok: false, error: "entityType must be job or invoice" },
      { status: 400 },
    );
  }

  const { data: allowed } = await sb.rpc("current_user_is_office_or_above", {
    p_org: organizationId,
  });
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const { data, error } = await sb
    .from("sms_deliveries")
    .select("id, kind, entity_id, status, error_code, updated_at")
    .eq("organization_id", organizationId)
    .eq("entity_id", entityId)
    .eq("status", "failed")
    .in("kind", smsKindsForEntity(entityType))
    .order("updated_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const failures = (data ?? [])
    .filter((row) => isSmsNotifyKind(String(row.kind)))
    .map((row) => ({
      id: String(row.id),
      kind: String(row.kind),
      entityId: String(row.entity_id),
      status: "failed" as const,
      errorCode: row.error_code ? String(row.error_code) : null,
      updatedAt: String(row.updated_at),
    }));

  return NextResponse.json({ ok: true, failures });
}
