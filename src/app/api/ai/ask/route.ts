import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiSpendBlockStatus } from "@/lib/ai/openai-spend-cap";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { runAskJobsFlow, type AskChatMessage } from "@/lib/ai/ask-jobsflow";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { capAskMessages } from "@/lib/ai/ask-limits";
import {
  ASK_JSON_BODY_MAX_BYTES,
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readJsonBody,
} from "@/lib/json-body";

type Body = {
  organizationId?: unknown;
  message?: unknown;
  messages?: unknown;
  timeZone?: unknown;
};

/**
 * Ask JobsFlow (#15+#17): org-scoped chat with fixed read tools + create_proposal.
 * Office and above only: the answers can hold prices.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to use Ask JobsFlow",
      },
      { status: 503 },
    );
  }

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
    body = (await readJsonBody(request, ASK_JSON_BODY_MAX_BYTES)) as Body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }

  const requestedOrg =
    typeof body.organizationId === "string" ? body.organizationId.trim() : "";
  const clientTimeZone =
    typeof body.timeZone === "string" && body.timeZone.trim()
      ? body.timeZone.trim()
      : "";

  const rawMessages: AskChatMessage[] = [];
  if (Array.isArray(body.messages)) {
    for (const raw of body.messages) {
      if (!raw || typeof raw !== "object") continue;
      const role = (raw as { role?: unknown }).role;
      const content = (raw as { content?: unknown }).content;
      if (
        (role === "user" || role === "assistant") &&
        typeof content === "string" &&
        content.trim()
      ) {
        rawMessages.push({ role, content: content.trim() });
      }
    }
  }
  if (
    typeof body.message === "string" &&
    body.message.trim() &&
    !rawMessages.some((m) => m.role === "user" && m.content === body.message)
  ) {
    rawMessages.push({ role: "user", content: body.message.trim() });
  }
  const messages = capAskMessages(rawMessages);

  if (!messages.length) {
    return NextResponse.json(
      { ok: false, reason: "empty_message", error: "message required" },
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

  // Its tools read invoices, quotes and prices, which techs don't see.
  if (!isOfficeOrAbove(pick.role)) {
    return NextResponse.json(
      { ok: false, reason: "forbidden", error: "Ask JobsFlow is for the office" },
      { status: 403 },
    );
  }

  const { data: orgRow } = await sb
    .from("organizations")
    .select("settings")
    .eq("id", pick.organization_id)
    .maybeSingle();
  const settings = (orgRow?.settings ?? {}) as { timezone?: unknown };
  const orgTimeZone =
    typeof settings.timezone === "string" && settings.timezone.trim()
      ? settings.timezone.trim()
      : "";
  const timeZone = orgTimeZone || clientTimeZone || "America/Los_Angeles";

  const result = await runAskJobsFlow({
    sb,
    organizationId: pick.organization_id,
    userId: user.id,
    messages,
    canPropose: true,
    timeZone,
  });

  if (!result.ok) {
    const status =
      openAiSpendBlockStatus(result.reason) ??
      (result.reason === "openai_key_missing"
        ? 503
        : result.reason === "empty_message"
          ? 400
          : 422);
    return NextResponse.json(
      {
        ok: false,
        reason: result.reason,
        error: result.error,
        aiRunIds: result.aiRunIds,
        latencyMs: result.latencyMs,
      },
      { status },
    );
  }

  return NextResponse.json({
    ok: true,
    answer: result.answer,
    model: result.model,
    toolsUsed: result.toolsUsed,
    proposals: result.proposals,
    navigations: result.navigations,
    aiRunIds: result.aiRunIds,
    latencyMs: result.latencyMs,
    canPropose: true,
  });
}
