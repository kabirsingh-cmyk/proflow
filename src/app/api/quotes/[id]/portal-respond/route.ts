import { NextResponse } from "next/server";
import {
  applyApprovedChangeOrder,
  changeOrderCreditBlock,
} from "@/lib/change-order-apply";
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

  if (accept && quote.status !== "accepted") {
    const blocked = await changeOrderCreditBlock(sb, quote, orgId);
    if (blocked && !blocked.ok) {
      return reply(blocked.status, {
        ok: false,
        reason: blocked.reason,
        message: blocked.message,
        quote: null,
      });
    }
  }

  let saved = quote;
  // A retry after the change order was already accepted still applies the
  // job lines once. The portal RPC rejects a second reply.
  if (!(quote.status === "accepted" && accept)) {
    const { data: responded, error: respondError } = await sb.rpc(
      "portal_respond_to_quote",
      {
        p_quote_id: quote.id,
        p_accept: accept,
        p_selected_service_ids: accept ? selectedIds : null,
        p_expected_version: expectedVersion,
      },
    );
    if (respondError) {
      const message = respondError.message || "Could not save the reply";
      const status = /not found/i.test(message) ? 404 : 409;
      return reply(status, {
        ok: false,
        reason: /quote changed/i.test(message) ? "quote_changed" : "respond_failed",
        message,
        quote: null,
      });
    }
    saved = quoteFromRow(
      (Array.isArray(responded) ? responded[0] : responded) as Row,
    );
  }

  if (accept) {
    const admin = createAdminClient();
    if (!admin) {
      return reply(503, {
        ok: false,
        reason: "apply_unavailable",
        message: "Change order approved, but the job could not be updated",
        quote: saved,
      });
    }
    const applied = await applyApprovedChangeOrder(admin, saved.id, orgId);
    if (!applied.ok) {
      return reply(applied.status, {
        ok: false,
        reason: applied.reason,
        message: applied.message,
        quote: saved,
      });
    }
  }

  return reply(200, {
    ok: true,
    message: accept ? "Change order approved" : "Change order declined",
    quote: saved,
  });
}
