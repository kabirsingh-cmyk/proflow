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
import { costMicrosForUsage } from "@/lib/ai/pricing";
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
  const orgId = opts.organizationId?.trim() || null;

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
          input_tokens: chat.usage?.prompt_tokens ?? null,
          output_tokens: chat.usage?.completion_tokens ?? null,
          audio_seconds: opts.audioSeconds ?? null,
          image_count: opts.imageCount ?? null,
          cost_micros: costMicrosForUsage({
            model: chat.model,
            inputTokens: chat.usage?.prompt_tokens,
            outputTokens: chat.usage?.completion_tokens,
            audioSeconds: opts.audioSeconds,
          }),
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

  const costMicros = costMicrosForUsage({
    model: chat.model,
    inputTokens: chat.usage?.prompt_tokens,
    outputTokens: chat.usage?.completion_tokens,
    audioSeconds: opts.audioSeconds,
  });

  const aiRunId = orgId
    ? await insertAiRun({
        organization_id: orgId,
        feature: opts.feature,
        prompt_version: opts.promptVersion,
        provider: "openai",
        model: chat.model,
        entity_type: opts.entityType ?? null,
        entity_id: opts.entityId ?? null,
        input_tokens: chat.usage?.prompt_tokens ?? null,
        output_tokens: chat.usage?.completion_tokens ?? null,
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
