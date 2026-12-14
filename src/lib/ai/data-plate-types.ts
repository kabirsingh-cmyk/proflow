/**
 * Client-safe types / helpers for #2 data plate (no OpenAI / runAi imports).
 */

import type { EquipmentAttributes, EquipmentKind } from "@/lib/equipment";

export const DATA_PLATE_FEATURE = "data_plate";
export const DATA_PLATE_PROMPT_VERSION = "data_plate_v1";

export type DataPlateProposal = {
  kind: EquipmentKind;
  manufacturer: string;
  model: string;
  serial: string;
  /**
   * Only set when an explicit manufacture date is printed on the plate
   * (not inferred from the serial). YYYY-MM-DD or null.
   */
  manufacturedOn: string | null;
  attributes: EquipmentAttributes;
  locationNote: string;
  /** Short note for the UI (e.g. which fields were unclear). */
  notes: string;
};

/** Normalize a printed date string → YYYY-MM-DD, or null. */
export function normalizePrintedDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const t = Date.parse(s);
    return Number.isFinite(t) ? s : null;
  }
  const ym = s.match(/^(\d{4})-(\d{1,2})$/);
  if (ym) {
    const y = ym[1]!;
    const m = ym[2]!.padStart(2, "0");
    return `${y}-${m}-01`;
  }
  const my = s.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (my) {
    const m = my[1]!.padStart(2, "0");
    const y = my[2]!;
    return `${y}-${m}-01`;
  }
  const mdY = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (mdY) {
    const m = mdY[1]!.padStart(2, "0");
    const d = mdY[2]!.padStart(2, "0");
    const y = mdY[3]!;
    const iso = `${y}-${m}-${d}`;
    return Number.isFinite(Date.parse(iso)) ? iso : null;
  }
  return null;
}
