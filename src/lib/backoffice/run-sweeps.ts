/**
 * Run Exception propose sweeps from the shared rulebook (ai-candidates).
 * Used by /api/backoffice/cron — Render worker is a thin scheduler only.
 */

import {
  loadAiCandidates,
  type AiCandidate,
} from "@/lib/backoffice/ai-candidates";
import {
  reconcileProposals,
  type ReconcileLog,
  type ReconcileStats,
} from "@/lib/backoffice/reconcile";
import {
  isSweepName,
  SWEEP_META,
  SWEEP_NAMES,
  typesForSweeps,
  type SweepName,
} from "@/lib/backoffice/sweep-meta";
import type { BackofficeProposalType } from "@/lib/backoffice/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export type OrgSweepInput = {
  id: string;
  timeZone: string;
};

export type SweepRunResult = ReconcileStats & {
  sweep: SweepName;
  type: BackofficeProposalType;
  candidates: number;
};

function toReconcile(c: AiCandidate) {
  return {
    fingerprint: c.fingerprint,
    payload: c.payload,
    reason: c.reasonHint,
    confidence: 0.8,
    entityType: c.entityType,
    entityId: c.entityId,
  };
}

export function parseSweepNames(raw: unknown): SweepName[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw)) return null;
  const out: SweepName[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !isSweepName(item)) return null;
    out.push(item);
  }
  return out;
}

/**
 * Load shared candidates once, reconcile each requested sweep type.
 */
export async function runOrgSweeps(
  sb: SupabaseClient,
  org: OrgSweepInput,
  opts?: {
    sweeps?: SweepName[];
    sourceFlowEventId?: string | null;
    log?: ReconcileLog;
  },
): Promise<SweepRunResult[]> {
  const names = opts?.sweeps?.length ? opts.sweeps : [...SWEEP_NAMES];
  const types = typesForSweeps(names);
  const loaded = await loadAiCandidates(sb, org.id, org.timeZone, {
    mode: "sweep",
    types,
  });
  const candidates = loaded.candidates;

  const byType = new Map<BackofficeProposalType, AiCandidate[]>();
  for (const c of candidates) {
    const list = byType.get(c.type) ?? [];
    list.push(c);
    byType.set(c.type, list);
  }

  const results: SweepRunResult[] = [];
  for (const name of names) {
    const meta = SWEEP_META[name];
    const list = byType.get(meta.type) ?? [];
    const mapped = list.map(toReconcile);
    const stats = await reconcileProposals(sb, {
      orgId: org.id,
      type: meta.type,
      skill: meta.skill,
      candidates: mapped,
      createCandidates: mapped,
      // Skip expiry only for types that were truncated / unscanned (#26/#32).
      // One incomplete type must not freeze the rest of the org desk.
      complete: !loaded.incompleteTypes.has(meta.type),
      sourceFlowEventId: opts?.sourceFlowEventId ?? null,
      log: opts?.log,
    });
    results.push({
      sweep: name,
      type: meta.type,
      candidates: list.length,
      ...stats,
    });
  }
  return results;
}

export async function runFullBackofficeSweep(
  sb: SupabaseClient,
  opts?: { log?: ReconcileLog },
): Promise<{
  orgs: number;
  results: Array<{ orgId: string; sweeps: SweepRunResult[]; error?: string }>;
}> {
  const { data: orgs, error } = await sb
    .from("organizations")
    .select("id, settings");
  if (error) throw error;

  const results: Array<{
    orgId: string;
    sweeps: SweepRunResult[];
    error?: string;
  }> = [];

  for (const row of orgs ?? []) {
    const settings = row.settings as { timezone?: unknown } | null;
    const tz =
      typeof settings?.timezone === "string" && settings.timezone
        ? settings.timezone
        : "America/Los_Angeles";
    try {
      const sweeps = await runOrgSweeps(
        sb,
        { id: String(row.id), timeZone: tz },
        { log: opts?.log },
      );
      results.push({ orgId: String(row.id), sweeps });
    } catch (err) {
      results.push({
        orgId: String(row.id),
        sweeps: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { orgs: orgs?.length ?? 0, results };
}
