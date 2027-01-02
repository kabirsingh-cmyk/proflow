import { NextResponse } from "next/server";
import { applyApprovedChangeOrder } from "@/lib/change-order-apply";
import { isChangeOrder } from "@/lib/change-orders";
import { respondToChangeOrder } from "@/lib/change-order-respond";
import {
  CUSTOMER_LINK_HEADERS,
  CUSTOMER_LINK_UNAVAILABLE,
  loadCustomerLinkView,
  rateLimitCustomerLink,
  type CustomerLinkView,
} from "@/lib/customer-links";
import {
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readJsonBody,
} from "@/lib/json-body";
import type { Quote } from "@/lib/quotes";
import { createAdminClient } from "@/lib/supabase/admin";
import { quoteFromRow } from "@/lib/workspace/mappers";
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;

const ALREADY_ANSWERED = "This quote was already answered.";
const SAVE_FAILED = "Could not save your answer. Please try again.";

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: CUSTOMER_LINK_HEADERS });
}

async function freshQuoteView(
  token: string,
  admin: SupabaseClient,
): Promise<CustomerLinkView | null> {
  const loaded = await loadCustomerLinkView(token, admin);
  return loaded.ok && loaded.view.kind === "quote" ? loaded.view : null;
}

async function reloadQuote(
  admin: SupabaseClient,
  recordId: string,
  orgId: string,
): Promise<Quote | null> {
  const { data } = await admin
    .from("quotes")
    .select(
      "id, organization_id, number, customer_id, site_id, status, title, services, customer_message, terms, valid_until, deposit_cents, tax_rate_bps, kind, job_id, parent_quote_id, change_order_number, accepted_at, declined_at, version",
    )
    .eq("id", recordId)
    .eq("organization_id", orgId)
    .maybeSingle();
  return data ? quoteFromRow(data as Row) : null;
}

function answerMatches(quote: Quote, accept: boolean): boolean {
  return (accept && quote.status === "accepted") || (!accept && quote.status === "declined");
}

function alreadyAnswered(quote: Quote): boolean {
  return quote.status === "accepted" || quote.status === "declined";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const limited = await rateLimitCustomerLink(request, "answer");
  if (!limited.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "Too many tries. Please wait a few minutes and try again.",
      },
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
    return json(503, { ok: false, error: SAVE_FAILED });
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
      const saved = await reloadQuote(admin, recordId, orgId);
      if (saved && answerMatches(saved, accept)) {
        if (accept) {
          const applied = await applyApprovedChangeOrder(admin, saved.id, orgId);
          if (!applied.ok) {
            return json(applied.status, {
              ok: false,
              reason: applied.reason,
              message: applied.message,
              error: applied.message,
            });
          }
        }
        const view = await freshQuoteView(token, admin);
        return json(200, {
          ok: true,
          message: accept ? "Change order approved" : "Change order declined",
          view,
        });
      }
      if (saved && alreadyAnswered(saved)) {
        const view = await freshQuoteView(token, admin);
        return json(409, {
          ok: false,
          reason: "already_answered",
          message: ALREADY_ANSWERED,
          error: ALREADY_ANSWERED,
          view,
        });
      }
      return json(result.status, {
        ok: false,
        reason: result.reason,
        message: result.message,
        error: result.message,
      });
    }
    const view = await freshQuoteView(token, admin);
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
      if (changed) {
        const view = await freshQuoteView(token, admin);
        return json(409, {
          ok: false,
          reason: "quote_changed",
          message: "This quote changed. Please review it again.",
          error: "This quote changed. Please review it again.",
          view,
        });
      }
      if (/not found/i.test(error.message ?? "")) {
        return json(404, {
          ok: false,
          reason: "respond_failed",
          message: SAVE_FAILED,
          error: SAVE_FAILED,
          view: null,
        });
      }
      const saved = await reloadQuote(admin, recordId, orgId);
      if (saved && answerMatches(saved, accept)) {
        const view = await freshQuoteView(token, admin);
        if (!view) {
          return json(500, { ok: false, error: SAVE_FAILED });
        }
        return json(200, {
          ok: true,
          message: accept ? "Quote approved" : "Quote declined",
          view,
        });
      }
      if (saved && alreadyAnswered(saved)) {
        const view = await freshQuoteView(token, admin);
        return json(409, {
          ok: false,
          reason: "already_answered",
          message: ALREADY_ANSWERED,
          error: ALREADY_ANSWERED,
          view,
        });
      }
      return json(409, {
        ok: false,
        reason: "respond_failed",
        message: SAVE_FAILED,
        error: SAVE_FAILED,
        view: null,
      });
    }
    void responded;
  } else if (alreadyAnswered(quote) && !answerMatches(quote, accept)) {
    const view = await freshQuoteView(token, admin);
    return json(409, {
      ok: false,
      reason: "already_answered",
      message: ALREADY_ANSWERED,
      error: ALREADY_ANSWERED,
      view,
    });
  }

  const view = await freshQuoteView(token, admin);
  if (!view || view.kind !== "quote") {
    return json(500, {
      ok: false,
      error: SAVE_FAILED,
    });
  }
  if (accept && view.quote.status !== "accepted") {
    return json(500, {
      ok: false,
      error: SAVE_FAILED,
    });
  }
  return json(200, {
    ok: true,
    message: accept ? "Quote approved" : "Quote declined",
    view,
  });
}
