/**
 * #6 — LLM receipt-line → inventory / price-book match when no SKU link.
 * Precision over recall: abstain when unsure (plan bar ≥ 95% precision).
 *
 * Cached via ai_runs.entity_id so unchanged lines do not re-burn OpenAI
 * (esp. on 15‑min sweeps — cron stays rules/cache only).
 */

import { runAi } from "@/lib/ai/run";
import type { OpenAiJsonSchema } from "@/lib/ai/openai";
import type { SupabaseClient } from "@supabase/supabase-js";

export const RECEIPT_LINE_MATCH_FEATURE = "receipt_line_match";
export const RECEIPT_LINE_MATCH_PROMPT_VERSION = "receipt_line_match_v1";

export type ReceiptLineMatchCandidate = {
  id: string;
  kind: "inventory" | "price_book";
  label: string;
  sku?: string;
};

export type ReceiptLineMatchInput = {
  organizationId: string;
  /** Stable id for cache key (expense id + line identity). */
  expenseId?: string;
  description: string;
  productCode?: string;
  vendor?: string;
  amountCents?: number | null;
  quantity?: number | null;
  candidates: ReceiptLineMatchCandidate[];
};

export type ReceiptLineMatchResult =
  | {
      ok: true;
      matched: true;
      candidateId: string;
      confidence: number;
      reason: string;
      aiRunId: string | null;
      cached?: boolean;
    }
  | {
      ok: true;
      matched: false;
      reason: string;
      aiRunId: string | null;
      cached?: boolean;
    }
  | { ok: false; reason: string; aiRunId: string | null; cached?: boolean };

const MATCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    match: {
      type: "boolean",
      description: "True only when one candidate clearly matches the line",
    },
    candidateId: {
      type: ["string", "null"],
      description: "Exact id from the candidate list, or null when abstaining",
    },
    confidence: {
      type: "number",
      description: "0–1; only match when ≥ 0.85",
    },
    reason: {
      type: "string",
      description: "Short why match or abstain",
    },
  },
  required: ["match", "candidateId", "confidence", "reason"],
} as const;

const SCHEMA: OpenAiJsonSchema = {
  name: "receipt_line_match",
  description: "Match a receipt line to one catalog candidate or abstain",
  schema: MATCH_SCHEMA as unknown as Record<string, unknown>,
  strict: true,
};

const MIN_CONFIDENCE = 0.85;

function shortHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Cache key stored as ai_runs.entity_id. Changes when the line text or
 * candidate set changes so stale matches are not reused.
 */
export function receiptLineMatchCacheKey(
  input: Pick<
    ReceiptLineMatchInput,
    | "expenseId"
    | "description"
    | "productCode"
    | "vendor"
    | "amountCents"
    | "quantity"
    | "candidates"
  >,
): string {
  const candidatePart = input.candidates
    .map((c) => c.id)
    .sort()
    .join(",");
  const blob = [
    RECEIPT_LINE_MATCH_PROMPT_VERSION,
    input.expenseId || "",
    input.description.trim().toLowerCase(),
    (input.productCode || "").trim().toLowerCase(),
    (input.vendor || "").trim().toLowerCase(),
    String(input.amountCents ?? ""),
    String(input.quantity ?? ""),
    candidatePart,
  ].join("|");
  return `rlm_${shortHash(blob)}`;
}

function resultFromCachedJson(
  json: Record<string, unknown>,
  allowed: Set<string>,
  aiRunId: string | null,
): ReceiptLineMatchResult {
  const match = json.match === true;
  const candidateId =
    typeof json.candidateId === "string" ? json.candidateId.trim() : "";
  const confidence =
    typeof json.confidence === "number" && Number.isFinite(json.confidence)
      ? json.confidence
      : 0;
  const reason =
    typeof json.reason === "string" && json.reason.trim()
      ? json.reason.trim()
      : match
        ? "Matched"
        : "Abstain";

  if (
    !match ||
    !candidateId ||
    !allowed.has(candidateId) ||
    confidence < MIN_CONFIDENCE
  ) {
    return {
      ok: true,
      matched: false,
      reason:
        !match
          ? reason
          : !allowed.has(candidateId)
            ? "invalid_candidate"
            : "low_confidence",
      aiRunId,
      cached: true,
    };
  }

  return {
    ok: true,
    matched: true,
    candidateId,
    confidence,
    reason,
    aiRunId,
    cached: true,
  };
}

async function readCachedMatch(
  sb: SupabaseClient,
  organizationId: string,
  cacheKey: string,
  allowed: Set<string>,
): Promise<ReceiptLineMatchResult | null> {
  const { data, error } = await sb
    .from("ai_runs")
    .select("id, output, status")
    .eq("organization_id", organizationId)
    .eq("feature", RECEIPT_LINE_MATCH_FEATURE)
    .eq("prompt_version", RECEIPT_LINE_MATCH_PROMPT_VERSION)
    .eq("entity_type", "expense_line")
    .eq("entity_id", cacheKey)
    .eq("status", "ok")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data?.id) return null;
  const output =
    data.output && typeof data.output === "object"
      ? (data.output as Record<string, unknown>)
      : null;
  if (!output) return null;
  return resultFromCachedJson(output, allowed, String(data.id));
}

/**
 * Pick at most one catalog candidate for a receipt line.
 * Returns matched:false (abstain) when unsure — never invents ids.
 */
export async function matchReceiptLineToItem(
  input: ReceiptLineMatchInput,
): Promise<ReceiptLineMatchResult> {
  const description = input.description.trim();
  if (!description) {
    return { ok: false, reason: "empty_description", aiRunId: null };
  }
  if (!input.candidates.length) {
    return { ok: true, matched: false, reason: "no_candidates", aiRunId: null };
  }

  const allowed = new Set(input.candidates.map((c) => c.id));
  const cacheKey = receiptLineMatchCacheKey(input);
  const catalog = input.candidates
    .slice(0, 40)
    .map(
      (c) =>
        `- id=${c.id} kind=${c.kind} sku=${c.sku || "—"} label=${JSON.stringify(c.label)}`,
    )
    .join("\n");

  const result = await runAi({
    feature: RECEIPT_LINE_MATCH_FEATURE,
    promptVersion: RECEIPT_LINE_MATCH_PROMPT_VERSION,
    organizationId: input.organizationId,
    entityType: "expense_line",
    entityId: cacheKey,
    temperature: 0,
    requireJson: true,
    jsonSchema: SCHEMA,
    messages: [
      {
        role: "system",
        content:
          "You match a supplier receipt line to at most one catalog item. " +
          "Precision matters more than recall: if unsure, set match=false. " +
          "Only use candidateId values from the list. Never invent ids or SKUs. " +
          "Prefer SKU/product-code equality; otherwise require a clear name match.",
      },
      {
        role: "user",
        content: JSON.stringify({
          vendor: input.vendor || null,
          line: {
            description,
            productCode: input.productCode || null,
            amountCents: input.amountCents ?? null,
            quantity: input.quantity ?? null,
          },
          candidates: catalog,
        }),
      },
    ],
  });

  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason,
      aiRunId: result.aiRunId,
    };
  }

  return {
    ...resultFromCachedJson(result.json ?? {}, allowed, result.aiRunId),
    cached: false,
  };
}

/**
 * Cache-aware match. Sweeps pass allowOpenAi:false (rules/cache only).
 * Ask AI may call OpenAI for cache misses within its budget.
 */
export async function matchReceiptLineToItemCached(
  sb: SupabaseClient,
  input: ReceiptLineMatchInput,
  opts: { allowOpenAi: boolean },
): Promise<ReceiptLineMatchResult> {
  const description = input.description.trim();
  if (!description) {
    return { ok: false, reason: "empty_description", aiRunId: null };
  }
  if (!input.candidates.length) {
    return { ok: true, matched: false, reason: "no_candidates", aiRunId: null };
  }

  const allowed = new Set(input.candidates.map((c) => c.id));
  const cacheKey = receiptLineMatchCacheKey(input);
  const cached = await readCachedMatch(
    sb,
    input.organizationId,
    cacheKey,
    allowed,
  );
  if (cached) return cached;

  if (!opts.allowOpenAi) {
    return {
      ok: true,
      matched: false,
      reason: "cache_miss_no_openai",
      aiRunId: null,
      cached: false,
    };
  }

  return matchReceiptLineToItem(input);
}
