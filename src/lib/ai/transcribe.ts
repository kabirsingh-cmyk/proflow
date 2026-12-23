/**
 * Logged transcription — mirrors runAi() persistence for audio STT.
 * Cost from audio duration (gpt-transcribe is priced per minute).
 */

import {
  assertOpenAiSpendAllowed,
  recordOpenAiSpendMicros,
} from "@/lib/ai/openai-spend-cap";
import {
  TRANSCRIBE_ESTIMATE_SECONDS,
  costMicrosForUsage,
} from "@/lib/ai/pricing";
import { openAiTranscribe } from "@/lib/ai/openai";
import { insertAiRun, type AiRunStatus } from "@/lib/ai/runs";

export const VOICE_TRANSCRIBE_PROMPT_VERSION = "voice_transcribe_v1";

export type RunAiTranscribeResult =
  | {
      ok: true;
      text: string;
      model: string;
      audioSeconds: number | null;
      latencyMs: number;
      costMicros: number;
      aiRunId: string | null;
    }
  | {
      ok: false;
      reason: string;
      error?: string;
      status?: AiRunStatus;
      latencyMs: number;
      aiRunId: string | null;
    };

function classifyError(reason: string): AiRunStatus {
  const r = reason.toLowerCase();
  if (r.includes("timeout") || r.includes("aborted")) return "timeout";
  if (r.includes("refus") || r.includes("content_policy")) return "refused";
  return "provider_error";
}

function positiveSeconds(value: number | null | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return null;
}

/**
 * Per-minute models need a duration. Token usage alone is not a duration.
 * Prefer OpenAI seconds, then client seconds, then the 180-second estimate.
 */
export function billedTranscribeSeconds(opts: {
  openaiSeconds?: number | null;
  clientSeconds?: number | null;
}): { seconds: number; estimated: boolean } {
  const openai = positiveSeconds(opts.openaiSeconds);
  if (openai != null) return { seconds: openai, estimated: false };
  const client = positiveSeconds(opts.clientSeconds);
  if (client != null) return { seconds: client, estimated: false };
  return { seconds: TRANSCRIBE_ESTIMATE_SECONDS, estimated: true };
}

/**
 * Transcribe audio and insert an `ai_runs` row (soft-fail if tables missing).
 */
export async function runAiTranscribe(opts: {
  organizationId: string | null | undefined;
  entityType?: string | null;
  entityId?: string | null;
  createdBy?: string | null;
  file: Blob;
  filename?: string;
  audioSeconds?: number | null;
  model?: string;
  language?: string;
  timeoutMs?: number;
}): Promise<RunAiTranscribeResult> {
  const started = Date.now();
  const orgId = opts.organizationId?.trim() || null;

  const gate = await assertOpenAiSpendAllowed(orgId);
  if (!gate.ok) {
    return {
      ok: false,
      reason: gate.reason,
      error: gate.error,
      latencyMs: Date.now() - started,
      aiRunId: null,
    };
  }

  const result = await openAiTranscribe({
    file: opts.file,
    filename: opts.filename,
    model: opts.model,
    language: opts.language,
    timeoutMs: opts.timeoutMs,
    audioSeconds: opts.audioSeconds,
  });
  const latencyMs = Date.now() - started;

  if (!result.ok) {
    const status = classifyError(result.reason);
    const aiRunId = orgId
      ? await insertAiRun({
          organization_id: orgId,
          feature: "voice_transcribe",
          prompt_version: VOICE_TRANSCRIBE_PROMPT_VERSION,
          provider: "openai",
          model:
            opts.model?.trim() ||
            process.env.AI_MODEL_VOICE_TRANSCRIBE?.trim() ||
            "gpt-transcribe",
          entity_type: opts.entityType ?? null,
          entity_id: opts.entityId ?? null,
          input_tokens: null,
          output_tokens: null,
          audio_seconds: opts.audioSeconds ?? null,
          image_count: null,
          cost_micros: null,
          latency_ms: latencyMs,
          status,
          error: result.reason,
          output: null,
          created_by: opts.createdBy ?? null,
        })
      : null;
    return {
      ok: false,
      reason: result.reason,
      status,
      latencyMs,
      aiRunId,
    };
  }

  const billed = billedTranscribeSeconds({
    openaiSeconds: result.audioSeconds,
    clientSeconds: opts.audioSeconds,
  });
  const usedEstimate = billed.estimated;
  const audioSeconds = billed.seconds;
  const costMicros = costMicrosForUsage({
    model: result.model,
    inputTokens: result.usage?.input_tokens,
    outputTokens: result.usage?.output_tokens,
    audioSeconds,
  });
  await recordOpenAiSpendMicros({
    organizationId: gate.organizationId,
    periodMonth: gate.periodMonth,
    costMicros,
  });

  const aiRunId = orgId
    ? await insertAiRun({
        organization_id: orgId,
        feature: "voice_transcribe",
        prompt_version: VOICE_TRANSCRIBE_PROMPT_VERSION,
        provider: "openai",
        model: result.model,
        entity_type: opts.entityType ?? null,
        entity_id: opts.entityId ?? null,
        input_tokens: result.usage?.input_tokens ?? null,
        output_tokens: result.usage?.output_tokens ?? null,
        audio_seconds: audioSeconds,
        image_count: null,
        cost_micros: costMicros,
        latency_ms: latencyMs,
        status: "ok",
        error: null,
        output: {
          textChars: result.text.length,
          estimatedCost: usedEstimate,
          // Do not store full transcript (may contain customer PII).
        },
        created_by: opts.createdBy ?? null,
      })
    : null;

  return {
    ok: true,
    text: result.text,
    model: result.model,
    audioSeconds,
    latencyMs,
    costMicros,
    aiRunId,
  };
}
