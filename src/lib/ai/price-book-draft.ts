/**
 * #7 Cold-start price book — suggest draft lines anchored to shop labor rate.
 * Propose → confirm only; never writes price_book_items itself.
 */

import { runAi } from "@/lib/ai/run";
import type { PriceBookItemType } from "@/lib/price-book";

export const PRICE_BOOK_DRAFT_PROMPT_VERSION = "price_book_draft_v1";
export const PRICE_BOOK_DRAFT_FEATURE = "price_book_draft";

export type PriceBookDraftLine = {
  /** Stable client/server draft key (not a DB id until accept). */
  draftKey: string;
  name: string;
  description: string;
  category: string;
  itemType: PriceBookItemType;
  /** Suggested unit price in cents — estimate only until owner confirms. */
  suggestedUnitCents: number;
  /** Short rationale (labor hours × rate, sheet line, etc.). */
  why: string;
};

export type PriceBookDraftMode = "suggest" | "sheet_only";

export type DraftPriceBookResult =
  | {
      ok: true;
      lines: PriceBookDraftLine[];
      aiRunId: string | null;
      model: string;
      estimateDisclaimer: string;
    }
  | { ok: false; reason: string; aiRunId: string | null };

const DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          category: { type: "string" },
          itemType: {
            type: "string",
            enum: ["labor", "material", "other"],
          },
          suggestedUnitCents: { type: "number" },
          why: { type: "string" },
        },
        required: [
          "name",
          "description",
          "category",
          "itemType",
          "suggestedUnitCents",
          "why",
        ],
      },
    },
  },
  required: ["lines"],
} as const;

export const PRICE_BOOK_ESTIMATE_DISCLAIMER =
  "Suggested prices are estimates anchored to your shop labor rate × typical hours (or your pasted sheet). They are not book prices until you accept each line.";

/** Labor units above this many hours × shop rate need an explicit tick. */
export const ABSURD_LABOR_HOURS = 40;
/**
 * Material/other above this × shop hourly rate need an explicit tick.
 * Was 100× (missed refrigerant-scale absurd — e.g. $3k jug at $150/hr).
 * ~12× catches multi-thousand material mistakes while leaving typical
 * compressors / cylinders alone for a mid-range shop rate.
 */
export const ABSURD_MATERIAL_LABOR_MULT = 12;
/** Absolute material/other ceiling ($5k) regardless of labor rate. */
export const ABSURD_MATERIAL_ABS_CENTS = 500_000;

/**
 * Flag estimates that are blank/$0 or wildly out of range vs shop labor rate.
 * Used to leave lines unchecked and warn before accept.
 */
export function isAbsurdDraftEstimate(
  unitCents: number,
  itemType: PriceBookItemType,
  laborRateCents: number | null | undefined,
): boolean {
  if (!Number.isFinite(unitCents) || unitCents <= 0) return true;
  if (itemType === "labor") {
    if (
      laborRateCents == null ||
      !Number.isFinite(laborRateCents) ||
      laborRateCents <= 0
    ) {
      return false;
    }
    return unitCents > laborRateCents * ABSURD_LABOR_HOURS;
  }
  // Materials: relative to labor rate when known, plus a hard absolute cap
  // so low hourly shops still catch refrigerant-scale typos (#35).
  if (unitCents > ABSURD_MATERIAL_ABS_CENTS) return true;
  if (
    laborRateCents == null ||
    !Number.isFinite(laborRateCents) ||
    laborRateCents <= 0
  ) {
    return false;
  }
  return unitCents > laborRateCents * ABSURD_MATERIAL_LABOR_MULT;
}

function normalizeItemType(raw: unknown): PriceBookItemType {
  if (raw === "material" || raw === "other" || raw === "labor") return raw;
  return "labor";
}

function draftKeyFor(index: number, name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `pbd-${index}-${slug || "line"}`;
}

export function parseDraftLines(raw: unknown): PriceBookDraftLine[] {
  if (!raw || typeof raw !== "object") return [];
  const rec = raw as Record<string, unknown>;
  const rows = Array.isArray(rec.lines) ? rec.lines : [];
  const out: PriceBookDraftLine[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!name) continue;
    const centsRaw =
      typeof r.suggestedUnitCents === "number"
        ? r.suggestedUnitCents
        : typeof r.unitCents === "number"
          ? r.unitCents
          : 0;
    const suggestedUnitCents = Number.isFinite(centsRaw)
      ? Math.max(0, Math.round(centsRaw))
      : 0;
    out.push({
      draftKey: draftKeyFor(i, name),
      name,
      description:
        typeof r.description === "string" ? r.description.trim() : "",
      category: typeof r.category === "string" ? r.category.trim() : "",
      itemType: normalizeItemType(r.itemType),
      suggestedUnitCents,
      why: typeof r.why === "string" ? r.why.trim() : "",
    });
  }
  return out;
}

/**
 * Draft a cold-start catalog. Does not persist — caller must confirm via accept.
 */
export async function draftPriceBook(opts: {
  organizationId: string;
  trades: string[];
  serviceArea: string;
  laborRateCents: number;
  pastedSheet?: string | null;
  mode?: PriceBookDraftMode;
  existingNames?: string[];
  createdBy?: string | null;
  targetCount?: number;
}): Promise<DraftPriceBookResult> {
  const trades = opts.trades.map((t) => t.trim()).filter(Boolean);
  if (!trades.length) {
    return { ok: false, reason: "trades_required", aiRunId: null };
  }
  if (!Number.isFinite(opts.laborRateCents) || opts.laborRateCents <= 0) {
    return { ok: false, reason: "labor_rate_required", aiRunId: null };
  }

  const mode: PriceBookDraftMode =
    opts.mode === "sheet_only" ? "sheet_only" : "suggest";
  const pasted = opts.pastedSheet?.trim() || "";
  if (mode === "sheet_only" && !pasted) {
    return { ok: false, reason: "sheet_required", aiRunId: null };
  }

  const target = Math.min(80, Math.max(20, opts.targetCount ?? 40));
  const laborPerHour = (opts.laborRateCents / 100).toFixed(2);
  const existing = (opts.existingNames ?? [])
    .map((n) => n.trim())
    .filter(Boolean)
    .slice(0, 200);

  const modeRules =
    mode === "sheet_only"
      ? [
          "SHEET ONLY MODE: extract items that appear on the pasted price sheet.",
          "Never invent services that are absent from the sheet.",
          "If a sheet line has no price, estimate from labor rate × typical hours and say so in why.",
        ].join(" ")
      : [
          "Suggest a practical starter catalog for this trade and service area.",
          "Prefer common flat-rate jobs, diagnostics, surcharges, and a few materials.",
          "If a pasted sheet is provided, prefer those lines and fill gaps with typical services.",
        ].join(" ");

  const run = await runAi({
    feature: PRICE_BOOK_DRAFT_FEATURE,
    promptVersion: PRICE_BOOK_DRAFT_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "price_book",
    entityId: opts.organizationId,
    createdBy: opts.createdBy ?? null,
    model: undefined, // uses FEATURE_DEFAULT / AI_MODEL_PRICE_BOOK_DRAFT
    requireJson: true,
    temperature: 0.3,
    jsonSchema: {
      name: "price_book_draft",
      description:
        "Draft price book lines with estimated unit prices anchored to labor rate",
      schema: DRAFT_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      {
        role: "system",
        content: [
          "You draft a service business price book for Jobsflow.",
          "This is the ONLY place AI may suggest prices — label every price as an estimate in why.",
          "Anchor labor/service prices to the shop hourly labor rate × typical hours for that job.",
          "Material prices: reasonable retail sell estimates; say estimate in why.",
          "Return JSON only. itemType must be labor, material, or other.",
          "suggestedUnitCents is integer US cents (e.g. 18500 = $185.00).",
          "Aim for " + String(target) + " useful lines (about 30–80).",
          "Skip duplicates of existingNames when provided.",
          "Do not invent regional market data you do not have — labor rate is the anchor.",
          modeRules,
        ].join(" "),
      },
      {
        role: "user",
        content: [
          `Trades: ${trades.join(", ")}`,
          `Service area: ${opts.serviceArea.trim() || "(not specified)"}`,
          `Shop labor rate: $${laborPerHour}/hr (${opts.laborRateCents} cents)`,
          `Mode: ${mode}`,
          existing.length
            ? `Already in book (do not duplicate):\n${existing.map((n) => `- ${n}`).join("\n")}`
            : "Book is empty or nearly empty.",
          pasted
            ? `Pasted price sheet / service list:\n${pasted.slice(0, 12000)}`
            : "No pasted sheet — suggest from trade knowledge + labor rate.",
        ].join("\n\n"),
      },
    ],
  });

  if (!run.ok) {
    return { ok: false, reason: run.reason, aiRunId: run.aiRunId };
  }

  const lines = parseDraftLines(run.json);
  if (!lines.length) {
    return {
      ok: false,
      reason: "no_draft_lines",
      aiRunId: run.aiRunId,
    };
  }

  return {
    ok: true,
    lines,
    aiRunId: run.aiRunId,
    model: run.model,
    estimateDisclaimer: PRICE_BOOK_ESTIMATE_DISCLAIMER,
  };
}
