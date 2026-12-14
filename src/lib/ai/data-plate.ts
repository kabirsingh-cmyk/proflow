/**
 * #2 Data plate photo → equipment field draft.
 * Vision via runAi image parts; propose only — human confirms before save.
 * Never invent manufacture date from the serial.
 */

import { runAi } from "@/lib/ai/run";
import {
  DATA_PLATE_FEATURE,
  DATA_PLATE_PROMPT_VERSION,
  normalizePrintedDate,
  type DataPlateProposal,
} from "@/lib/ai/data-plate-types";
import type { EquipmentAttributes, EquipmentKind } from "@/lib/equipment";

export {
  DATA_PLATE_FEATURE,
  DATA_PLATE_PROMPT_VERSION,
  normalizePrintedDate,
  type DataPlateProposal,
} from "@/lib/ai/data-plate-types";

export type DataPlateResult =
  | {
      ok: true;
      proposal: DataPlateProposal;
      aiRunId: string | null;
      model: string;
    }
  | { ok: false; reason: string; aiRunId: string | null };

const KINDS = [
  "furnace",
  "ac_condenser",
  "heat_pump",
  "water_heater",
  "boiler",
  "panel",
  "other",
] as const;

const PLATE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    kind: {
      type: "string",
      enum: [...KINDS],
    },
    manufacturer: { type: "string" },
    model: { type: "string" },
    serial: { type: "string" },
    /**
     * Explicit date printed on the plate only. Empty string if none.
     * Never decode from the serial number.
     */
    manufacturedOnPrinted: { type: "string" },
    manufacturedOnIsPrintedDate: { type: "boolean" },
    capacity: { type: "string" },
    fuel: { type: "string" },
    refrigerant: { type: "string" },
    voltage: { type: "string" },
    locationNote: { type: "string" },
    notes: { type: "string" },
  },
  required: [
    "kind",
    "manufacturer",
    "model",
    "serial",
    "manufacturedOnPrinted",
    "manufacturedOnIsPrintedDate",
    "capacity",
    "fuel",
    "refrigerant",
    "voltage",
    "locationNote",
    "notes",
  ],
} as const;

function isKind(value: unknown): value is EquipmentKind {
  return (
    typeof value === "string" &&
    (KINDS as readonly string[]).includes(value)
  );
}

export function parseDataPlateJson(raw: unknown): DataPlateProposal | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const manufacturer =
    typeof r.manufacturer === "string" ? r.manufacturer.trim() : "";
  const model = typeof r.model === "string" ? r.model.trim() : "";
  const serial = typeof r.serial === "string" ? r.serial.trim() : "";
  // Require at least one identifying field from the plate.
  if (!manufacturer && !model && !serial) return null;

  // Gate: require BOTH an explicit "printed" flag AND a parseable date string.
  // Never invent from serial — reject overlap with serial text.
  const printedFlag = r.manufacturedOnIsPrintedDate === true;
  const printedRaw =
    typeof r.manufacturedOnPrinted === "string"
      ? r.manufacturedOnPrinted.trim()
      : "";
  const serialNorm = serial.replace(/\s+/g, "").toUpperCase();
  const printedNorm = printedRaw.replace(/\s+/g, "").toUpperCase();
  const looksLikeSerialGuess =
    Boolean(serialNorm) &&
    Boolean(printedNorm) &&
    (serialNorm.includes(printedNorm) || printedNorm.includes(serialNorm));
  const manufacturedOn =
    printedFlag && printedRaw && !looksLikeSerialGuess
      ? normalizePrintedDate(printedRaw)
      : null;

  const attributes: EquipmentAttributes = {};
  if (typeof r.capacity === "string" && r.capacity.trim()) {
    attributes.capacity = r.capacity.trim();
  }
  if (typeof r.fuel === "string" && r.fuel.trim()) {
    attributes.fuel = r.fuel.trim();
  }
  if (typeof r.refrigerant === "string" && r.refrigerant.trim()) {
    attributes.refrigerant = r.refrigerant.trim();
  }
  if (typeof r.voltage === "string" && r.voltage.trim()) {
    attributes.voltage = r.voltage.trim();
  }

  return {
    kind: isKind(r.kind) ? r.kind : "other",
    manufacturer,
    model,
    serial,
    manufacturedOn,
    attributes,
    locationNote:
      typeof r.locationNote === "string" ? r.locationNote.trim() : "",
    notes: typeof r.notes === "string" ? r.notes.trim() : "",
  };
}

/**
 * Extract equipment fields from a nameplate / data-plate image.
 * `imageDataUrl` must be a data: URL (image/jpeg|png|webp).
 */
export async function draftDataPlate(opts: {
  organizationId: string;
  imageDataUrl: string;
  equipmentId?: string | null;
  customerId?: string | null;
  createdBy?: string | null;
}): Promise<DataPlateResult> {
  const result = await runAi({
    feature: DATA_PLATE_FEATURE,
    promptVersion: DATA_PLATE_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: opts.equipmentId
      ? "equipment"
      : opts.customerId
        ? "customer"
        : "equipment_plate",
    entityId: opts.equipmentId || opts.customerId || null,
    createdBy: opts.createdBy ?? null,
    imageCount: 1,
    temperature: 0,
    requireJson: true,
    jsonSchema: {
      name: "data_plate_fields",
      description:
        "Fields read from an HVAC/equipment data plate photo. Never invent values.",
      schema: PLATE_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      {
        role: "system",
        content: [
          "You read HVAC and building-equipment data plates / nameplates from photos.",
          "Copy text that is clearly printed. Prefer empty string over guessing.",
          "CRITICAL: Never decode or guess manufacture date from the serial number.",
          "Set manufacturedOnIsPrintedDate=true and manufacturedOnPrinted ONLY when the plate",
          "literally shows a separate manufacture / build / date-of-manufacture field (e.g. MFG DATE, DOM).",
          "If unsure, or if only a serial is present, manufacturedOnIsPrintedDate MUST be false and manufacturedOnPrinted MUST be empty.",
          "Do not copy year/week codes out of the serial into manufacturedOnPrinted.",
          "kind: best fit from plate wording (furnace, AC condenser, heat pump, water heater, boiler, panel, other).",
          "capacity / fuel / refrigerant / voltage: only when printed (tons, BTU, kW, R-410A, natural gas, 208/230V, etc.).",
          "locationNote: leave empty unless a location is printed on the plate (unusual).",
          "notes: brief uncertainty (blurry serial, partial model, etc.).",
        ].join(" "),
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Extract the data plate fields from this photo.",
          },
          {
            type: "image_url",
            image_url: { url: opts.imageDataUrl, detail: "high" },
          },
        ],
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

  const proposal = parseDataPlateJson(result.json);
  if (!proposal) {
    return {
      ok: false,
      reason: "empty_plate_fields",
      aiRunId: result.aiRunId,
    };
  }

  return {
    ok: true,
    proposal,
    aiRunId: result.aiRunId,
    model: result.model,
  };
}
