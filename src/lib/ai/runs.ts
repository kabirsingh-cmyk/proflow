/**
 * Persist ai_runs / ai_outcomes. Soft-fails if tables are missing (migration
 * not applied yet) so features still work in local/demo.
 */

import { createEntityId } from "@/lib/ids";
import { createAdminClient } from "@/lib/supabase/admin";

export type AiRunStatus =
  | "ok"
  | "schema_fail"
  | "provider_error"
  | "refused"
  | "timeout";

export type AiRunRow = {
  id: string;
  organization_id: string;
  feature: string;
  prompt_version: string;
  provider: string;
  model: string;
  entity_type: string | null;
  entity_id: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  audio_seconds: number | null;
  image_count: number | null;
  cost_micros: number | null;
  latency_ms: number | null;
  status: AiRunStatus;
  error: string | null;
  output: unknown;
  created_by: string | null;
};

export type AiOutcomeKind = "accepted" | "edited" | "discarded" | "expired";

export async function insertAiRun(
  row: Omit<AiRunRow, "id"> & { id?: string },
): Promise<string | null> {
  const id = row.id ?? createEntityId("airun");
  const sb = createAdminClient();
  if (!sb) return null;
  const { error } = await sb.from("ai_runs").insert({
    id,
    organization_id: row.organization_id,
    feature: row.feature,
    prompt_version: row.prompt_version,
    provider: row.provider,
    model: row.model,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    input_tokens: row.input_tokens,
    output_tokens: row.output_tokens,
    audio_seconds: row.audio_seconds,
    image_count: row.image_count,
    cost_micros: row.cost_micros,
    latency_ms: row.latency_ms,
    status: row.status,
    error: row.error,
    output: row.output,
    created_by: row.created_by,
  });
  if (error) {
    console.error("[ai_runs] insert failed", error.message);
    return null;
  }
  return id;
}

export async function insertAiOutcome(opts: {
  organizationId: string;
  aiRunId: string;
  outcome: AiOutcomeKind;
  reasonCode?: string | null;
  reasonNote?: string | null;
  original?: unknown;
  final?: unknown;
  diffSummary?: unknown;
  decidedBy?: string | null;
}): Promise<string | null> {
  const id = createEntityId("aiout");
  const sb = createAdminClient();
  if (!sb) return null;
  const { error } = await sb.from("ai_outcomes").insert({
    id,
    organization_id: opts.organizationId,
    ai_run_id: opts.aiRunId,
    outcome: opts.outcome,
    reason_code: opts.reasonCode ?? null,
    reason_note: opts.reasonNote ?? null,
    original: opts.original ?? null,
    final: opts.final ?? null,
    diff_summary: opts.diffSummary ?? null,
    decided_by: opts.decidedBy ?? null,
  });
  if (error) {
    console.error("[ai_outcomes] insert failed", error.message);
    return null;
  }
  return id;
}
