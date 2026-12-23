/**
 * OpenAI list prices → integer microdollars (USD × 1e6) for ai_runs and the
 * shop monthly spend cap. Update when OpenAI changes public pricing.
 *
 * Verified against OpenAI model pages on 2026-12-22:
 * gpt-4.1 $2 / $8, gpt-4.1-mini $0.40 / $1.60, gpt-4o $2.50 / $10,
 * gpt-4o-mini $0.15 / $0.60, gpt-transcribe $0.0045/min.
 * gpt-6-luna Standard short $0.10 / $0.50; long context above 272k input
 * tokens is $0.20 / $0.75 for the full request. Max output 128,000.
 */

export type ModelPrice = {
  /** USD per 1M input tokens */
  inputPer1M: number;
  /** USD per 1M output tokens */
  outputPer1M: number;
  /** USD per audio minute (transcription), if applicable */
  audioPerMinute?: number;
  /** Conservative max completion tokens when usage is missing */
  maxOutputTokens: number;
};

type ModelPriceMicros = {
  inputMicrosPer1M: number;
  outputMicrosPer1M: number;
  audioMicrosPerMinute: number;
  maxOutputTokens: number;
  /** Input tokens above this use long-context rates for the whole request. */
  longContextAfterInputTokens?: number;
  longInputMicrosPer1M?: number;
  longOutputMicrosPer1M?: number;
};

/** Keyed by model id. Longer keys must win over shorter prefixes. */
const PRICES: Record<string, ModelPriceMicros> = {
  "gpt-4.1-mini": {
    inputMicrosPer1M: 400_000,
    outputMicrosPer1M: 1_600_000,
    audioMicrosPerMinute: 0,
    maxOutputTokens: 32_768,
  },
  "gpt-4.1-nano": {
    inputMicrosPer1M: 100_000,
    outputMicrosPer1M: 400_000,
    audioMicrosPerMinute: 0,
    maxOutputTokens: 32_768,
  },
  "gpt-4.1": {
    inputMicrosPer1M: 2_000_000,
    outputMicrosPer1M: 8_000_000,
    audioMicrosPerMinute: 0,
    maxOutputTokens: 32_768,
  },
  "gpt-4o-mini-transcribe": {
    inputMicrosPer1M: 0,
    outputMicrosPer1M: 0,
    audioMicrosPerMinute: 3_000,
    maxOutputTokens: 0,
  },
  "gpt-4o-transcribe": {
    inputMicrosPer1M: 0,
    outputMicrosPer1M: 0,
    audioMicrosPerMinute: 6_000,
    maxOutputTokens: 0,
  },
  "gpt-4o-mini": {
    inputMicrosPer1M: 150_000,
    outputMicrosPer1M: 600_000,
    audioMicrosPerMinute: 0,
    maxOutputTokens: 16_384,
  },
  "gpt-4o": {
    inputMicrosPer1M: 2_500_000,
    outputMicrosPer1M: 10_000_000,
    audioMicrosPerMinute: 0,
    maxOutputTokens: 16_384,
  },
  "gpt-transcribe": {
    inputMicrosPer1M: 0,
    outputMicrosPer1M: 0,
    audioMicrosPerMinute: 4_500,
    maxOutputTokens: 0,
  },
  "gpt-6-luna": {
    inputMicrosPer1M: 100_000,
    outputMicrosPer1M: 500_000,
    audioMicrosPerMinute: 0,
    maxOutputTokens: 128_000,
    longContextAfterInputTokens: 272_000,
    longInputMicrosPer1M: 200_000,
    longOutputMicrosPer1M: 750_000,
  },
};

/** Unknown model: gpt-6.3-astra short Standard rates, so the cap cannot under-count. */
const FALLBACK: ModelPriceMicros = {
  inputMicrosPer1M: 8_000_000,
  outputMicrosPer1M: 40_000_000,
  audioMicrosPerMinute: 17_000,
  maxOutputTokens: 32_768,
};

const PRICE_KEYS = Object.keys(PRICES).sort((a, b) => b.length - a.length);

function priceMicrosForModel(model: string): ModelPriceMicros {
  const key = model.trim().toLowerCase();
  if (PRICES[key]) return PRICES[key]!;
  const hit = PRICE_KEYS.find((k) => key === k || key.startsWith(`${k}-`) || key.includes(k));
  return hit ? PRICES[hit]! : FALLBACK;
}

export function priceForModel(model: string): ModelPrice {
  const price = priceMicrosForModel(model);
  return {
    inputPer1M: price.inputMicrosPer1M / 1_000_000,
    outputPer1M: price.outputMicrosPer1M / 1_000_000,
    audioPerMinute:
      price.audioMicrosPerMinute > 0
        ? price.audioMicrosPerMinute / 1_000_000
        : undefined,
    maxOutputTokens: price.maxOutputTokens,
  };
}

function nonNegInt(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.trunc(value);
}

/** Integer micros. Ceil so a fraction of a microdollar is not dropped. */
function microsFromTokens(tokens: number, microsPer1M: number): number {
  if (tokens <= 0 || microsPer1M <= 0) return 0;
  return Math.ceil((tokens * microsPer1M) / 1_000_000);
}

function microsFromAudio(seconds: number, microsPerMinute: number): number {
  if (seconds <= 0 || microsPerMinute <= 0) return 0;
  return Math.ceil((seconds * microsPerMinute) / 60);
}

function ratesForUsage(
  price: ModelPriceMicros,
  inputTokens: number,
): { inputMicrosPer1M: number; outputMicrosPer1M: number } {
  const threshold = price.longContextAfterInputTokens;
  if (
    typeof threshold === "number" &&
    inputTokens > threshold &&
    typeof price.longInputMicrosPer1M === "number" &&
    typeof price.longOutputMicrosPer1M === "number"
  ) {
    return {
      inputMicrosPer1M: price.longInputMicrosPer1M,
      outputMicrosPer1M: price.longOutputMicrosPer1M,
    };
  }
  return {
    inputMicrosPer1M: price.inputMicrosPer1M,
    outputMicrosPer1M: price.outputMicrosPer1M,
  };
}

/** USD × 1e6 as integer micros. */
export function costMicrosForUsage(opts: {
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  audioSeconds?: number | null;
}): number {
  const price = priceMicrosForModel(opts.model);
  const inputTokens = nonNegInt(opts.inputTokens);
  const outputTokens = nonNegInt(opts.outputTokens);
  const rates = ratesForUsage(price, inputTokens);
  const micros =
    microsFromTokens(inputTokens, rates.inputMicrosPer1M) +
    microsFromTokens(outputTokens, rates.outputMicrosPer1M) +
    microsFromAudio(
      typeof opts.audioSeconds === "number" && Number.isFinite(opts.audioSeconds)
        ? Math.max(0, opts.audioSeconds)
        : 0,
      price.audioMicrosPerMinute,
    );
  return Math.trunc(micros);
}

export function maxOutputTokensForModel(model: string): number {
  return priceMicrosForModel(model).maxOutputTokens;
}

/**
 * Conservative token estimate when chat usage is missing.
 * Input: 1 token per 3 characters, plus 2,500 tokens per image.
 * Output: the model's published max completion tokens.
 */
export function estimateChatUsage(opts: {
  model: string;
  messages: unknown;
  imageCount?: number | null;
}): { prompt_tokens: number; completion_tokens: number } {
  const serialized = JSON.stringify(opts.messages ?? "");
  const chars = serialized.length;
  const images = Math.max(0, Math.trunc(opts.imageCount ?? 0));
  const prompt = Math.ceil(chars / 3) + images * 2500;
  return {
    prompt_tokens: Math.max(1, prompt),
    completion_tokens: Math.max(1, maxOutputTokensForModel(opts.model)),
  };
}

/** Wrap-up audio is capped at 3 minutes when duration is unknown. */
export const TRANSCRIBE_ESTIMATE_SECONDS = 180;

export function estimateTranscribeSeconds(
  audioSeconds: number | null | undefined,
): number {
  if (typeof audioSeconds === "number" && Number.isFinite(audioSeconds) && audioSeconds > 0) {
    return audioSeconds;
  }
  return TRANSCRIBE_ESTIMATE_SECONDS;
}
