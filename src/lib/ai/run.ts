/**
 * Logged AI call wrapper — every feature should go through here.
 */

import { getAiModelForFeature } from "@/lib/ai/env";
import {
  openAiChat,
  parseMessageJson,
  type OpenAiJsonSchema,
  type OpenAiMessage,
  type OpenAiTool,
} from "@/lib/ai/openai";
import {
  assertOpenAiSpendAllowed,
  recordOpenAiSpendMicros,
} from "@/lib/ai/openai-spend-cap";
import { costMicrosForUsage, estimateChatUsage } from "@/lib/ai/pricing";
import { insertAiRun, type AiRunStatus } from "@/lib/ai/runs";

export type RunAiOk = {
  ok: true;
  model: string;
  message: OpenAiMessage;
  /** Parsed JSON when jsonSchema was requested (or content looks like JSON). */
  json: Record<string, unknown> | null;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  latencyMs: number;
  costMicros: number;
  /** Null when org missing or persist soft-failed. */
  aiRunId: string | null;
};

export type RunAiErr = {
  ok: false;
  reason: string;
  error?: string;
  status?: AiRunStatus;
  latencyMs: number;
  aiRunId: string | null;
};

export type RunAiResult = RunAiOk | RunAiErr;

function classifyProviderError(reason: string): AiRunStatus {
  const r = reason.toLowerCase();
  if (r.includes("timeout") || r.includes("aborted")) return "timeout";
  if (r.includes("refus") || r.includes("content_policy")) return "refused";
  return "provider_error";
}

function usageTokens(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
}): { inputTokens: number; outputTokens: number } | null {
  const input = usage?.prompt_tokens;
  const output = usage?.completion_tokens;
  if (
    typeof input === "number" &&
    Number.isFinite(input) &&
    typeof output === "number" &&
    Number.isFinite(output)
  ) {
    return {
      inputTokens: Math.max(0, Math.trunc(input)),
      outputTokens: Math.max(0, Math.trunc(output)),
    };
  }
  return null;
}

/**
 * Chat completion + optional json_schema, always attempting an ai_runs row
 * when organizationId is set.
 */
export async function runAi(opts: {
  feature: string;
  promptVersion: string;
  organizationId: string | null | undefined;
  entityType?: string | null;
  entityId?: string | null;
  createdBy?: string | null;
  messages: OpenAiMessage[];
  tools?: OpenAiTool[];
  toolChoice?:
    | "auto"
    | "none"
    | { type: "function"; function: { name: string } };
  jsonSchema?: OpenAiJsonSchema;
  temperature?: number;
  model?: string;
  imageCount?: number;
  audioSeconds?: number;
  timeoutMs?: number;
  /** When jsonSchema is set, schema parse failure → schema_fail status. */
  requireJson?: boolean;
}): Promise<RunAiResult> {
  const model =
    opts.model?.trim() || getAiModelForFeature(opts.feature);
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

  const chat = await openAiChat({
    messages: opts.messages,
    tools: opts.tools,
    toolChoice: opts.toolChoice,
    jsonSchema: opts.jsonSchema,
    temperature: opts.temperature,
    model,
    timeoutMs: opts.timeoutMs,
  });
  const latencyMs = Date.now() - started;

  if (!chat.ok) {
    const status = classifyProviderError(chat.reason);
    const aiRunId = orgId
      ? await insertAiRun({
          organization_id: orgId,
          feature: opts.feature,
          prompt_version: opts.promptVersion,
          provider: "openai",
          model,
          entity_type: opts.entityType ?? null,
          entity_id: opts.entityId ?? null,
          input_tokens: null,
          output_tokens: null,
          audio_seconds: opts.audioSeconds ?? null,
          image_count: opts.imageCount ?? null,
          cost_micros: null,
          latency_ms: latencyMs,
          status,
          error: chat.reason,
          output: null,
          created_by: opts.createdBy ?? null,
        })
      : null;
    return {
      ok: false,
      reason: chat.reason,
      status,
      latencyMs,
      aiRunId,
    };
  }

  const reported = usageTokens(chat.usage);
  const estimated = reported
    ? null
    : estimateChatUsage({
        model: chat.model,
        messages: opts.messages,
        imageCount: opts.imageCount,
      });
  const inputTokens = reported?.inputTokens ?? estimated?.prompt_tokens ?? 0;
  const outputTokens =
    reported?.outputTokens ?? estimated?.completion_tokens ?? 0;
  const costMicros = costMicrosForUsage({
    model: chat.model,
    inputTokens,
    outputTokens,
    audioSeconds: opts.audioSeconds,
  });
  await recordOpenAiSpendMicros({
    organizationId: gate.organizationId,
    periodMonth: gate.periodMonth,
    costMicros,
  });

  const json = parseMessageJson(chat.message);
  const requireJson = opts.requireJson ?? Boolean(opts.jsonSchema);
  if (requireJson && !json) {
    const aiRunId = orgId
      ? await insertAiRun({
          organization_id: orgId,
          feature: opts.feature,
          prompt_version: opts.promptVersion,
          provider: "openai",
          model: chat.model,
          entity_type: opts.entityType ?? null,
          entity_id: opts.entityId ?? null,
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          audio_seconds: opts.audioSeconds ?? null,
          image_count: opts.imageCount ?? null,
          cost_micros: costMicros,
          latency_ms: latencyMs,
          status: "schema_fail",
          error: "unparseable_json",
          output: {
            content:
              typeof chat.message.content === "string"
                ? chat.message.content.slice(0, 2000)
                : null,
          },
          created_by: opts.createdBy ?? null,
        })
      : null;
    return {
      ok: false,
      reason: "schema_fail",
      status: "schema_fail",
      latencyMs,
      aiRunId,
    };
  }

  const aiRunId = orgId
    ? await insertAiRun({
        organization_id: orgId,
        feature: opts.feature,
        prompt_version: opts.promptVersion,
        provider: "openai",
        model: chat.model,
        entity_type: opts.entityType ?? null,
        entity_id: opts.entityId ?? null,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        audio_seconds: opts.audioSeconds ?? null,
        image_count: opts.imageCount ?? null,
        cost_micros: costMicros,
        latency_ms: latencyMs,
        status: "ok",
        error: null,
        output: json ?? { tool_calls: chat.message.tool_calls ?? null },
        created_by: opts.createdBy ?? null,
      })
    : null;

  return {
    ok: true,
    model: chat.model,
    message: chat.message,
    json,
    usage: chat.usage,
    latencyMs,
    costMicros,
    aiRunId,
  };
}
