import { NextResponse } from "next/server";
import { insertAiOutcome } from "@/lib/ai/runs";
import {
  isOfficeOrAbove,
  parseMembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Record ai_outcomes for invoice.reply_triage Confirm / Dismiss.
 * Domain writes (pause reminders) stay in the client confirm path.
 */

type Body = {
  proposalId?: unknown;
  outcome?: unknown;
  organizationId?: unknown;
  aiRunId?: unknown;
  classification?: unknown;
  proposedAction?: unknown;
  decidedBy?: unknown;
};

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

  let body: Body = {};
  try {
    body = (await readJsonBody(request)) as Body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const proposalId =
    typeof body.proposalId === "string" ? body.proposalId.trim() : "";
  const outcomeRaw = typeof body.outcome === "string" ? body.outcome : "";
  const outcome =
    outcomeRaw === "accepted" ||
    outcomeRaw === "edited" ||
    outcomeRaw === "discarded" ||
    outcomeRaw === "expired"
      ? outcomeRaw
      : null;
  if (!proposalId || !outcome) {
    return NextResponse.json(
      { ok: false, error: "proposalId and outcome required" },
      { status: 400 },
    );
  }

  const { data: proposal, error } = await sb
    .from("backoffice_proposals")
    .select("id, organization_id, type, payload, ai_run_id")
    .eq("id", proposalId)
    .maybeSingle();
  if (error || !proposal) {
    return NextResponse.json({ ok: false, error: "Proposal not found" }, { status: 404 });
  }
  if (proposal.type !== "invoice.reply_triage") {
    return NextResponse.json(
      { ok: false, error: "Not a reply triage proposal" },
      { status: 400 },
    );
  }

  const orgId = String(proposal.organization_id);
  const { data: memberships } = await sb
    .from("organization_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("organization_id", orgId);
  const roles = (memberships ?? [])
    .map((row) => parseMembershipRole(row.role))
    .filter((role): role is NonNullable<typeof role> => role !== null);
  if (!roles.some((role) => isOfficeOrAbove(role))) {
    return NextResponse.json({ ok: false, error: "Office+ required" }, { status: 403 });
  }

  // Prefer the proposal's stored run. Client aiRunId is only used when the
  // proposal has none (legacy); never override a stored run (bug #24).
  const proposalRun =
    typeof proposal.ai_run_id === "string" && proposal.ai_run_id.trim()
      ? proposal.ai_run_id.trim()
      : null;
  const clientRun =
    typeof body.aiRunId === "string" && body.aiRunId.trim()
      ? body.aiRunId.trim()
      : null;
  const aiRunId = proposalRun ?? clientRun;
  if (!aiRunId) {
    return NextResponse.json({ ok: true, skipped: "no_ai_run" });
  }

  const payload =
    proposal.payload && typeof proposal.payload === "object"
      ? (proposal.payload as Record<string, unknown>)
      : {};

  const outcomeId = await insertAiOutcome({
    organizationId: orgId,
    aiRunId,
    outcome,
    reasonCode:
      outcome === "discarded" ? "office_dismiss" : "office_confirm",
    reasonNote:
      typeof body.proposedAction === "string"
        ? body.proposedAction
        : typeof payload.proposedAction === "string"
          ? payload.proposedAction
          : null,
    original: {
      classification: payload.classification ?? body.classification ?? null,
      proposedAction: payload.proposedAction ?? body.proposedAction ?? null,
      summary: payload.summary ?? null,
    },
    final:
      outcome === "discarded"
        ? null
        : {
            proposedAction: payload.proposedAction ?? body.proposedAction ?? null,
          },
    decidedBy:
      typeof body.decidedBy === "string"
        ? body.decidedBy
        : user.email || user.id,
  });

  return NextResponse.json({ ok: true, outcomeId });
}
