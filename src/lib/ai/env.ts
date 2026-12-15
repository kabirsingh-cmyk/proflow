/**
 * OpenAI env — never commit secrets.
 * Kabir set OPENAI_API_KEY on Vercel (2026-12-11). Optional AI_MODEL override.
 * Per-feature: AI_MODEL_<FEATURE> e.g. AI_MODEL_QUOTE_GBB.
 *
 * Default workhorse is gpt-4.1 (structured drafts / office AI). Mini is opt-in
 * via AI_MODEL or AI_MODEL_<FEATURE>. Transcription defaults separately
 * (see openAiTranscribe → gpt-transcribe).
 */

/** Solid workhorse for chat/json_schema features. */
export const DEFAULT_AI_MODEL = "gpt-4.1";

/**
 * Per-feature defaults when AI_MODEL_<FEATURE> is unset.
 * Wins over the global AI_MODEL so a leftover mini env doesn't downgrade
 * money-path features.
 */
const FEATURE_DEFAULT_MODELS: Record<string, string> = {
  voice_wrapup: "gpt-4.1",
  quote_gbb: "gpt-4.1",
  invoice_chase: "gpt-4.1",
  invoice_reply_triage: "gpt-4.1",
  /** #7 cold-start book — mini-class is fine (Kabir 2026-12-13). */
  price_book_draft: "gpt-4.1-mini",
  /** #6 receipt-line → item match — mini-class (plan default). */
  receipt_line_match: "gpt-4.1-mini",
  /** #2 data plate vision — mini-class (plan default). */
  data_plate: "gpt-4.1-mini",
  /** #8 customer memory — mini-class (≈ $0.002/regen). */
  customer_memory: "gpt-4.1-mini",
  /** Customer list photo/PDF extract — mini-class vision/text. */
  customer_import: "gpt-4.1-mini",
  /** #15+#17 Ask JobsFlow — mini-class with tools (plan default). */
  ask_jobsflow: "gpt-4.1-mini",
};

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
  const slug = feature.trim().toLowerCase();
  const segment = slug
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (segment) {
    const specific = process.env[`AI_MODEL_${segment}`]?.trim();
    if (specific) return specific;
  }
  const featureDefault = FEATURE_DEFAULT_MODELS[slug];
  if (featureDefault) return featureDefault;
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
