/**
 * Shared change-order reply: credit check, save the reply, then apply the
 * job lines. A retry after the change order is already accepted still
 * applies those lines once.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  applyApprovedChangeOrder,
  changeOrderCreditBlock,
} from "@/lib/change-order-apply";
import type { Quote } from "@/lib/quotes";
import { quoteFromRow } from "@/lib/workspace/mappers";

type Row = Record<string, unknown>;

export type ChangeOrderReplyResult =
  | { ok: true; message: string; quote: Quote }
  | {
      ok: false;
      status: number;
      reason: string;
      message: string;
      quote: Quote | null;
    };

export async function respondToChangeOrder(input: {
  sb: SupabaseClient;
  admin: SupabaseClient | null;
  quote: Quote;
  orgId: string;
  accept: boolean;
  selectedIds: string[] | null;
  expectedVersion: number | null;
  respond: () => Promise<{ data: unknown; error: { message: string } | null }>;
}): Promise<ChangeOrderReplyResult> {
  const { sb, quote, orgId, accept } = input;

  if (accept && quote.status !== "accepted") {
    const blocked = await changeOrderCreditBlock(sb, quote, orgId);
    if (blocked && !blocked.ok) {
      return {
        ok: false,
        status: blocked.status,
        reason: blocked.reason,
        message: blocked.message,
        quote: null,
      };
    }
  }

  let saved = quote;
  if (!(quote.status === "accepted" && accept)) {
    const { data: responded, error: respondError } = await input.respond();
    if (respondError) {
      const message = respondError.message || "Could not save the reply";
      const status = /not found/i.test(message) ? 404 : 409;
      return {
        ok: false,
        status,
        reason: /quote changed/i.test(message) ? "quote_changed" : "respond_failed",
        message: /quote changed/i.test(message)
          ? "This quote changed. Please review it again."
          : message,
        quote: null,
      };
    }
    saved = quoteFromRow((Array.isArray(responded) ? responded[0] : responded) as Row);
  }

  if (accept) {
    if (!input.admin) {
      return {
        ok: false,
        status: 503,
        reason: "apply_unavailable",
        message: "Change order approved, but the job could not be updated",
        quote: saved,
      };
    }
    const applied = await applyApprovedChangeOrder(input.admin, saved.id, orgId);
    if (!applied.ok) {
      return {
        ok: false,
        status: applied.status,
        reason: applied.reason,
        message: applied.message,
        quote: saved,
      };
    }
  }

  return {
    ok: true,
    message: accept ? "Change order approved" : "Change order declined",
    quote: saved,
  };
}
