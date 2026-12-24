/**
 * #1 Voice wrap-up → visit notes + customer report + invoice charge drafts.
 * Prices only from the shop price book; unmatched items listed with no price.
 */

import { runAi } from "@/lib/ai/run";
import { createEntityId } from "@/lib/ids";
import type { PriceBookItem } from "@/lib/price-book";

export const VOICE_WRAPUP_PROMPT_VERSION = "voice_wrapup_v1";
/** Re-export for server routes; client UI should import from constants. */
export { VOICE_WRAPUP_MAX_AUDIO_SECONDS } from "@/lib/ai/voice-wrapup-constants";

export type VoiceChargeDraft = {
  priceBookItemId: string;
  quantity: number;
  note?: string;
};

/** Shape matches VisitCharge — kept local so this module stays server-light. */
export type VoiceVisitCharge = {
  id: string;
  label: string;
  amountCents: number;
  kind: "charge" | "discount";
  priceBookItemId: string | null;
  quantity?: number;
};

export type VoiceWrapupDraft = {
  visitNotes: string;
  customerReportNotes: string;
  charges: VoiceVisitCharge[];
  unmatched: Array<{ label: string; note: string }>;
  transcript: string;
  aiRunId: string | null;
  model: string;
  audioSeconds: number | null;
};

export type VoiceWrapupResult =
  | ({ ok: true } & VoiceWrapupDraft)
  | { ok: false; reason: string; aiRunId: string | null };

const WRAPUP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    visitNotes: { type: "string" },
    customerReportNotes: { type: "string" },
    charges: {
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
          label: { type: "string" },
          note: { type: "string" },
        },
        required: ["label", "note"],
      },
    },
  },
  required: [
    "visitNotes",
    "customerReportNotes",
    "charges",
    "unmatchedSuggestions",
  ],
} as const;

function asChargeDrafts(raw: unknown): VoiceChargeDraft[] {
  if (!Array.isArray(raw)) return [];
  const out: VoiceChargeDraft[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const priceBookItemId =
      typeof rec.priceBookItemId === "string" ? rec.priceBookItemId.trim() : "";
    const quantity =
      typeof rec.quantity === "number" && Number.isFinite(rec.quantity)
        ? rec.quantity
        : 0;
    if (!priceBookItemId || quantity <= 0) continue;
    out.push({
      priceBookItemId,
      quantity,
      note: typeof rec.note === "string" ? rec.note.trim() : undefined,
    });
  }
  return out;
}

function resolveCharges(
  drafts: VoiceChargeDraft[],
  book: Map<string, PriceBookItem>,
): { charges: VoiceVisitCharge[]; unmatchedIds: string[] } {
  const charges: VoiceVisitCharge[] = [];
  const unmatchedIds: string[] = [];
  for (const draft of drafts) {
    const item = book.get(draft.priceBookItemId);
    if (!item) {
      unmatchedIds.push(draft.priceBookItemId);
      continue;
    }
    const qty = Math.round(draft.quantity * 100) / 100;
    let label = item.name;
    if (qty !== 1) label = `${item.name} × ${qty}`;
    if (draft.note) label = `${label} — ${draft.note}`;
    charges.push({
      id: createEntityId("chg"),
      label,
      amountCents: Math.round(Math.abs(item.unitCents) * qty),
      kind: "charge",
      priceBookItemId: item.id,
      quantity: qty,
    });
  }
  return { charges, unmatchedIds };
}

/**
 * Extract wrap-up fields from a transcript against the org price book.
 */
export async function draftVoiceWrapup(opts: {
  organizationId: string;
  jobId: string;
  transcript: string;
  priceBook: PriceBookItem[];
  createdBy?: string | null;
  jobContext?: {
    title?: string;
    service?: string;
    billingType?: string;
    existingVisitNotes?: string;
    existingCustomerReportNotes?: string;
  } | null;
  audioSeconds?: number | null;
}): Promise<VoiceWrapupResult> {
  const transcript = opts.transcript.trim();
  if (!transcript) {
    return { ok: false, reason: "empty_transcript", aiRunId: null };
  }

  const activeBook = opts.priceBook.filter((item) => !item.archived);
  const bookById = new Map(activeBook.map((item) => [item.id, item]));
  const catalog = activeBook.map((item) => ({
    id: item.id,
    name: item.name,
    description: item.description,
    category: item.category,
    unitCents: item.unitCents,
    itemType: item.itemType,
  }));

  const ctx = opts.jobContext || {};
  const system = [
    "You turn a field tech's spoken wrap-up into office-ready visit notes and invoice charge drafts.",
    "visitNotes = private crew notes (parts, follow-ups, site quirks).",
    "customerReportNotes = short customer-facing service report (no internal jargon).",
    "Every priced charge MUST use a priceBookItemId from the catalog. Never invent prices or ids.",
    "If the tech mentions work/materials not in the catalog, put them in unmatchedSuggestions with no price.",
    "quantity is the number of book units (hours or each). Prefer 1 when unclear.",
    "Do not invent discounts. Do not copy the transcript verbatim into customerReportNotes.",
  ].join(" ");

  const userPayload = {
    transcript,
    job: {
      title: ctx.title || "",
      service: ctx.service || "",
      billingType: ctx.billingType || "",
      existingVisitNotes: ctx.existingVisitNotes || "",
      existingCustomerReportNotes: ctx.existingCustomerReportNotes || "",
    },
    priceBook: catalog,
  };

  const result = await runAi({
    feature: "voice_wrapup",
    promptVersion: VOICE_WRAPUP_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "job",
    entityId: opts.jobId,
    createdBy: opts.createdBy ?? null,
    audioSeconds: opts.audioSeconds ?? undefined,
    requireJson: true,
    temperature: 0.2,
    jsonSchema: {
      name: "voice_wrapup",
      description:
        "Visit notes, customer report, and price-book-only charge drafts",
      schema: WRAPUP_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: JSON.stringify(userPayload),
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

  const json = result.json || {};
  const visitNotes =
    typeof json.visitNotes === "string" ? json.visitNotes.trim() : "";
  const customerReportNotes =
    typeof json.customerReportNotes === "string"
      ? json.customerReportNotes.trim()
      : "";
  const drafts = asChargeDrafts(json.charges);
  const { charges, unmatchedIds } = resolveCharges(drafts, bookById);

  const unmatched: Array<{ label: string; note: string }> = [];
  if (Array.isArray(json.unmatchedSuggestions)) {
    for (const row of json.unmatchedSuggestions) {
      if (!row || typeof row !== "object") continue;
      const rec = row as Record<string, unknown>;
      const label = typeof rec.label === "string" ? rec.label.trim() : "";
      if (!label) continue;
      unmatched.push({
        label,
        note: typeof rec.note === "string" ? rec.note.trim() : "",
      });
    }
  }
  for (const id of unmatchedIds) {
    unmatched.push({
      label: `Missing book item ${id}`,
      note: "Model cited an id not in the catalog",
    });
  }

  return {
    ok: true,
    visitNotes,
    customerReportNotes,
    charges,
    unmatched,
    transcript,
    aiRunId: result.aiRunId,
    model: result.model,
    audioSeconds: opts.audioSeconds ?? null,
  };
}
