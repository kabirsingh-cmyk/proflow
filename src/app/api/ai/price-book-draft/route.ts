import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { isFeatureFlagEnabled } from "@/lib/ai/feature-flags";
import { loadOrgPriceBookItems } from "@/lib/ai/load-org-price-book";
import {
  draftPriceBook,
  type PriceBookDraftMode,
} from "@/lib/ai/price-book-draft";
import { insertAiOutcome } from "@/lib/ai/runs";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  organizationId?: unknown;
  trades?: unknown;
  serviceArea?: unknown;
  laborRateCents?: unknown;
  pastedSheet?: unknown;
  mode?: unknown;
  /** Prior draft run to mark discarded after a successful re-draft (#18 / #18b / #42). */
  supersedeAiRunId?: unknown;
};

/**
 * Office+: draft a cold-start price book. Nothing is saved until /decide.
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
        error: "Sign in to a workspace to draft a price book",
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

  const requestedOrg =
    typeof body.organizationId === "string" ? body.organizationId.trim() : "";
  const trades = Array.isArray(body.trades)
    ? body.trades
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim())
        .filter(Boolean)
    : typeof body.trades === "string"
      ? body.trades
          .split(/[,;\n]+/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];
  const serviceArea =
    typeof body.serviceArea === "string" ? body.serviceArea.trim() : "";
  const laborRateCents =
    typeof body.laborRateCents === "number" &&
    Number.isFinite(body.laborRateCents)
      ? Math.round(body.laborRateCents)
      : null;
  const pastedSheet =
    typeof body.pastedSheet === "string" ? body.pastedSheet : "";
  const mode: PriceBookDraftMode =
    body.mode === "sheet_only" ? "sheet_only" : "suggest";
  const supersedeAiRunId =
    typeof body.supersedeAiRunId === "string" && body.supersedeAiRunId.trim()
      ? body.supersedeAiRunId.trim()
      : null;

  if (!trades.length) {
    return NextResponse.json(
      {
        ok: false,
        reason: "trades_required",
        error: "Pick at least one trade",
      },
      { status: 400 },
    );
  }
  if (laborRateCents == null || laborRateCents <= 0) {
    return NextResponse.json(
      {
        ok: false,
        reason: "labor_rate_required",
        error: "Set a shop labor rate (Business settings) before drafting",
      },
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

  const flagOn = await isFeatureFlagEnabled(
    sb,
    "ai_price_book_draft",
    pick.organization_id,
  );
  if (!flagOn) {
    return NextResponse.json(
      {
        ok: false,
        reason: "feature_disabled",
        error: "Cold-start price book AI is off for this workspace",
      },
      { status: 403 },
    );
  }

  const bookLoad = await loadOrgPriceBookItems(sb, pick.organization_id);
  const existingNames = bookLoad.ok
    ? bookLoad.items.map((item) => item.name)
    : [];

  const drafted = await draftPriceBook({
    organizationId: pick.organization_id,
    trades,
    serviceArea,
    laborRateCents,
    pastedSheet: pastedSheet || null,
    mode,
    existingNames,
    createdBy: user.id,
  });

  if (!drafted.ok) {
    // Bug #42: leave the prior run untouched when re-draft fails so the
    // on-screen draft stays the sole outcome (no discarded+accepted later).
    const mapped = openAiRouteFailure(
      drafted.reason,
      drafted.reason === "sheet_required"
        ? "Paste a price sheet for sheet-only mode"
        : drafted.reason === "no_draft_lines"
          ? "Model returned no draft lines"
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

  // Only supersede after the new draft succeeds (#42).
  if (supersedeAiRunId) {
    await insertAiOutcome({
      organizationId: pick.organization_id,
      aiRunId: supersedeAiRunId,
      outcome: "discarded",
      reasonCode: "re_draft",
      reasonNote: "Superseded by a new price-book draft",
      decidedBy: user.email || user.id,
    });
  }

  return NextResponse.json({
    ok: true,
    lines: drafted.lines,
    aiRunId: drafted.aiRunId,
    model: drafted.model,
    estimateDisclaimer: drafted.estimateDisclaimer,
  });
}
