/**
 * Ask JobsFlow action tool: create_proposal.
 * Only types with Exception-desk confirm paths. Payload rebuilt from the
 * shared rulebook candidates (same fingerprints as Ask AI / cron) — the model
 * cannot invent money/stock writes.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { ASK_CONFIRMABLE_TYPES } from "@/lib/ai/ask-jobsflow/tools";
import type { AskProposalCreated } from "@/lib/ai/ask-jobsflow/types";
import { safeInternalPath } from "@/lib/auth/safe-path";
import {
  loadAiCandidates,
  type AiCandidate,
} from "@/lib/backoffice/ai-candidates";
import type { BackofficeProposalType } from "@/lib/backoffice/types";
import { createEntityId } from "@/lib/ids";

const TABLE = "backoffice_proposals";
const BLOCKING = ["pending", "confirmed", "rejected"] as const;

function isConfirmableType(type: string): type is BackofficeProposalType {
  return (ASK_CONFIRMABLE_TYPES as string[]).includes(type);
}

function proposalHref(candidate: AiCandidate): string {
  if (candidate.entityType === "invoice" && candidate.entityId) {
    return `/invoices/${candidate.entityId}`;
  }
  if (candidate.entityType === "quote" && candidate.entityId) {
    return `/quotes/${candidate.entityId}`;
  }
  if (candidate.entityType === "job" && candidate.entityId) {
    return `/jobs/${candidate.entityId}`;
  }
  if (candidate.entityType === "price_book_item" && candidate.entityId) {
    return `/price-book/${candidate.entityId}`;
  }
  if (candidate.entityType === "expense" || candidate.type === "expense.categorize_propose") {
    return "/time?tab=receipts";
  }
  if (candidate.type === "expense.job_cost_gap_flag") {
    const jobId = candidate.payload.jobId;
    if (typeof jobId === "string" && jobId) return `/jobs/${jobId}`;
  }
  if (candidate.type === "price.margin_drift") {
    const bookId = candidate.payload.priceBookItemId;
    if (typeof bookId === "string" && bookId) return `/price-book/${bookId}`;
  }
  return "/?tab=insights#exception-desk";
}

function candidateMatchesEntity(
  candidate: AiCandidate,
  entityId: string,
): boolean {
  if (candidate.entityId === entityId) return true;
  const p = candidate.payload;
  for (const key of [
    "invoiceId",
    "quoteId",
    "jobId",
    "assessmentId",
    "partsRequestId",
    "priceBookItemId",
    "itemId",
    "inboundMessageId",
    "memberId",
    "expenseId",
  ]) {
    if (p[key] === entityId) return true;
  }
  return false;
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
    id: createEntityId("fe"),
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
      via: "ask_jobsflow",
    },
    source: "agent",
    verified: true,
    verified_at: now,
    created_at: now,
  });
}

export type CreateProposalToolResult = {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  proposal?: AskProposalCreated;
  href?: string | null;
};

/**
 * Resolve an eligible rulebook candidate for (type, entityId) and insert
 * a pending proposal. Office must Confirm on the Exception desk.
 */
export async function executeCreateProposal(opts: {
  sb: SupabaseClient;
  orgId: string;
  type: string;
  entityId: string;
  reason: string;
  confidence?: number;
  aiRunId?: string | null;
  timeZone?: string;
  /** When false (tech role), refuse. */
  canPropose: boolean;
}): Promise<CreateProposalToolResult> {
  if (!opts.canPropose) {
    return {
      ok: false,
      summary: "Only office, admin, or owner can create proposals",
      data: { error: "forbidden" },
    };
  }

  const type = opts.type.trim();
  const entityId = opts.entityId.trim();
  const reason = opts.reason.trim();
  if (!type || !entityId || !reason) {
    return {
      ok: false,
      summary: "type, entityId, and reason are required",
      data: { error: "invalid_args" },
    };
  }
  if (!isConfirmableType(type)) {
    return {
      ok: false,
      summary: `Type ${type} has no confirm path — cannot propose`,
      data: { error: "type_not_confirmable", type },
    };
  }

  let candidates: AiCandidate[];
  try {
    const loaded = await loadAiCandidates(opts.sb, opts.orgId, opts.timeZone, {
      types: [type],
      mode: "ask",
    });
    candidates = loaded.candidates;
  } catch (err) {
    return {
      ok: false,
      summary:
        err instanceof Error ? err.message : "failed_loading_candidates",
      data: { error: "candidates_failed" },
    };
  }

  const match = candidates.find((c) => candidateMatchesEntity(c, entityId));
  if (!match) {
    return {
      ok: false,
      summary: `No eligible ${type} candidate for entity ${entityId} right now (rules may not apply, or already proposed)`,
      data: {
        error: "no_eligible_candidate",
        type,
        entityId,
        candidateCount: candidates.length,
      },
    };
  }

  const { data: existing } = await opts.sb
    .from(TABLE)
    .select("id, status")
    .eq("organization_id", opts.orgId)
    .eq("fingerprint", match.fingerprint)
    .in("status", [...BLOCKING])
    .maybeSingle();
  if (existing) {
    return {
      ok: false,
      summary:
        existing.status === "pending"
          ? `Proposal already pending (${existing.id}) — open Exception desk`
          : `Fingerprint already ${existing.status} — not re-proposing`,
      data: {
        error: existing.status === "pending" ? "duplicate" : "blocked",
        proposalId: existing.id,
        status: existing.status,
      },
      href: "/?tab=insights#exception-desk",
    };
  }

  const confidence =
    typeof opts.confidence === "number" && Number.isFinite(opts.confidence)
      ? Math.min(1, Math.max(0, opts.confidence))
      : 0.7;

  const row: Record<string, unknown> = {
    id: createEntityId("boprop"),
    organization_id: opts.orgId,
    skill: match.skill,
    type: match.type,
    status: "pending",
    fingerprint: match.fingerprint,
    payload: match.payload,
    reason: reason || match.reasonHint,
    confidence,
    source: "agent",
    source_flow_event_id: null,
    entity_type: match.entityType,
    entity_id: match.entityId,
    created_at: new Date().toISOString(),
    decided_at: null,
    decided_by: null,
    decision_note: null,
  };
  if (opts.aiRunId) row.ai_run_id = opts.aiRunId;

  const { error } = await opts.sb.from(TABLE).insert(row);
  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        summary: "Proposal already pending for this fingerprint",
        data: { error: "duplicate" },
        href: "/?tab=insights#exception-desk",
      };
    }
    console.error("[ask-jobsflow] create_proposal insert failed", error);
    return {
      ok: false,
      summary: error.message || "insert_failed",
      data: { error: "insert_failed" },
    };
  }

  const title =
    typeof match.payload.title === "string"
      ? match.payload.title
      : match.type;
  await writeCreatedFlow(
    opts.sb,
    opts.orgId,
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
    `Ask JobsFlow proposed: ${title}`,
  ).catch((err) => {
    console.error("[ask-jobsflow] flow event failed", err);
  });

  const href = proposalHref(match);
  const proposal: AskProposalCreated = {
    id: String(row.id),
    type: match.type,
    reason: String(row.reason),
    href: "/?tab=insights#exception-desk",
  };

  return {
    ok: true,
    summary: `Created pending proposal ${proposal.id} (${match.type}) — confirm on Exception desk`,
    data: {
      proposalId: proposal.id,
      type: match.type,
      skill: match.skill,
      fingerprint: match.fingerprint,
      entityHref: href,
      exceptionDesk: "/?tab=insights#exception-desk",
    },
    proposal,
    href: "/?tab=insights#exception-desk",
  };
}

export function executeSuggestNavigate(args: Record<string, unknown>): {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  href?: string | null;
  path?: string;
} {
  const path = typeof args.path === "string" ? args.path.trim() : "";
  const label =
    typeof args.label === "string" && args.label.trim()
      ? args.label.trim()
      : path;
  if (!safeInternalPath(path, "") || path.includes("://")) {
    return {
      ok: false,
      summary: "path must be an app-relative path starting with /",
      data: { error: "invalid_path" },
    };
  }
  return {
    ok: true,
    summary: `Navigate suggestion: ${label}`,
    data: { path, label },
    href: path,
    path,
  };
}
