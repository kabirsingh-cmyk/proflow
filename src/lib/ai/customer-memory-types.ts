/**
 * Client-safe types / constants for #8 customer memory (no OpenAI / runAi).
 */

export const CUSTOMER_MEMORY_FEATURE = "customer_memory";

/** Bump when the system prompt or schema shape changes (invalidates cache). */
export const CUSTOMER_MEMORY_PROMPT_VERSION = "customer_memory_v1";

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
