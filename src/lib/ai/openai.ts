import { getAiModel, getOpenAiApiKey } from "@/lib/ai/env";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

export type OpenAiToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type OpenAiMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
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

export type OpenAiChatResult =
  | {
      ok: true;
      message: OpenAiMessage;
      model: string;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    }
  | { ok: false; reason: string; status?: number };

/**
 * One OpenAI chat.completions turn with optional tools.
 * Server-only — requires OPENAI_API_KEY.
 */
export async function openAiChat(opts: {
  messages: OpenAiMessage[];
  tools?: OpenAiTool[];
  toolChoice?: "auto" | "none" | { type: "function"; function: { name: string } };
  temperature?: number;
}): Promise<OpenAiChatResult> {
  const key = getOpenAiApiKey();
  if (!key) {
    return { ok: false, reason: "openai_key_missing" };
  }
  const model = getAiModel();

  const body: Record<string, unknown> = {
    model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.2,
  };
  if (opts.tools?.length) {
    body.tools = opts.tools;
    body.tool_choice = opts.toolChoice ?? "auto";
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
      signal: AbortSignal.timeout(45_000),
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
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      reason:
        json?.error?.message ||
        `openai_http_${res.status}`,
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
