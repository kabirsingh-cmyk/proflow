import { NextResponse } from "next/server";
import { insertAiOutcome } from "@/lib/ai/runs";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Record what the office did with an AI draft (ai_outcomes): accepted,
 * edited or discarded. The run is read with the caller's session, so RLS
 * (office+ on the run's org) decides who may record; the insert itself uses
 * the service role like ai_runs. One outcome per run — repeats are skipped.
 */

const OUTCOMES = new Set(["accepted", "edited", "discarded"]);
const MAX_JSON_CHARS = 20_000;

function boundedJson(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  try {
    return JSON.stringify(value).length <= MAX_JSON_CHARS
      ? value
      : { truncated: true };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return null;
  }
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true, skipped: "no_supabase" });
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await readJsonBody(request)) as Record<string, unknown>;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const aiRunId = typeof body.aiRunId === "string" ? body.aiRunId.trim() : "";
  const outcome = typeof body.outcome === "string" ? body.outcome : "";
  if (!aiRunId || !OUTCOMES.has(outcome)) {
    return NextResponse.json(
      { ok: false, error: "aiRunId and outcome required" },
      { status: 400 },
    );
  }

  // RLS: only office+ of the run's org can see it.
  const { data: run } = await sb
    .from("ai_runs")
    .select("id, organization_id")
    .eq("id", aiRunId)
    .maybeSingle();
  if (!run) {
    return NextResponse.json({ ok: false, error: "AI run not found" }, { status: 404 });
  }
  const { data: existing } = await sb
    .from("ai_outcomes")
    .select("id")
    .eq("ai_run_id", aiRunId)
    .limit(1);
  if (existing?.length) {
    return NextResponse.json({ ok: true, skipped: "already_recorded" });
  }

  const outcomeId = await insertAiOutcome({
    organizationId: String(run.organization_id),
    aiRunId,
    outcome: outcome as "accepted" | "edited" | "discarded",
    reasonCode: typeof body.reasonCode === "string" ? body.reasonCode.slice(0, 80) : null,
    reasonNote: typeof body.reasonNote === "string" ? body.reasonNote.slice(0, 500) : null,
    original: boundedJson(body.original),
    final: outcome === "discarded" ? null : boundedJson(body.final),
    diffSummary: boundedJson(body.diffSummary),
    decidedBy: user.email || user.id,
  });
  return NextResponse.json({ ok: true, outcomeId });
}
