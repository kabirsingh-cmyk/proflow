import { getAiModel, getOpenAiApiKey } from "@/lib/ai/env";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

export type OpenAiToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type OpenAiContentPart =
  | { type: "text"; text: string }
  | {
      type: "image_url";
      image_url: { url: string; detail?: "low" | "high" | "auto" };
    };

export type OpenAiMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | OpenAiContentPart[] | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
};

export type OpenAiTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type OpenAiJsonSchema = {
  name: string;
  description?: string;
  schema: Record<string, unknown>;
  strict?: boolean;
};

export type OpenAiChatResult =
  | {
      ok: true;
      message: OpenAiMessage;
      model: string;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    }
  | { ok: false; reason: string; status?: number };

/**
 * One OpenAI chat.completions turn with optional tools / json_schema.
 * Server-only — requires OPENAI_API_KEY. Prefer `runAi()` for logged calls.
 */
export async function openAiChat(opts: {
  messages: OpenAiMessage[];
  tools?: OpenAiTool[];
  toolChoice?:
    | "auto"
    | "none"
    | { type: "function"; function: { name: string } };
  temperature?: number;
  model?: string;
  jsonSchema?: OpenAiJsonSchema;
  timeoutMs?: number;
}): Promise<OpenAiChatResult> {
  const key = getOpenAiApiKey();
  if (!key) {
    return { ok: false, reason: "openai_key_missing" };
  }
  const model = opts.model?.trim() || getAiModel();

  const body: Record<string, unknown> = {
    model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.2,
  };
  if (opts.tools?.length) {
    body.tools = opts.tools;
    body.tool_choice = opts.toolChoice ?? "auto";
  }
  if (opts.jsonSchema) {
    body.response_format = {
      type: "json_schema",
      json_schema: {
        name: opts.jsonSchema.name,
        description: opts.jsonSchema.description,
        schema: opts.jsonSchema.schema,
        strict: opts.jsonSchema.strict ?? true,
      },
    };
  }

  let res: Response;
  try {
    res = await fetch(OPENAI_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "openai_fetch_failed",
    };
  }

  const json = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    choices?: Array<{ message?: OpenAiMessage }>;
    model?: string;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      prompt_tokens_details?: { cached_tokens?: number };
    };
  } | null;

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      reason: json?.error?.message || `openai_http_${res.status}`,
    };
  }

  const message = json?.choices?.[0]?.message;
  if (!message) {
    return { ok: false, reason: "openai_empty_choices" };
  }

  return {
    ok: true,
    message,
    model: json?.model || model,
    usage: json?.usage,
  };
}

const OPENAI_TRANSCRIBE_URL = "https://api.openai.com/v1/audio/transcriptions";

export type OpenAiTranscribeResult =
  | {
      ok: true;
      text: string;
      model: string;
      /** Best-effort duration from the client; OpenAI may not return seconds. */
      audioSeconds: number | null;
      usage?: {
        seconds?: number;
        input_tokens?: number;
        output_tokens?: number;
      };
    }
  | { ok: false; reason: string; status?: number };

/**
 * File transcription — multipart audio upload.
 * Default: gpt-transcribe (OpenAI’s current high-accuracy STT).
 * Override with AI_MODEL_VOICE_TRANSCRIBE. Server-only.
 */
export async function openAiTranscribe(opts: {
  file: Blob;
  filename?: string;
  model?: string;
  language?: string;
  timeoutMs?: number;
  audioSeconds?: number | null;
}): Promise<OpenAiTranscribeResult> {
  const key = getOpenAiApiKey();
  if (!key) {
    return { ok: false, reason: "openai_key_missing" };
  }
  const model =
    opts.model?.trim() ||
    process.env.AI_MODEL_VOICE_TRANSCRIBE?.trim() ||
    "gpt-transcribe";
  const form = new FormData();
  const filename = opts.filename?.trim() || "wrapup.webm";
  form.append("file", opts.file, filename);
  form.append("model", model);
  if (opts.language?.trim()) {
    form.append("language", opts.language.trim());
  }

  let res: Response;
  try {
    res = await fetch(OPENAI_TRANSCRIBE_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000),
    });
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "openai_transcribe_failed",
    };
  }

  const json = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    text?: string;
    duration?: number;
    usage?: {
      seconds?: number;
      input_tokens?: number;
      output_tokens?: number;
    };
  } | null;

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      reason: json?.error?.message || `openai_http_${res.status}`,
    };
  }

  const text = typeof json?.text === "string" ? json.text.trim() : "";
  if (!text) {
    return { ok: false, reason: "openai_empty_transcript" };
  }

  const usageSeconds =
    typeof json?.usage?.seconds === "number" && Number.isFinite(json.usage.seconds)
      ? Math.max(0, json.usage.seconds)
      : typeof json?.duration === "number" && Number.isFinite(json.duration)
        ? Math.max(0, json.duration)
        : null;
  const clientSeconds =
    typeof opts.audioSeconds === "number" && Number.isFinite(opts.audioSeconds)
      ? Math.max(0, opts.audioSeconds)
      : null;

  return {
    ok: true,
    text,
    model,
    audioSeconds: usageSeconds ?? clientSeconds,
    usage: json?.usage,
  };
}

/** Parse assistant JSON content; null if missing/invalid. */
export function parseMessageJson(
  message: OpenAiMessage,
): Record<string, unknown> | null {
  const raw =
    typeof message.content === "string"
      ? message.content
      : Array.isArray(message.content)
        ? message.content
            .filter((p): p is { type: "text"; text: string } => p.type === "text")
            .map((p) => p.text)
            .join("\n")
        : null;
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
