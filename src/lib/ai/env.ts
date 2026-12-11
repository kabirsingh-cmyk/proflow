/**
 * OpenAI env — never commit secrets.
 * Kabir set OPENAI_API_KEY on Vercel (2026-12-11). Optional AI_MODEL override.
 */

export const DEFAULT_AI_MODEL = "gpt-4o-mini";

export function getOpenAiApiKey(): string | undefined {
  return (
    process.env.OPENAI_API_KEY?.trim() ||
    process.env.openai_api_key?.trim() ||
    // Render / Vercel short alias Kabir set
    process.env.openai_api?.trim() ||
    undefined
  );
}

export function isOpenAiConfigured(): boolean {
  return Boolean(getOpenAiApiKey());
}

export function getAiModel(): string {
  return process.env.AI_MODEL?.trim() || DEFAULT_AI_MODEL;
}

export type AiConfigStatus = {
  configured: boolean;
  model: string;
  provider: "openai";
};

export function getAiConfigStatus(): AiConfigStatus {
  return {
    configured: isOpenAiConfigured(),
    model: getAiModel(),
    provider: "openai",
  };
}
