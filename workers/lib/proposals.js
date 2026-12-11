/**
 * Proposal writes for the Backoffice Agent worker (service role).
 *
 * Service role bypasses RLS: every query here filters by organization_id.
 * Idempotency:
 *  - partial unique index (organization_id, fingerprint) where status='pending'
 *    → a concurrent/duplicate insert fails with 23505 and is skipped;
 *  - a fingerprint already confirmed or rejected is never re-proposed;
 *  - expired/superseded do not block (the condition came back).
 */

import { randomUUID } from "node:crypto";

const TABLE = "backoffice_proposals";
const BLOCKING_STATUSES = ["pending", "confirmed", "rejected"];
const AGENT = "Backoffice Agent";

export function proposalId() {
  return `boprop_${randomUUID().replace(/-/g, "")}`;
}

function flowEventId() {
  return `fe_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Mirrors flowEmitBackofficeProposal (src/lib/flow/emitters.ts). */
async function writeProposalFlowEvent(sb, kind, row, summary, related) {
  const now = new Date().toISOString();
  const { error } = await sb.from("flow_events").insert({
    id: flowEventId(),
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

async function blockedFingerprints(sb, orgId, fingerprints) {
  const blocked = new Set();
  for (const part of chunk(fingerprints, 100)) {
    const { data, error } = await sb
      .from(TABLE)
      .select("fingerprint")
      .eq("organization_id", orgId)
      .in("fingerprint", part)
      .in("status", BLOCKING_STATUSES);
    if (error) throw error;
    for (const row of data) blocked.add(row.fingerprint);
  }
  return blocked;
}

/**
 * Reconcile one sweep's output for one org:
 *  1. expire (or supersede) this type's pending agent proposals whose
 *     fingerprint is no longer a candidate;
 *  2. create candidates not already pending / decided.
 *
 * `complete` = the candidate query saw every matching row. When false
 * (row cap hit) step 1 is skipped so a truncated read never expires
 * valid proposals.
 */
export async function reconcileProposals(sb, opts) {
  const { orgId, type, skill, candidates, complete, sourceFlowEventId, log } =
    opts;
  const stats = { created: 0, duplicate: 0, blocked: 0, expired: 0, superseded: 0 };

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

    for (const p of pending) {
      if (candidateFps.has(p.fingerprint)) continue;
      const status = candidateEntities.has(p.entity_id) ? "superseded" : "expired";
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
      if (!updated) continue; // office decided it meanwhile
      stats[status] += 1;
      const evErr = await writeProposalFlowEvent(
        sb,
        "backoffice.proposal.expired",
        updated,
        `${status === "superseded" ? "Superseded" : "Expired"}: ${updated.payload?.title ?? type}`,
      );
      if (evErr) log("warn", "flow_event_write_failed", { proposalId: updated.id, error: evErr.message });
    }
  }

  // Full `candidates` drive expiry/supersede. Optional `createCandidates`
  // lets OpenAI thin the create set without clearing still-valid conditions.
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
      id: proposalId(),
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
    // Not transactional with the insert: a crash between the two loses the
    // audit event, never the proposal. Logged so it is visible.
    const evErr = await writeProposalFlowEvent(
      sb,
      "backoffice.proposal.created",
      saved,
      c.payload.title,
      c.related,
    );
    if (evErr) log("warn", "flow_event_write_failed", { proposalId: saved.id, error: evErr.message });
  }

  return stats;
}
