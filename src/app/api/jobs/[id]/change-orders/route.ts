import { NextResponse } from "next/server";
import { nextChangeOrderNumber } from "@/lib/change-orders";
import { parseMembershipRole } from "@/lib/permissions";
import { emptyQuote, type Quote } from "@/lib/quotes";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { jobFromRow, mergeQuoteStaff, quoteFromRow, quoteStaffToRow, quoteToRow } from "@/lib/workspace/mappers";
import { loadOneStaff } from "@/lib/workspace/staff-rows";

type Row = Record<string, unknown>;

function reply(
  status: number,
  body: { ok: boolean; message: string; reason?: string; quote: Quote | null },
) {
  return NextResponse.json(body, { status });
}

function isOfficeRole(role: ReturnType<typeof parseMembershipRole>): boolean {
  return role === "owner" || role === "admin" || role === "office";
}

/** Create a draft change order on a job. Office, admin, and owner only. */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, {
      ok: false,
      reason: "supabase_not_configured",
      message: "Sign in to a workspace to create a change order",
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
      message: "Sign in to create a change order",
      quote: null,
    });
  }

  const { data: jobRow, error: jobError } = await sb
    .from("jobs")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (jobError) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: jobError.message,
      quote: null,
    });
  }
  if (!jobRow) {
    return reply(404, {
      ok: false,
      reason: "not_found",
      message: "Job not found",
      quote: null,
    });
  }

  const orgId = String((jobRow as Row).organization_id);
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
      message: "Job not found",
      quote: null,
    });
  }
  if (!roles.some((role) => isOfficeRole(role))) {
    return reply(403, {
      ok: false,
      reason: "forbidden",
      message: "Only owners, admins, or office can create a change order",
      quote: null,
    });
  }

  const job = jobFromRow(jobRow as Row);
  if (job.kind !== "job") {
    return reply(400, {
      ok: false,
      reason: "not_a_job",
      message: "Change orders belong on a job",
      quote: null,
    });
  }

  const { data: quoteRows, error: quoteError } = await sb
    .from("quotes")
    .select("*")
    .eq("organization_id", orgId);
  if (quoteError) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: quoteError.message,
      quote: null,
    });
  }
  const quotes = (quoteRows ?? []).map((row) => quoteFromRow(row as Row));
  const parent =
    quotes.find(
      (quote) =>
        quote.kind !== "change_order" &&
        quote.convertedJobId === job.id &&
        quote.status === "accepted",
    ) ??
    quotes.find(
      (quote) =>
        quote.kind !== "change_order" && quote.convertedJobId === job.id,
    ) ??
    null;

  const changeOrderNumber = nextChangeOrderNumber(quotes, job.id);
  const nextNumber =
    quotes.reduce((highest, quote) => Math.max(highest, quote.number), 1039) + 1;

  const quote = emptyQuote({
    number: nextNumber,
    kind: "change_order",
    jobId: job.id,
    parentQuoteId: parent?.id ?? null,
    changeOrderNumber,
    customerId: job.customerId || parent?.customerId || "",
    siteId: job.siteId || parent?.siteId || "",
    title: `Change order for ${job.title?.trim() || job.service || "job"}`,
    taxRateBps: parent?.taxRateBps ?? 875,
    terms: parent?.terms,
    depositCents: 0,
  });
  // emptyQuote reads browser settings; the server has none, so keep the parent tax.
  quote.taxRateBps = parent?.taxRateBps ?? quote.taxRateBps;
  quote.services = quote.services.map((service) => ({
    ...service,
    tier: null,
  }));

  const { data: inserted, error: insertError } = await sb
    .from("quotes")
    .insert(quoteToRow(quote, orgId))
    .select("*")
    .maybeSingle();
  if (insertError || !inserted) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: insertError?.message || "Could not create the change order",
      quote: null,
    });
  }

  const staffRow = quoteStaffToRow(quote, orgId);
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
        message: "Could not save change order staff fields",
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

  const staff = await loadOneStaff(sb, "quote_staff", "quote_id", quote.id, orgId);
  return reply(200, {
    ok: true,
    message: "Change order created",
    quote: quoteFromRow(mergeQuoteStaff(inserted as Row, staff)),
  });
}
