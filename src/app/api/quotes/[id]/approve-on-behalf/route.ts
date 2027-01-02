import { NextResponse } from "next/server";
import { personName, type Customer } from "@/lib/customers";
import { parseMembershipRole } from "@/lib/permissions";
import {
  applyApprovedChangeOrder,
  changeOrderCreditBlock,
} from "@/lib/change-order-apply";
import { applyOfficeQuoteApproval } from "@/lib/quote-approval";
import { parseQuoteTier, type Quote } from "@/lib/quotes";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  applyOfficeApprovalRow,
  customerFromRows,
  mergeQuoteStaff,
  quoteFromRow,
  quoteStaffToRow,
} from "@/lib/workspace/mappers";
import { loadOneStaff } from "@/lib/workspace/staff-rows";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";

type Row = Record<string, unknown>;

export type QuoteApproveOnBehalfResponse = {
  ok: boolean;
  message: string;
  reason?: string;
  quote: Quote | null;
};

function reply(status: number, body: QuoteApproveOnBehalfResponse) {
  return NextResponse.json(body, { status });
}

function isOfficeRole(role: ReturnType<typeof parseMembershipRole>): boolean {
  return role === "owner" || role === "admin" || role === "office";
}

/**
 * Record a customer approval the office took by phone, in person, email, or
 * otherwise. Office+ only. The quote is loaded by id under the caller's org.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, {
      ok: false,
      reason: "supabase_not_configured",
      message: "Sign in to a workspace to approve quotes",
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
      message: "Sign in to approve quotes",
      quote: null,
    });
  }

  // RLS limits this to quotes in the user's own orgs. Another org → not found.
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
      message: "Quote not found",
      quote: null,
    });
  }

  const orgId = String((quoteRow as Row).organization_id);
  const { data: memberRows, error: memberError } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("organization_id", orgId);
  if (memberError) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: memberError.message,
      quote: null,
    });
  }
  const roles = (memberRows ?? [])
    .map((row) => parseMembershipRole((row as Row).role))
    .filter((role): role is NonNullable<typeof role> => role !== null);
  if (roles.length === 0) {
    return reply(404, {
      ok: false,
      reason: "not_found",
      message: "Quote not found",
      quote: null,
    });
  }
  if (!roles.some((role) => isOfficeRole(role))) {
    return reply(403, {
      ok: false,
      reason: "forbidden",
      message: "Only owners, admins, or office can approve a quote for a customer",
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

  const quoteStaff = await loadOneStaff(
    sb,
    "quote_staff",
    "quote_id",
    id,
    String((quoteRow as Row).organization_id),
  );
  const quote = quoteFromRow(mergeQuoteStaff(quoteRow as Row, quoteStaff));

  // A retry after the change order was already accepted still applies the
  // job lines once. Ordinary quotes keep the existing already-accepted reply.
  if (quote.kind === "change_order" && quote.status === "accepted") {
    const applied = await applyApprovedChangeOrder(sb, quote.id, orgId);
    if (!applied.ok) {
      return reply(applied.status, {
        ok: false,
        reason: applied.reason,
        message: applied.message,
        quote: null,
      });
    }
    return reply(200, {
      ok: true,
      message: applied.message,
      quote,
    });
  }
  const selectedOptionalIds = Array.isArray(body.selectedOptionalIds)
    ? body.selectedOptionalIds.filter((id): id is string => typeof id === "string")
    : [];
  const agreedTotalCents =
    typeof body.agreedTotalCents === "number" ? body.agreedTotalCents : Number.NaN;

  const [{ data: teamRow }, { data: customerRow }] = await Promise.all([
    sb
      .from("team_members")
      .select("full_name")
      .eq("organization_id", orgId)
      .eq("auth_user_id", user.id)
      .maybeSingle(),
    quote.customerId
      ? sb
          .from("customers")
          .select("*")
          .eq("id", quote.customerId)
          .eq("organization_id", orgId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const recorderName =
    (typeof (teamRow as Row | null)?.full_name === "string" &&
      String((teamRow as Row).full_name).trim()) ||
    (typeof user.user_metadata?.full_name === "string" &&
      user.user_metadata.full_name.trim()) ||
    user.email ||
    "Office";

  let fallbackName = "";
  if (customerRow) {
    const customer = customerFromRows(customerRow as Row, [], []) as Customer;
    fallbackName = personName(customer) || customer.companyName.trim();
  }

  const approvedByName =
    typeof body.approvedByName === "string" && body.approvedByName.trim()
      ? body.approvedByName.trim()
      : fallbackName;

  const result = applyOfficeQuoteApproval(quote, {
    method: typeof body.method === "string" ? body.method : "",
    approvedByName,
    note: typeof body.note === "string" ? body.note : null,
    selectedTier: parseQuoteTier(body.selectedTier),
    selectedOptionalIds,
    agreedTotalCents,
    approvedByUserId: user.id,
    recorderName,
  });
  if (!result.ok) {
    return reply(result.status, {
      ok: false,
      reason: result.reason,
      message: result.message,
      quote: null,
    });
  }

  if (quote.kind === "change_order") {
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

  const staffRow = quoteStaffToRow(result.quote, orgId);
  const { data: updated, error: updateError } = await sb
    .from("quotes")
    .update({
      status: result.quote.status,
      services: result.quote.services,
      accepted_at: result.quote.acceptedAt,
      declined_at: result.quote.declinedAt,
      approved_via: result.quote.approvedVia,
      updated_at: result.quote.updatedAt,
    })
    .eq("id", quote.id)
    .eq("organization_id", orgId)
    .in("status", ["draft", "sent", "expired"])
    .select("*")
    .maybeSingle();

  if (updateError) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: updateError.message,
      quote: null,
    });
  }
  if (!updated) {
    return reply(409, {
      ok: false,
      reason: "already_closed",
      message: "This quote is already accepted",
      quote: null,
    });
  }

  const approvalRow = {
    quote_id: quote.id,
    organization_id: orgId,
    approved_by_user_id: user.id,
    approved_method: result.quote.approvedMethod,
    approved_by_name: result.quote.approvedByName,
    approval_note: result.quote.approvalNote,
    recorded_by_name: result.quote.recordedByName || recorderName,
    updated_at: result.quote.updatedAt,
  };
  const { data: savedApproval, error: approvalError } = await sb
    .from("quote_office_approvals")
    .upsert(approvalRow, { onConflict: "quote_id" })
    .select("*")
    .maybeSingle();
  if (approvalError || !savedApproval) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: approvalError?.message || "Could not save the office approval",
      quote: null,
    });
  }

  const staffPatch = { ...staffRow };
  delete staffPatch.quote_id;
  delete staffPatch.organization_id;
  const { data: staffSaved, error: staffError } = await sb
    .from("quote_staff")
    .update(staffPatch)
    .eq("quote_id", quote.id)
    .eq("organization_id", orgId)
    .select("quote_id");
  if (staffError || !staffSaved?.length) {
    if (!staffError) {
      return reply(500, {
        ok: false,
        reason: "db_error",
        message: "Could not save quote staff fields",
        quote: null,
      });
    }
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: staffError.message,
      quote: null,
    });
  }

  const savedStaff = await loadOneStaff(sb, "quote_staff", "quote_id", quote.id, orgId);
  const approved = applyOfficeApprovalRow(
    quoteFromRow(mergeQuoteStaff(updated as Row, savedStaff)),
    savedApproval as Row,
  );

  if (approved.kind === "change_order") {
    const applied = await applyApprovedChangeOrder(sb, approved.id, orgId);
    if (!applied.ok) {
      return reply(applied.status, {
        ok: false,
        reason: applied.reason,
        message: applied.message,
        quote: approved,
      });
    }
    return reply(200, {
      ok: true,
      message: applied.message || "Change order approved",
      quote: approved,
    });
  }

  return reply(200, {
    ok: true,
    message: "Quote approved",
    quote: approved,
  });
}
