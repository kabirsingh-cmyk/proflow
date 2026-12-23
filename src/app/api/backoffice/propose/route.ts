import { NextResponse } from "next/server";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import { runAiPropose } from "@/lib/backoffice/ai-propose";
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
};

/**
 * Office+ trigger: OpenAI chooses pending proposals from org candidates.
 * Without OPENAI_API_KEY returns mode=offline (no fake AI).
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to run AI propose",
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

  const rows = memberships ?? [];
  if (!rows.length) {
    return NextResponse.json(
      { ok: false, reason: "no_org", error: "No workspace membership" },
      { status: 401 },
    );
  }

  type Mem = { organization_id: string; role: MembershipRole };
  const parsed: Mem[] = [];
  for (const row of rows) {
    const role = parseMembershipRole(row.role);
    if (!role) continue;
    parsed.push({ organization_id: row.organization_id as string, role });
  }

  const pick =
    (requestedOrg
      ? parsed.find((m) => m.organization_id === requestedOrg)
      : null) ?? parsed[0];
  if (!pick) {
    return NextResponse.json(
      { ok: false, reason: "org_not_member", error: "Not a member of that org" },
      { status: 403 },
    );
  }
  if (!isOfficeOrAbove(pick.role)) {
    return NextResponse.json(
      {
        ok: false,
        reason: "forbidden",
        error: "Only owners, admins, or office can run AI propose",
      },
      { status: 403 },
    );
  }

  if (!isOpenAiConfigured()) {
    return NextResponse.json({
      ok: true,
      mode: "offline",
      model: null,
      created: 0,
      message:
        "OPENAI_API_KEY is not set on this deploy — AI propose is offline. Heuristics / worker sweeps still apply.",
    });
  }

  const { data: orgRow } = await sb
    .from("organizations")
    .select("settings")
    .eq("id", pick.organization_id)
    .maybeSingle();
  const settings = (orgRow?.settings ?? {}) as { timezone?: string };
  const timeZone =
    typeof settings.timezone === "string" && settings.timezone
      ? settings.timezone
      : "America/Los_Angeles";

  const result = await runAiPropose({
    sb,
    orgId: pick.organization_id,
    timeZone,
  });

  if (!result.ok) {
    const mapped = openAiRouteFailure(
      result.reason,
      result.error || result.reason,
      502,
    );
    return NextResponse.json(
      { ok: false, reason: result.reason, error: mapped.error },
      { status: mapped.status },
    );
  }

  return NextResponse.json(result);
}
