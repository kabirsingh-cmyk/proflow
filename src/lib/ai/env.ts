/**
 * OpenAI env — never commit secrets.
 * Kabir set OPENAI_API_KEY on Vercel (2026-12-11). Optional AI_MODEL override.
 * Per-feature: AI_MODEL_<FEATURE> e.g. AI_MODEL_QUOTE_GBB.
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

/** Feature slug → env key segment: quote_gbb → QUOTE_GBB */
export function getAiModelForFeature(feature: string): string {
  const segment = feature
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (segment) {
    const specific = process.env[`AI_MODEL_${segment}`]?.trim();
    if (specific) return specific;
  }
  return getAiModel();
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
