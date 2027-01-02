import { NextResponse } from "next/server";
import { respondToChangeOrder } from "@/lib/change-order-respond";
import type { Quote } from "@/lib/quotes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { quoteFromRow } from "@/lib/workspace/mappers";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";

type Row = Record<string, unknown>;

function reply(
  status: number,
  body: { ok: boolean; message: string; reason?: string; quote: Quote | null },
) {
  return NextResponse.json(body, { status });
}

/**
 * Customer portal reply for a change order. Ordinary quotes keep using
 * portal_respond_to_quote. Approval copies the change onto the job on the server.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, {
      ok: false,
      reason: "supabase_not_configured",
      message: "Sign in to reply to this change order",
      quote: null,
    });
  }

  const { id } = await context.params;
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return reply(401, {
      ok: false,
      reason: "not_signed_in",
      message: "Sign in to reply",
      quote: null,
    });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await readJsonBody(request)) as Record<string, unknown>;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return reply(400, {
      ok: false,
      reason: "invalid_json",
      message: "Invalid JSON",
      quote: null,
    });
  }
  const accept = body.accept === true;

  const { data: quoteRow, error: quoteError } = await sb
    .from("quotes")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (quoteError) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: quoteError.message,
      quote: null,
    });
  }
  if (!quoteRow) {
    return reply(404, {
      ok: false,
      reason: "not_found",
      message: "Change order not found",
      quote: null,
    });
  }

  const quote = quoteFromRow(quoteRow as Row);
  if (quote.kind !== "change_order") {
    return reply(400, {
      ok: false,
      reason: "not_change_order",
      message: "This reply path is for change orders",
      quote: null,
    });
  }

  const orgId = String((quoteRow as Row).organization_id);
  const { data: portalCustomer, error: customerError } = await sb
    .from("customers")
    .select("id")
    .eq("id", quote.customerId)
    .eq("organization_id", orgId)
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (customerError) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: customerError.message,
      quote: null,
    });
  }
  if (!portalCustomer) {
    return reply(403, {
      ok: false,
      reason: "forbidden",
      message: "Only this customer can reply to the change order",
      quote: null,
    });
  }

  const selectedIds = Array.isArray(body.selectedServiceIds)
    ? body.selectedServiceIds.filter((value): value is string => typeof value === "string")
    : null;
  const expectedVersion =
    typeof body.expectedVersion === "number" && Number.isFinite(body.expectedVersion)
      ? body.expectedVersion
      : null;

  const result = await respondToChangeOrder({
    sb,
    admin: createAdminClient(),
    quote,
    orgId,
    accept,
    selectedIds,
    expectedVersion,
    respond: async () =>
      sb.rpc("portal_respond_to_quote", {
        p_quote_id: quote.id,
        p_accept: accept,
        p_selected_service_ids: accept ? selectedIds : null,
        p_expected_version: expectedVersion,
      }),
  });
  if (!result.ok) {
    return reply(result.status, {
      ok: false,
      reason: result.reason,
      message: result.message,
      quote: result.quote,
    });
  }
  return reply(200, {
    ok: true,
    message: result.message,
    quote: result.quote,
  });
}
