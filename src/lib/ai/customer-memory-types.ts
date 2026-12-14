/**
 * Client-safe types / constants for #8 customer memory (no OpenAI / runAi).
 */

export const CUSTOMER_MEMORY_FEATURE = "customer_memory";

/** Bump when the system prompt or schema shape changes (invalidates cache). */
export const CUSTOMER_MEMORY_PROMPT_VERSION = "customer_memory_v2";

/** Min gap between forced AI regenerations for the same customer (ms). */
export const CUSTOMER_MEMORY_FORCE_COOLDOWN_MS = 90_000;

export type CustomerMemorySummary = {
  summary: string;
  lines: string[];
};

export type CustomerMemoryPayload = {
  ok: true;
  summary: string;
  lines: string[];
  cached: boolean;
  empty?: boolean;
  /** Present when force regen was refused by cooldown. */
  throttled?: boolean;
  aiRunId: string | null;
  model: string | null;
  generatedAt: string | null;
  fingerprint: string;
};

export type CustomerMemoryError = {
  ok: false;
  reason: string;
  error: string;
  aiRunId?: string | null;
};
