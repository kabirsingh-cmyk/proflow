import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import { getOrGenerateCustomerMemory } from "@/lib/ai/customer-memory";
import {
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  organizationId?: unknown;
  customerId?: unknown;
  force?: unknown;
};

/**
 * Org members (tech + office): get or regenerate #8 customer memory summary.
 * Read-only display — no propose→confirm. Cached per customer fingerprint.
 * `force: true` re-runs the model only when facts match and outside the
 * short server cooldown; casual refresh omits force and stays on cache.
 * Cache hits and empty-context responses work without OPENAI_API_KEY.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to load customer memory",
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

  const customerId =
    typeof body.customerId === "string" ? body.customerId.trim() : "";
  if (!customerId) {
    return NextResponse.json(
      { ok: false, reason: "customer_required", error: "customerId required" },
      { status: 400 },
    );
  }

  const requestedOrg =
    typeof body.organizationId === "string" ? body.organizationId.trim() : "";
  const force = body.force === true;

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

  const result = await getOrGenerateCustomerMemory({
    sb,
    organizationId: pick.organization_id,
    customerId,
    createdBy: user.id,
    force,
  });

  if (!result.ok) {
    const fallbackStatus =
      result.reason === "customer_not_found"
        ? 404
        : result.reason === "openai_key_missing"
          ? 503
          : 422;
    const fallbackError =
      result.reason === "openai_key_missing"
        ? "OPENAI_API_KEY is not configured"
        : result.reason;
    const mapped = openAiRouteFailure(
      result.reason,
      fallbackError,
      fallbackStatus,
    );
    return NextResponse.json(
      {
        ok: false,
        reason: result.reason,
        error: mapped.error,
        aiRunId: result.aiRunId,
      },
      { status: mapped.status },
    );
  }

  return NextResponse.json({
    ok: true,
    summary: result.summary,
    lines: result.lines,
    cached: result.cached,
    empty: result.empty,
    throttled: Boolean(result.throttled),
    aiRunId: result.aiRunId,
    model: result.model,
    generatedAt: result.generatedAt,
    fingerprint: result.fingerprint,
  });
}
