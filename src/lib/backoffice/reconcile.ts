/**
 * Reconcile Exception proposals for one type (shared with former worker).
 * Service role only — every query filters by organization_id.
 */

import { createEntityId } from "@/lib/ids";
import type {
  BackofficeProposalType,
  BackofficeSkill,
} from "@/lib/backoffice/types";
import type { SupabaseClient } from "@supabase/supabase-js";

const TABLE = "backoffice_proposals";
const BLOCKING_STATUSES = ["pending", "confirmed", "rejected"] as const;
const AGENT = "Backoffice Agent";

export type ReconcileCandidate = {
  fingerprint: string;
  payload: Record<string, unknown>;
  reason: string;
  confidence?: number;
  entityType: string;
  entityId: string;
  related?: Record<string, unknown>;
};

export type ReconcileStats = {
  created: number;
  duplicate: number;
  blocked: number;
  expired: number;
  superseded: number;
};

export type ReconcileLog = (
  level: "info" | "warn" | "error",
  message: string,
  extra?: Record<string, unknown>,
) => void;

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function writeProposalFlowEvent(
  sb: SupabaseClient,
  kind: string,
  row: Record<string, unknown>,
  summary: string,
  related?: Record<string, unknown>,
) {
  const now = new Date().toISOString();
  const { error } = await sb.from("flow_events").insert({
    id: createEntityId("fe"),
    organization_id: row.organization_id,
    at: now,
    kind,
    entity_type: "proposal",
    entity_id: row.id,
    related: related ?? {},
    summary,
    payload: {
      proposalId: row.id,
      skill: row.skill,
      type: row.type,
      status: row.status,
      fingerprint: row.fingerprint,
      reason: row.reason,
      confidence: Number(row.confidence),
      entityType: row.entity_type,
      linkedEntityId: row.entity_id,
      orgId: row.organization_id,
    },
    source: "agent",
    verified: true,
    verified_at: now,
    created_at: now,
  });
  return error;
}

async function blockedFingerprints(
  sb: SupabaseClient,
  orgId: string,
  fingerprints: string[],
): Promise<Set<string>> {
  const blocked = new Set<string>();
  for (const part of chunk(fingerprints, 100)) {
    const { data, error } = await sb
      .from(TABLE)
      .select("fingerprint")
      .eq("organization_id", orgId)
      .in("fingerprint", part)
      .in("status", [...BLOCKING_STATUSES]);
    if (error) throw error;
    for (const row of data ?? []) {
      if (typeof row.fingerprint === "string") blocked.add(row.fingerprint);
    }
  }
  return blocked;
}

/**
 * Expire/supersede stale pending agent proposals, then create missing ones.
 * `complete === false` skips expiry (truncated candidate read).
 */
export async function reconcileProposals(
  sb: SupabaseClient,
  opts: {
    orgId: string;
    type: BackofficeProposalType;
    skill: BackofficeSkill;
    candidates: ReconcileCandidate[];
    createCandidates?: ReconcileCandidate[];
    complete: boolean;
    sourceFlowEventId?: string | null;
    log?: ReconcileLog;
  },
): Promise<ReconcileStats> {
  const {
    orgId,
    type,
    skill,
    candidates,
    complete,
    sourceFlowEventId = null,
    log = () => undefined,
  } = opts;
  const stats: ReconcileStats = {
    created: 0,
    duplicate: 0,
    blocked: 0,
    expired: 0,
    superseded: 0,
  };

  const candidateFps = new Set(candidates.map((c) => c.fingerprint));
  const candidateEntities = new Set(candidates.map((c) => c.entityId));

  if (complete) {
    const { data: pending, error } = await sb
      .from(TABLE)
      .select("id, fingerprint, entity_id")
      .eq("organization_id", orgId)
      .eq("type", type)
      .eq("source", "agent")
      .eq("status", "pending");
    if (error) throw error;

    for (const p of pending ?? []) {
      const fp = p.fingerprint as string;
      if (candidateFps.has(fp)) continue;
      const status = candidateEntities.has(p.entity_id as string)
        ? "superseded"
        : "expired";
      const { data: updated, error: upErr } = await sb
        .from(TABLE)
        .update({
          status,
          decided_at: new Date().toISOString(),
          decided_by: AGENT,
          decision_note:
            status === "superseded"
              ? "Replaced by a newer follow-up stage."
              : "Condition cleared — no longer needed.",
        })
        .eq("organization_id", orgId)
        .eq("id", p.id)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (upErr) throw upErr;
      if (!updated) continue;
      stats[status] += 1;
      const title =
        typeof (updated.payload as { title?: unknown } | null)?.title ===
        "string"
          ? (updated.payload as { title: string }).title
          : type;
      const evErr = await writeProposalFlowEvent(
        sb,
        "backoffice.proposal.expired",
        updated as Record<string, unknown>,
        `${status === "superseded" ? "Superseded" : "Expired"}: ${title}`,
      );
      if (evErr) {
        log("warn", "flow_event_write_failed", {
          proposalId: updated.id,
          error: evErr.message,
        });
      }
    }
  }

  const createList = opts.createCandidates ?? candidates;
  if (!createList.length) return stats;

  const blocked = await blockedFingerprints(
    sb,
    orgId,
    createList.map((c) => c.fingerprint),
  );

  for (const c of createList) {
    if (blocked.has(c.fingerprint)) {
      stats.blocked += 1;
      continue;
    }
    const row = {
      id: createEntityId("boprop"),
      organization_id: orgId,
      skill,
      type,
      status: "pending",
      fingerprint: c.fingerprint,
      payload: c.payload,
      reason: c.reason,
      confidence: c.confidence ?? 0.8,
      source: "agent",
      source_flow_event_id: sourceFlowEventId ?? null,
      entity_type: c.entityType,
      entity_id: c.entityId,
    };
    const { data: saved, error } = await sb
      .from(TABLE)
      .insert(row)
      .select("*")
      .single();
    if (error) {
      if (error.code === "23505") {
        stats.duplicate += 1;
        continue;
      }
      throw error;
    }
    stats.created += 1;
    const title =
      typeof c.payload.title === "string" ? c.payload.title : type;
    const evErr = await writeProposalFlowEvent(
      sb,
      "backoffice.proposal.created",
      saved as Record<string, unknown>,
      title,
      c.related,
    );
    if (evErr) {
      log("warn", "flow_event_write_failed", {
        proposalId: saved.id,
        error: evErr.message,
      });
    }
  }

  return stats;
}
