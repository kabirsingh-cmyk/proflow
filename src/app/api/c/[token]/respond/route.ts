import { NextResponse } from "next/server";
import { isChangeOrder } from "@/lib/change-orders";
import { respondToChangeOrder } from "@/lib/change-order-respond";
import {
  CUSTOMER_LINK_HEADERS,
  CUSTOMER_LINK_UNAVAILABLE,
  loadCustomerLinkView,
  rateLimitCustomerLink,
} from "@/lib/customer-links";
import {
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readJsonBody,
} from "@/lib/json-body";
import { createAdminClient } from "@/lib/supabase/admin";
import { quoteFromRow } from "@/lib/workspace/mappers";

type Row = Record<string, unknown>;

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: CUSTOMER_LINK_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const limited = await rateLimitCustomerLink(request);
  if (!limited.ok) {
    return NextResponse.json(
      { ok: false, error: "Too many requests. Try again shortly." },
      {
        status: 429,
        headers: {
          ...CUSTOMER_LINK_HEADERS,
          "Retry-After": String(limited.retryAfterSec),
        },
      },
    );
  }

  const { token } = await context.params;
  const admin = createAdminClient();
  if (!admin) {
    return json(503, { ok: false, error: "Could not save your answer. Please try again." });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await readJsonBody(request)) as Record<string, unknown>;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), {
        status: 413,
        headers: CUSTOMER_LINK_HEADERS,
      });
    }
    return json(400, { ok: false, error: "Invalid JSON" });
  }

  const { data: link } = await admin
    .from("customer_links")
    .select("token, organization_id, kind, record_id")
    .eq("token", token)
    .maybeSingle();
  if (!link || String((link as Row).kind) !== "quote") {
    return json(404, { ok: false, error: CUSTOMER_LINK_UNAVAILABLE });
  }

  const orgId = String((link as Row).organization_id);
  const recordId = String((link as Row).record_id);
  const { data: quoteRow } = await admin
    .from("quotes")
    .select(
      "id, organization_id, number, customer_id, site_id, status, title, services, customer_message, terms, valid_until, deposit_cents, tax_rate_bps, kind, job_id, parent_quote_id, change_order_number, accepted_at, declined_at, version",
    )
    .eq("id", recordId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!quoteRow) {
    return json(404, { ok: false, error: CUSTOMER_LINK_UNAVAILABLE });
  }

  const quote = quoteFromRow(quoteRow as Row);
  const accept = body.accept === true;
  const selectedIds = Array.isArray(body.selectedServiceIds)
    ? body.selectedServiceIds.filter((value): value is string => typeof value === "string")
    : null;
  const expectedVersion =
    typeof body.expectedVersion === "number" && Number.isFinite(body.expectedVersion)
      ? body.expectedVersion
      : null;

  if (isChangeOrder(quote)) {
    const result = await respondToChangeOrder({
      sb: admin,
      admin,
      quote,
      orgId,
      accept,
      selectedIds,
      expectedVersion,
      respond: async () =>
        admin.rpc("customer_link_respond_to_quote", {
          p_token: token,
          p_accept: accept,
          p_selected_service_ids: accept ? selectedIds : null,
          p_expected_version: expectedVersion,
        }),
    });
    if (!result.ok) {
      return json(result.status, {
        ok: false,
        reason: result.reason,
        message: result.message,
        error: result.message,
      });
    }
    const view = await loadCustomerLinkView(token, admin);
    return json(200, { ok: true, message: result.message, view });
  }

  if (!(quote.status === "accepted" && accept) && !(quote.status === "declined" && !accept)) {
    const { data: responded, error } = await admin.rpc("customer_link_respond_to_quote", {
      p_token: token,
      p_accept: accept,
      p_selected_service_ids: accept ? selectedIds : null,
      p_expected_version: expectedVersion,
    });
    if (error) {
      const changed = /quote changed/i.test(error.message ?? "");
      const view = changed ? await loadCustomerLinkView(token, admin) : null;
      return json(/not found/i.test(error.message ?? "") ? 404 : 409, {
        ok: false,
        reason: changed ? "quote_changed" : "respond_failed",
        message: changed
          ? "This quote changed. Please review it again."
          : "Could not save your answer. Please try again.",
        error: changed
          ? "This quote changed. Please review it again."
          : "Could not save your answer. Please try again.",
        view,
      });
    }
    void responded;
  } else if (quote.status === "accepted" && accept) {
    // Already saved. A second click must not approve again.
  }

  const view = await loadCustomerLinkView(token, admin);
  if (!view || view.kind !== "quote") {
    return json(500, {
      ok: false,
      error: "Could not save your answer. Please try again.",
    });
  }
  if (accept && view.quote.status !== "accepted") {
    return json(500, {
      ok: false,
      error: "Could not save your answer. Please try again.",
    });
  }
  return json(200, {
    ok: true,
    message: accept ? "Quote approved" : "Quote declined",
    view,
  });
}
