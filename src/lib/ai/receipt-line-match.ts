/**
 * #6 — LLM receipt-line → inventory / price-book match when no SKU link.
 * Precision over recall: abstain when unsure (plan bar ≥ 95% precision).
 */

import { runAi } from "@/lib/ai/run";
import type { OpenAiJsonSchema } from "@/lib/ai/openai";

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
    }
  | {
      ok: true;
      matched: false;
      reason: string;
      aiRunId: string | null;
    }
  | { ok: false; reason: string; aiRunId: string | null };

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
    entityId: null,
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

  const json = result.json ?? {};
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
      aiRunId: result.aiRunId,
    };
  }

  return {
    ok: true,
    matched: true,
    candidateId,
    confidence,
    reason,
    aiRunId: result.aiRunId,
  };
}
