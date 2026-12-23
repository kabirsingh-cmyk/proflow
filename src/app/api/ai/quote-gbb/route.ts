import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { loadOrgPriceBookItems } from "@/lib/ai/load-org-price-book";
import { draftQuoteGbb } from "@/lib/ai/quote-gbb";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import {
  emptyService,
  parseQuoteTier,
  type Quote,
  type QuoteService,
  type QuoteStatus,
} from "@/lib/quotes";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  organizationId?: unknown;
  quote?: unknown;
  // Client price-book catalogs are ignored — server loads price_book_items.
  contextNote?: unknown;
};

function asQuoteService(raw: unknown): QuoteService | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const itemType =
    row.itemType === "material" || row.itemType === "other"
      ? row.itemType
      : "labor";
  return emptyService({
    id: typeof row.id === "string" ? row.id : undefined,
    name: typeof row.name === "string" ? row.name : "",
    description: typeof row.description === "string" ? row.description : "",
    quantity: typeof row.quantity === "number" ? row.quantity : 1,
    unitCents: typeof row.unitCents === "number" ? row.unitCents : 0,
    scheduleNote:
      typeof row.scheduleNote === "string" ? row.scheduleNote : "",
    priceBookItemId:
      typeof row.priceBookItemId === "string" ? row.priceBookItemId : null,
    itemType,
    optional: row.optional === true,
    tier: parseQuoteTier(row.tier),
  });
}

function asQuote(raw: unknown): Quote | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  if (!id) return null;
  const servicesRaw = Array.isArray(row.services) ? row.services : [];
  const services = servicesRaw
    .map(asQuoteService)
    .filter((s): s is QuoteService => Boolean(s));
  const status = (
    typeof row.status === "string" ? row.status : "draft"
  ) as QuoteStatus;
  return {
    id,
    number: typeof row.number === "number" ? row.number : 0,
    customerId: typeof row.customerId === "string" ? row.customerId : "",
    siteId: typeof row.siteId === "string" ? row.siteId : "",
    status,
    title: typeof row.title === "string" ? row.title : "",
    services,
    customerMessage:
      typeof row.customerMessage === "string" ? row.customerMessage : "",
    privateNotes:
      typeof row.privateNotes === "string" ? row.privateNotes : "",
    terms: typeof row.terms === "string" ? row.terms : "",
    validUntil: typeof row.validUntil === "string" ? row.validUntil : null,
    depositCents: typeof row.depositCents === "number" ? row.depositCents : 0,
    taxRateBps: typeof row.taxRateBps === "number" ? row.taxRateBps : 0,
    sentVia: null,
    convertedJobId: null,
    sentAt: null,
    acceptedAt: null,
    declinedAt: null,
    approvedVia: null,
    approvedByUserId: null,
    approvedMethod: null,
    approvedByName: null,
    approvalNote: null,
    activity: [],
    createdAt:
      typeof row.createdAt === "string"
        ? row.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof row.updatedAt === "string"
        ? row.updatedAt
        : new Date().toISOString(),
  };
}

/**
 * Office+: draft Good/Better/Best lines for a quote from the org price book.
 * Price book is loaded server-side from `price_book_items` (client catalog ignored).
 */
export async function POST(request: Request) {
  if (!isOpenAiConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "openai_key_missing",
        error: "OPENAI_API_KEY is not configured",
      },
      { status: 503 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to draft tiers",
      },
      { status: 503 },
    );
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json(
      { ok: false, reason: "not_signed_in", error: "Sign in required" },
      { status: 401 },
    );
  }

  const limited = await enforceOpenAiRateLimit();
  if (limited) return limited;

  let body: Body = {};
  try {
    body = (await readJsonBody(request)) as Body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }

  const quote = asQuote(body.quote);
  const requestedOrg =
    typeof body.organizationId === "string" ? body.organizationId.trim() : "";
  const contextNote =
    typeof body.contextNote === "string" ? body.contextNote.trim() : "";

  if (!quote) {
    return NextResponse.json(
      { ok: false, reason: "quote_required", error: "quote required" },
      { status: 400 },
    );
  }

  const { data: memberships, error: memErr } = await sb
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id);
  if (memErr) {
    return NextResponse.json(
      { ok: false, reason: "membership_lookup_failed", error: memErr.message },
      { status: 500 },
    );
  }

  const parsed: Array<{ organization_id: string; role: MembershipRole }> = [];
  for (const row of memberships ?? []) {
    const role = parseMembershipRole(row.role);
    if (!role) continue;
    parsed.push({ organization_id: row.organization_id as string, role });
  }
  if (!parsed.length) {
    return NextResponse.json(
      { ok: false, reason: "no_org", error: "No workspace membership" },
      { status: 401 },
    );
  }

  const pick =
    (requestedOrg
      ? parsed.find((m) => m.organization_id === requestedOrg)
      : null) ?? parsed[0]!;
  if (!isOfficeOrAbove(pick.role)) {
    return NextResponse.json(
      { ok: false, reason: "forbidden", error: "Office role required" },
      { status: 403 },
    );
  }

  const bookLoad = await loadOrgPriceBookItems(sb, pick.organization_id);
  if (!bookLoad.ok) {
    return NextResponse.json(
      {
        ok: false,
        reason: "price_book_load_failed",
        error: bookLoad.reason,
      },
      { status: 500 },
    );
  }
  const priceBook = bookLoad.items;

  const drafted = await draftQuoteGbb({
    organizationId: pick.organization_id,
    quote,
    priceBook,
    createdBy: user.id,
    contextNote: contextNote || null,
  });

  if (!drafted.ok) {
    const mapped = openAiRouteFailure(
      drafted.reason,
      drafted.reason === "empty_price_book"
        ? "Add price book items before drafting tiers"
        : drafted.reason === "no_priced_lines"
          ? "Model returned no book-priced lines"
          : drafted.reason,
    );
    return NextResponse.json(
      {
        ok: false,
        reason: drafted.reason,
        error: mapped.error,
        aiRunId: drafted.aiRunId,
      },
      { status: mapped.status },
    );
  }

  return NextResponse.json({
    ok: true,
    services: drafted.services,
    unmatched: drafted.unmatched,
    droppedTiers: drafted.droppedTiers,
    aiRunId: drafted.aiRunId,
    model: drafted.model,
  });
}
