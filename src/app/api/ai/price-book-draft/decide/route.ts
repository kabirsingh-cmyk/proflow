import { NextResponse } from "next/server";
import { isFeatureFlagEnabled } from "@/lib/ai/feature-flags";
import {
  assertAiRunInOrg,
  insertAiOutcome,
  type AiOutcomeKind,
} from "@/lib/ai/runs";
import { createEntityId } from "@/lib/ids";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import type { PriceBookItemType } from "@/lib/price-book";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type DecisionAction = "accept" | "discard";

type DecisionLine = {
  draftKey: string;
  name: string;
  description: string;
  category: string;
  itemType: PriceBookItemType;
  unitCents: number;
  /** Original AI suggestion (for outcome diff). */
  original?: {
    name?: string;
    description?: string;
    category?: string;
    itemType?: string;
    suggestedUnitCents?: number;
    why?: string;
  } | null;
};

type Body = {
  organizationId?: unknown;
  aiRunId?: unknown;
  action?: unknown;
  lines?: unknown;
};

function normalizeItemType(raw: unknown): PriceBookItemType {
  if (raw === "material" || raw === "other" || raw === "labor") return raw;
  return "labor";
}

function asDecisionLine(raw: unknown): DecisionLine | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) return null;
  const unitCents =
    typeof row.unitCents === "number" && Number.isFinite(row.unitCents)
      ? Math.max(0, Math.round(row.unitCents))
      : typeof row.suggestedUnitCents === "number" &&
          Number.isFinite(row.suggestedUnitCents)
        ? Math.max(0, Math.round(row.suggestedUnitCents))
        : 0;
  const draftKey =
    typeof row.draftKey === "string" && row.draftKey.trim()
      ? row.draftKey.trim()
      : createEntityId("pbd");
  const original =
    row.original && typeof row.original === "object"
      ? (row.original as DecisionLine["original"])
      : null;
  return {
    draftKey,
    name,
    description:
      typeof row.description === "string" ? row.description.trim() : "",
    category: typeof row.category === "string" ? row.category.trim() : "",
    itemType: normalizeItemType(row.itemType),
    unitCents,
    original,
  };
}

function lineEdited(line: DecisionLine): boolean {
  const orig = line.original;
  if (!orig) return false;
  const origCents =
    typeof orig.suggestedUnitCents === "number"
      ? Math.round(orig.suggestedUnitCents)
      : null;
  if (origCents != null && origCents !== line.unitCents) return true;
  if (typeof orig.name === "string" && orig.name.trim() !== line.name)
    return true;
  if (
    typeof orig.description === "string" &&
    orig.description.trim() !== line.description
  )
    return true;
  if (
    typeof orig.category === "string" &&
    orig.category.trim() !== line.category
  )
    return true;
  if (typeof orig.itemType === "string" && orig.itemType !== line.itemType)
    return true;
  return false;
}

function draftKeyFromDiffSummary(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const key = (raw as Record<string, unknown>).draftKey;
  return typeof key === "string" && key.trim() ? key.trim() : null;
}

/**
 * Office+: accept (persist) or discard draft lines from a price_book_draft run.
 * Writes are org-scoped server-side — client catalog is not trusted as SoT.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to save price book lines",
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
  const clientAiRunId =
    typeof body.aiRunId === "string" && body.aiRunId.trim()
      ? body.aiRunId.trim()
      : null;
  const action: DecisionAction =
    body.action === "discard" ? "discard" : "accept";
  const linesRaw = Array.isArray(body.lines) ? body.lines : [];
  const lines = linesRaw
    .map(asDecisionLine)
    .filter((row): row is DecisionLine => Boolean(row));

  if (!lines.length) {
    return NextResponse.json(
      { ok: false, reason: "lines_required", error: "At least one line required" },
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

  const orgId = pick.organization_id;
  // #24: never trust client aiRunId alone — must belong to this org.
  const aiRunId = await assertAiRunInOrg({
    organizationId: orgId,
    aiRunId: clientAiRunId,
  });
  const now = new Date().toISOString();
  const acceptedIds: string[] = [];
  const doneDraftKeys: string[] = [];
  let accepted = 0;
  let edited = 0;
  let discarded = 0;
  let skippedDup = 0;

  if (action === "discard") {
    for (const line of lines) {
      discarded += 1;
      doneDraftKeys.push(line.draftKey);
      if (aiRunId) {
        await insertAiOutcome({
          organizationId: orgId,
          aiRunId,
          outcome: "discarded",
          reasonCode: "owner_discard",
          original: line.original ?? {
            name: line.name,
            suggestedUnitCents: line.unitCents,
          },
          final: null,
          diffSummary: { draftKey: line.draftKey },
          decidedBy: user.id,
        });
      }
    }
    return NextResponse.json({
      ok: true,
      action: "discard",
      accepted: 0,
      edited: 0,
      discarded,
      itemIds: [],
      doneDraftKeys,
    });
  }

  // Reject blank / $0 before any inserts.
  const zeroPriced = lines.filter((line) => line.unitCents <= 0);
  if (zeroPriced.length) {
    return NextResponse.json(
      {
        ok: false,
        reason: "zero_price",
        error: `Reject blank/$0 prices — fix ${zeroPriced.length} line${
          zeroPriced.length === 1 ? "" : "s"
        } before accepting`,
        accepted: 0,
        edited: 0,
        discarded: 0,
        itemIds: [],
        doneDraftKeys: [],
      },
      { status: 400 },
    );
  }

  // Idempotent retry: draftKeys already accepted/edited for this run.
  const alreadyDone = new Set<string>();
  if (aiRunId) {
    const { data: priorOutcomes } = await sb
      .from("ai_outcomes")
      .select("outcome, diff_summary")
      .eq("organization_id", orgId)
      .eq("ai_run_id", aiRunId)
      .in("outcome", ["accepted", "edited"]);
    for (const row of priorOutcomes ?? []) {
      const key = draftKeyFromDiffSummary(row.diff_summary);
      if (key) alreadyDone.add(key);
    }
  }

  // Accept path: insert org-scoped rows. Never trust client ids for org.
  for (const line of lines) {
    if (alreadyDone.has(line.draftKey)) {
      skippedDup += 1;
      doneDraftKeys.push(line.draftKey);
      continue;
    }

    const id = createEntityId("pbi");
    const wasEdited = lineEdited(line);
    const outcome: AiOutcomeKind = wasEdited ? "edited" : "accepted";

    const rowBase = {
      id,
      organization_id: orgId,
      name: line.name,
      description: line.description,
      category: line.category,
      unit_cents: line.unitCents,
      item_type: line.itemType,
      is_seed: false,
      archived: false,
      created_at: now,
      updated_at: now,
    };

    let { error } = await sb.from("price_book_items").insert({
      ...rowBase,
      source: "ai_draft",
    });

    // Soft-fail if migration not applied yet (source column missing).
    if (
      error &&
      /source|column/i.test(error.message) &&
      /does not exist|schema cache/i.test(error.message)
    ) {
      ({ error } = await sb.from("price_book_items").insert(rowBase));
    }

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          reason: "insert_failed",
          error: error.message,
          accepted,
          edited,
          discarded,
          skippedDup,
          itemIds: acceptedIds,
          doneDraftKeys,
        },
        { status: 500 },
      );
    }

    acceptedIds.push(id);
    doneDraftKeys.push(line.draftKey);
    alreadyDone.add(line.draftKey);
    if (wasEdited) edited += 1;
    else accepted += 1;

    if (aiRunId) {
      await insertAiOutcome({
        organizationId: orgId,
        aiRunId,
        outcome,
        reasonCode: wasEdited ? "owner_edit_before_accept" : "owner_accept",
        original: line.original ?? null,
        final: {
          id,
          name: line.name,
          description: line.description,
          category: line.category,
          itemType: line.itemType,
          unitCents: line.unitCents,
          source: "ai_draft",
        },
        diffSummary: {
          draftKey: line.draftKey,
          price_changed: wasEdited,
        },
        decidedBy: user.id,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    action: "accept",
    accepted,
    edited,
    discarded: 0,
    skippedDup,
    itemIds: acceptedIds,
    doneDraftKeys,
  });
}
