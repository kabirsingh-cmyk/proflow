/**
 * Pure builder for quote.from_assessment_propose suggested lines.
 * Shared by browser sync and AI candidates (worker mirrors this in sweeps.js).
 */

export type AssessmentQuoteBookItem = {
  id: string;
  name: string;
  description: string;
  unitCents: number;
  itemType: "labor" | "material" | "other";
  archived: boolean;
};

export type AssessmentQuoteAdd = {
  name: string;
  description: string;
  quantity: number;
  unitCentsSnapshot: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  needsPricing: boolean;
  source: "labor_suggest" | "related_part" | "unpriced_stub";
};

function normalize(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Short content hash for fingerprint `quote.assessment:id:rev`. */
export function assessmentQuoteContentRevision(
  notes: string,
  photoQuestion: string,
): string {
  const raw = `${notes.trim()}\n${photoQuestion.trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function assessmentQuoteFingerprint(
  assessmentId: string,
  revision: string,
): string {
  return `quote.assessment:${assessmentId}:${revision}`;
}

function findByIdOrName(
  book: AssessmentQuoteBookItem[],
  id: string,
  nameIncludes: string[],
): AssessmentQuoteBookItem | null {
  const byId = book.find((b) => b.id === id);
  if (byId) return byId;
  for (const needle of nameIncludes) {
    const hit = book.find((b) => normalize(b.name).includes(needle));
    if (hit) return hit;
  }
  return null;
}

/** Suggest book-backed lines from assessment notes / method. */
export function buildAssessmentQuoteAdds(
  assessment: {
    notes: string;
    photoQuestion: string;
    method?: "photos" | "onsite" | null;
  },
  book: AssessmentQuoteBookItem[],
): AssessmentQuoteAdd[] {
  const active = book.filter((b) => !b.archived);
  const text = normalize(
    `${assessment.notes}\n${assessment.photoQuestion}\n${assessment.method ?? ""}`,
  );
  const adds: AssessmentQuoteAdd[] = [];

  const push = (
    item: AssessmentQuoteBookItem | null,
    source: AssessmentQuoteAdd["source"],
  ) => {
    if (!item) return;
    if (adds.some((a) => a.priceBookItemId === item.id)) return;
    adds.push({
      name: item.name,
      description: item.description || "From assessment → quote propose",
      quantity: 1,
      unitCentsSnapshot: item.unitCents,
      priceBookItemId: item.id,
      itemType: item.itemType,
      needsPricing: false,
      source,
    });
  };

  push(
    findByIdOrName(active, "pbi-diagnostic", ["diagnostic"]),
    "labor_suggest",
  );

  if (
    /\b(repair|replace|leak|fail|broken|capacitor|contactor|motor)\b/.test(text)
  ) {
    push(
      findByIdOrName(active, "pbi-flat-repair", ["repair"]),
      "labor_suggest",
    );
  } else if (/\b(service|maintain|tune|filter)\b/.test(text)) {
    push(
      findByIdOrName(active, "pbi-standard-service", ["standard service", "service"]),
      "labor_suggest",
    );
  }

  if (/\b(after.?hours|night|weekend|holiday|emergency)\b/.test(text)) {
    push(
      findByIdOrName(active, "pbi-after-hours", ["after hours", "after-hours"]),
      "related_part",
    );
  }

  if (/\bfilter\b/.test(text)) {
    push(
      findByIdOrName(active, "pbi-filter-replacement", ["filter"]),
      "related_part",
    );
  }

  if (!adds.length) {
    const labor = active.find((b) => b.itemType === "labor");
    if (labor) {
      adds.push({
        name: labor.name,
        description: labor.description || "Suggested labor from price book",
        quantity: 1,
        unitCentsSnapshot: labor.unitCents,
        priceBookItemId: labor.id,
        itemType: labor.itemType,
        needsPricing: false,
        source: "labor_suggest",
      });
    }
  }

  return adds;
}
