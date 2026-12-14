/**
 * Logged transcription — mirrors runAi() persistence for audio STT.
 * Cost from audio duration (gpt-transcribe is priced per minute).
 */

import { costMicrosForUsage } from "@/lib/ai/pricing";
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
  const result = await openAiTranscribe({
    file: opts.file,
    filename: opts.filename,
    model: opts.model,
    language: opts.language,
    timeoutMs: opts.timeoutMs,
    audioSeconds: opts.audioSeconds,
  });
  const latencyMs = Date.now() - started;
  const orgId = opts.organizationId?.trim() || null;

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

  const audioSeconds = result.audioSeconds;
  const costMicros = costMicrosForUsage({
    model: result.model,
    audioSeconds,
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
        input_tokens: null,
        output_tokens: null,
        audio_seconds: audioSeconds,
        image_count: null,
        cost_micros: costMicros,
        latency_ms: latencyMs,
        status: "ok",
        error: null,
        output: {
          textChars: result.text.length,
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
