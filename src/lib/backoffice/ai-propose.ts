/**
 * OpenAI tool-calling → pending backoffice proposals.
 * Model may only select from preloaded org candidates (see ai-candidates.ts).
 */

import { getAiModel } from "@/lib/ai/env";
import { runAi } from "@/lib/ai/run";
import type { OpenAiTool } from "@/lib/ai/openai";
import {
  loadAiCandidates,
  type AiCandidate,
} from "@/lib/backoffice/ai-candidates";
import type { BackofficeProposalType } from "@/lib/backoffice/types";
import { createEntityId } from "@/lib/ids";
import type { SupabaseClient } from "@supabase/supabase-js";

const AI_PROPOSE_PROMPT_VERSION = "backoffice_propose_v1";

const TABLE = "backoffice_proposals";
const BLOCKING = ["pending", "confirmed", "rejected"] as const;

const PROPOSE_TOOL: OpenAiTool = {
  type: "function",
  function: {
    name: "create_backoffice_proposal",
    description:
      "Create a pending Backoffice Agent proposal for the office Exception desk. Only use candidateId values from the provided candidate list. Do not invent ids.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        candidateId: {
          type: "string",
          description: "Exact `id` field from a candidate in the user message",
        },
        reason: {
          type: "string",
          description: "Short office-readable reason (1–2 sentences)",
        },
        confidence: {
          type: "number",
          description: "0–1 confidence; typically 0.55–0.9",
        },
      },
      required: ["candidateId", "reason"],
    },
  },
};

export type AiProposeResult =
  | {
      ok: true;
      mode: "openai";
      model: string;
      created: number;
      skipped: number;
      blocked: number;
      proposedTypes: BackofficeProposalType[];
      assistantNote: string | null;
    }
  | {
      ok: true;
      mode: "offline";
      model: null;
      created: 0;
      message: string;
    }
  | { ok: false; reason: string; error?: string };

function flowEventId(): string {
  return createEntityId("fe");
}

async function writeCreatedFlow(
  sb: SupabaseClient,
  orgId: string,
  row: {
    id: string;
    skill: string;
    type: string;
    status: string;
    fingerprint: string;
    reason: string;
    confidence: number;
    entity_type: string | null;
    entity_id: string | null;
  },
  summary: string,
) {
  const now = new Date().toISOString();
  await sb.from("flow_events").insert({
    id: flowEventId(),
    organization_id: orgId,
    at: now,
    kind: "backoffice.proposal.created",
    entity_type: "proposal",
    entity_id: row.id,
    related: {},
    summary,
    payload: {
      proposalId: row.id,
      skill: row.skill,
      type: row.type,
      status: row.status,
      fingerprint: row.fingerprint,
      reason: row.reason,
      confidence: row.confidence,
      entityType: row.entity_type,
      linkedEntityId: row.entity_id,
      orgId,
      via: "openai",
    },
    source: "agent",
    verified: true,
    verified_at: now,
    created_at: now,
  });
}

async function insertFromCandidate(
  sb: SupabaseClient,
  orgId: string,
  candidate: AiCandidate,
  reason: string,
  confidence: number,
  aiRunId: string | null,
): Promise<"created" | "duplicate" | "blocked" | "error"> {
  const { data: existing } = await sb
    .from(TABLE)
    .select("id, status")
    .eq("organization_id", orgId)
    .eq("fingerprint", candidate.fingerprint)
    .in("status", [...BLOCKING])
    .maybeSingle();
  if (existing) {
    return existing.status === "pending" ? "duplicate" : "blocked";
  }

  const row: Record<string, unknown> = {
    id: createEntityId("boprop"),
    organization_id: orgId,
    skill: candidate.skill,
    type: candidate.type,
    status: "pending",
    fingerprint: candidate.fingerprint,
    payload: candidate.payload,
    reason: reason.trim() || candidate.reasonHint,
    confidence: Math.min(1, Math.max(0, confidence)),
    source: "agent",
    source_flow_event_id: null,
    entity_type: candidate.entityType,
    entity_id: candidate.entityId,
    created_at: new Date().toISOString(),
    decided_at: null,
    decided_by: null,
    decision_note: null,
  };
  // Only set when migration F2 is applied + run logged (omit if null).
  if (aiRunId) row.ai_run_id = aiRunId;

  const { error } = await sb.from(TABLE).insert(row);
  if (error) {
    if (error.code === "23505") return "duplicate";
    console.error("[backoffice/ai-propose] insert failed", error);
    return "error";
  }

  const title =
    typeof candidate.payload.title === "string"
      ? candidate.payload.title
      : candidate.type;
  await writeCreatedFlow(
    sb,
    orgId,
    {
      id: String(row.id),
      skill: String(row.skill),
      type: String(row.type),
      status: String(row.status),
      fingerprint: String(row.fingerprint),
      reason: String(row.reason),
      confidence: Number(row.confidence),
      entity_type:
        typeof row.entity_type === "string" ? row.entity_type : null,
      entity_id: typeof row.entity_id === "string" ? row.entity_id : null,
    },
    `AI proposed: ${title}`,
  ).catch((err) => {
    console.error("[backoffice/ai-propose] flow event failed", err);
  });

  return "created";
}

/**
 * Run OpenAI propose for one org. Caller must ensure office+ auth.
 * When OPENAI_API_KEY is missing, returns offline mode (no fake AI).
 */
export async function runAiPropose(opts: {
  sb: SupabaseClient;
  orgId: string;
  timeZone?: string;
  /** Cap how many tool calls we honor this run. */
  maxProposals?: number;
}): Promise<AiProposeResult> {
  const { sb, orgId, timeZone = "America/Los_Angeles", maxProposals = 8 } =
    opts;

  let candidates: AiCandidate[];
  try {
    const loaded = await loadAiCandidates(sb, orgId, timeZone, {
      mode: "ask",
    });
    candidates = loaded.candidates;
  } catch (err) {
    return {
      ok: false,
      reason:
        err instanceof Error ? err.message : "failed_loading_candidates",
    };
  }

  // Drop fingerprints already pending/confirmed/rejected before spending
  // tokens (worker + desk sync often already filed the same cards).
  if (candidates.length) {
    const fps = [...new Set(candidates.map((c) => c.fingerprint))];
    const blocked = new Set<string>();
    for (let i = 0; i < fps.length; i += 100) {
      const part = fps.slice(i, i + 100);
      const { data, error } = await sb
        .from(TABLE)
        .select("fingerprint")
        .eq("organization_id", orgId)
        .in("fingerprint", part)
        .in("status", [...BLOCKING]);
      if (error) {
        return { ok: false, reason: error.message || "blocked_lookup_failed" };
      }
      for (const row of data ?? []) {
        if (typeof row.fingerprint === "string") blocked.add(row.fingerprint);
      }
    }
    candidates = candidates.filter((c) => !blocked.has(c.fingerprint));
  }

  if (!candidates.length) {
    return {
      ok: true,
      mode: "openai",
      model: getAiModel(),
      created: 0,
      skipped: 0,
      blocked: 0,
      proposedTypes: [],
      assistantNote: "No candidate exceptions in this org right now.",
    };
  }

  const byId = new Map(candidates.map((c) => [c.id, c]));
  const catalog = candidates
    .map(
      (c) =>
        `- candidateId=${c.id}\n  type=${c.type}\n  ${c.summary}\n  hint=${c.reasonHint}`,
    )
    .join("\n");

  const chat = await runAi({
    feature: "backoffice_propose",
    promptVersion: AI_PROPOSE_PROMPT_VERSION,
    organizationId: orgId,
    createdBy: "office",
    requireJson: false,
    messages: [
      {
        role: "system",
        content: [
          "You are the Jobsflow Backoffice Agent proposer for one HVAC/service shop.",
          "You only create pending proposals for a human Exception desk — you never send email, move money, or mutate inventory.",
          "Call create_backoffice_proposal once per exception worth the office's time.",
          "Only use candidateId values from the list. Skip noise. Prefer high-value billing and follow-ups.",
          "If nothing is worth proposing, call no tools and say so briefly.",
        ].join(" "),
      },
      {
        role: "user",
        content: `Org ${orgId} candidates (${candidates.length}):\n${catalog}\n\nPropose up to ${maxProposals} pending exceptions.`,
      },
    ],
    tools: [PROPOSE_TOOL],
    toolChoice: "auto",
  });

  if (!chat.ok) {
    if (chat.reason === "openai_key_missing") {
      return {
        ok: true,
        mode: "offline",
        model: null,
        created: 0,
        message:
          "OPENAI_API_KEY is not set — AI propose is offline. Worker heuristics / inventory suggestions still apply.",
      };
    }
    return { ok: false, reason: chat.reason, error: chat.error };
  }

  const toolCalls = chat.message.tool_calls ?? [];
  let created = 0;
  let skipped = 0;
  let blocked = 0;
  const proposedTypes: BackofficeProposalType[] = [];
  const seen = new Set<string>();

  for (const call of toolCalls.slice(0, maxProposals)) {
    if (call.function?.name !== "create_backoffice_proposal") {
      skipped += 1;
      continue;
    }
    let args: {
      candidateId?: string;
      reason?: string;
      confidence?: number;
    };
    try {
      args = JSON.parse(call.function.arguments || "{}") as typeof args;
    } catch {
      skipped += 1;
      continue;
    }
    const candidateId = args.candidateId?.trim();
    if (!candidateId || seen.has(candidateId)) {
      skipped += 1;
      continue;
    }
    seen.add(candidateId);
    const candidate = byId.get(candidateId);
    if (!candidate) {
      skipped += 1;
      continue;
    }
    const confidence =
      typeof args.confidence === "number" && Number.isFinite(args.confidence)
        ? args.confidence
        : 0.7;
    const result = await insertFromCandidate(
      sb,
      orgId,
      candidate,
      args.reason || candidate.reasonHint,
      confidence,
      chat.aiRunId,
    );
    if (result === "created") {
      created += 1;
      proposedTypes.push(candidate.type);
    } else if (result === "blocked") blocked += 1;
    else skipped += 1;
  }

  return {
    ok: true,
    mode: "openai",
    model: chat.model,
    created,
    skipped,
    blocked,
    proposedTypes,
    assistantNote:
      typeof chat.message.content === "string" ? chat.message.content : null,
  };
}
