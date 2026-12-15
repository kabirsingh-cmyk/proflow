import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * List stored inbound replies for an invoice/quote/customer (office+).
 * Surfaces F4 bodies on record pages (bug #19 UI listing).
 */

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true, messages: [] });
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const organizationId = (sp.get("organizationId") || "").trim();
  const entityType = (sp.get("entityType") || "").trim();
  const entityId = (sp.get("entityId") || "").trim();
  const customerId = (sp.get("customerId") || "").trim();

  if (!organizationId) {
    return NextResponse.json(
      { ok: false, error: "organizationId required" },
      { status: 400 },
    );
  }

  const { data: allowed } = await sb.rpc("current_user_is_office_or_above", {
    p_org: organizationId,
  });
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  let query = sb
    .from("inbound_messages")
    .select(
      "id, from_email, from_name, subject, body_text, received_at, entity_type, entity_id, customer_id, classification, proposal_id",
    )
    .eq("organization_id", organizationId)
    .order("received_at", { ascending: false })
    .limit(25);

  if (
    entityType &&
    entityId &&
    (entityType === "invoice" ||
      entityType === "quote" ||
      entityType === "customer")
  ) {
    query = query.eq("entity_type", entityType).eq("entity_id", entityId);
  } else if (customerId) {
    query = query.eq("customer_id", customerId);
  } else {
    return NextResponse.json(
      { ok: false, error: "entityType+entityId or customerId required" },
      { status: 400 },
    );
  }

  const { data, error } = await query;
  if (error) {
    console.error("[inbound/messages]", error.message);
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 },
    );
  }

  const messages = (data ?? []).map((row) => ({
    id: String(row.id),
    fromEmail: typeof row.from_email === "string" ? row.from_email : "",
    fromName: typeof row.from_name === "string" ? row.from_name : "",
    subject: typeof row.subject === "string" ? row.subject : "",
    bodyText: typeof row.body_text === "string" ? row.body_text : "",
    receivedAt:
      typeof row.received_at === "string"
        ? row.received_at
        : new Date().toISOString(),
    entityType:
      typeof row.entity_type === "string" ? row.entity_type : null,
    entityId: typeof row.entity_id === "string" ? row.entity_id : null,
    customerId:
      typeof row.customer_id === "string" ? row.customer_id : null,
    classification:
      typeof row.classification === "string" ? row.classification : null,
    proposalId:
      typeof row.proposal_id === "string" ? row.proposal_id : null,
  }));

  return NextResponse.json({ ok: true, messages });
}
