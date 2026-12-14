/**
 * #4 Good / better / best quote drafts — prices only from the shop price book.
 */

import { runAi } from "@/lib/ai/run";
import {
  createServiceId,
  emptyService,
  type Quote,
  type QuoteService,
  type QuoteTier,
  QUOTE_TIERS,
} from "@/lib/quotes";
import type { PriceBookItem } from "@/lib/price-book";

export const QUOTE_GBB_PROMPT_VERSION = "quote_gbb_v1";

export type GbbLineDraft = {
  priceBookItemId: string;
  quantity: number;
  /** Optional note; name/price always come from the book. */
  note?: string;
};

export type GbbDraftResult =
  | {
      ok: true;
      services: QuoteService[];
      unmatched: Array<{ tier: QuoteTier; label: string }>;
      aiRunId: string | null;
      model: string;
    }
  | { ok: false; reason: string; aiRunId: string | null };

const GBB_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    good: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          priceBookItemId: { type: "string" },
          quantity: { type: "number" },
          note: { type: "string" },
        },
        required: ["priceBookItemId", "quantity", "note"],
      },
    },
    better: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          priceBookItemId: { type: "string" },
          quantity: { type: "number" },
          note: { type: "string" },
        },
        required: ["priceBookItemId", "quantity", "note"],
      },
    },
    best: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          priceBookItemId: { type: "string" },
          quantity: { type: "number" },
          note: { type: "string" },
        },
        required: ["priceBookItemId", "quantity", "note"],
      },
    },
    unmatchedSuggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          tier: { type: "string", enum: ["good", "better", "best"] },
          label: { type: "string" },
        },
        required: ["tier", "label"],
      },
    },
  },
  required: ["good", "better", "best", "unmatchedSuggestions"],
} as const;

function asLines(raw: unknown): GbbLineDraft[] {
  if (!Array.isArray(raw)) return [];
  const out: GbbLineDraft[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const priceBookItemId =
      typeof rec.priceBookItemId === "string" ? rec.priceBookItemId.trim() : "";
    const quantity =
      typeof rec.quantity === "number" && Number.isFinite(rec.quantity)
        ? Math.max(1, Math.round(rec.quantity))
        : 1;
    if (!priceBookItemId) continue;
    out.push({
      priceBookItemId,
      quantity,
      note: typeof rec.note === "string" ? rec.note : undefined,
    });
  }
  return out;
}

function lineFromBook(
  book: Map<string, PriceBookItem>,
  draft: GbbLineDraft,
  tier: QuoteTier,
): QuoteService | null {
  const item = book.get(draft.priceBookItemId);
  if (!item || item.archived) return null;
  return emptyService({
    id: createServiceId(),
    name: item.name,
    description: draft.note?.trim() || item.description,
    quantity: draft.quantity,
    unitCents: item.unitCents,
    priceBookItemId: item.id,
    itemType: item.itemType,
    optional: false,
    tier,
  });
}

/**
 * Draft three tiers from the org price book. Shared (untiered) existing lines
 * are kept; prior tiered lines are replaced.
 */
export async function draftQuoteGbb(opts: {
  organizationId: string;
  quote: Quote;
  priceBook: PriceBookItem[];
  createdBy?: string | null;
  contextNote?: string | null;
}): Promise<GbbDraftResult> {
  const active = opts.priceBook.filter((item) => !item.archived);
  if (!active.length) {
    return {
      ok: false,
      reason: "empty_price_book",
      aiRunId: null,
    };
  }

  const book = new Map(active.map((item) => [item.id, item]));
  const catalog = active
    .slice(0, 300)
    .map(
      (item) =>
        `- id=${item.id} | ${item.itemType} | ${item.name} | ${(item.unitCents / 100).toFixed(2)} | ${item.category || "uncategorized"}`,
    )
    .join("\n");

  const run = await runAi({
    feature: "quote_gbb",
    promptVersion: QUOTE_GBB_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "quote",
    entityId: opts.quote.id,
    createdBy: opts.createdBy ?? null,
    requireJson: true,
    jsonSchema: {
      name: "quote_gbb_draft",
      description:
        "Three quote tiers priced only with priceBookItemId values from the catalog",
      schema: GBB_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      {
        role: "system",
        content: [
          "You draft Good / Better / Best options for one service quote.",
          "Every priced line MUST use a priceBookItemId from the catalog. Never invent prices or ids.",
          "Good = repair / minimum viable. Better = repair + preventive. Best = replace or premium.",
          "Tiers must be strictly increasing in total value when priced from the book.",
          "If something is needed but not in the book, put a short label in unmatchedSuggestions with no price.",
          "Return JSON only.",
        ].join(" "),
      },
      {
        role: "user",
        content: [
          `Quote title: ${opts.quote.title || "(untitled)"}`,
          `Customer message: ${opts.quote.customerMessage || "(none)"}`,
          `Private notes: ${opts.quote.privateNotes || "(none)"}`,
          opts.contextNote ? `Extra context: ${opts.contextNote}` : null,
          `Price book (${active.length} items):\n${catalog}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });

  if (!run.ok) {
    return { ok: false, reason: run.reason, aiRunId: run.aiRunId };
  }

  const json = run.json ?? {};
  const unmatchedRaw = Array.isArray(json.unmatchedSuggestions)
    ? json.unmatchedSuggestions
    : [];
  const unmatched: Array<{ tier: QuoteTier; label: string }> = [];
  for (const row of unmatchedRaw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const tier =
      rec.tier === "good" || rec.tier === "better" || rec.tier === "best"
        ? rec.tier
        : null;
    const label = typeof rec.label === "string" ? rec.label.trim() : "";
    if (tier && label) unmatched.push({ tier, label });
  }

  const shared = opts.quote.services.filter((service) => service.tier == null);
  const tiered: QuoteService[] = [];
  for (const tier of QUOTE_TIERS) {
    for (const draft of asLines(json[tier])) {
      const line = lineFromBook(book, draft, tier);
      if (line) tiered.push(line);
      else {
        unmatched.push({
          tier,
          label: `Missing book item ${draft.priceBookItemId}`,
        });
      }
    }
  }

  if (!tiered.length) {
    return {
      ok: false,
      reason: "no_priced_lines",
      aiRunId: run.aiRunId,
    };
  }

  return {
    ok: true,
    services: [...shared, ...tiered],
    unmatched,
    aiRunId: run.aiRunId,
    model: run.model,
  };
}
