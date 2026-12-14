/**
 * OpenAI list prices → cost_micros (USD × 1e6) for ai_runs.
 * Update when OpenAI changes public pricing.
 *
 * Verified against plan notes (2026-12-13); re-check live pricing page
 * before trusting for billing.
 */

export type ModelPrice = {
  /** USD per 1M input tokens */
  inputPer1M: number;
  /** USD per 1M output tokens */
  outputPer1M: number;
  /** USD per audio minute (transcription), if applicable */
  audioPerMinute?: number;
};

/** Keyed by model id substring / exact id. */
const PRICES: Record<string, ModelPrice> = {
  "gpt-4o-mini": { inputPer1M: 0.15, outputPer1M: 0.6 },
  "gpt-4.1-mini": { inputPer1M: 0.4, outputPer1M: 1.6 },
  "gpt-4o": { inputPer1M: 2.5, outputPer1M: 10 },
  "gpt-4.1": { inputPer1M: 2.0, outputPer1M: 8.0 },
  /** Current recommended file STT (OpenAI pricing page, ~$0.0045/min). */
  "gpt-transcribe": {
    inputPer1M: 0,
    outputPer1M: 0,
    audioPerMinute: 0.0045,
  },
  "gpt-4o-transcribe": {
    inputPer1M: 0,
    outputPer1M: 0,
    audioPerMinute: 0.006,
  },
  "gpt-4o-mini-transcribe": {
    inputPer1M: 0,
    outputPer1M: 0,
    audioPerMinute: 0.003,
  },
};

const FALLBACK: ModelPrice = { inputPer1M: 2.0, outputPer1M: 8.0 };

export function priceForModel(model: string): ModelPrice {
  const key = model.trim().toLowerCase();
  if (PRICES[key]) return PRICES[key];
  const hit = Object.keys(PRICES).find((k) => key.includes(k));
  return hit ? PRICES[hit]! : FALLBACK;
}

/** USD × 1e6 as integer micros. */
export function costMicrosForUsage(opts: {
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  audioSeconds?: number | null;
}): number {
  const price = priceForModel(opts.model);
  const inTok = Math.max(0, opts.inputTokens ?? 0);
  const outTok = Math.max(0, opts.outputTokens ?? 0);
  const audioMin = Math.max(0, (opts.audioSeconds ?? 0) / 60);
  const usd =
    (inTok / 1_000_000) * price.inputPer1M +
    (outTok / 1_000_000) * price.outputPer1M +
    audioMin * (price.audioPerMinute ?? 0);
  return Math.round(usd * 1_000_000);
}
