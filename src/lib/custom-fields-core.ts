/**
 * Pure custom-field helpers (no path aliases — safe for node:test).
 */

export type CustomFieldType =
  | "text"
  | "number"
  | "boolean"
  | "date"
  | "select";

export type CustomFieldAppliesTo = "customer" | "job" | "quote";

export type CustomFieldValue = string | number | boolean | null;
export type CustomFieldValues = Record<string, CustomFieldValue>;

export type CustomFieldDefinition = {
  id: string;
  name: string;
  fieldType: CustomFieldType;
  appliesTo: CustomFieldAppliesTo[];
  options: string[];
  required: boolean;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

export const FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: "Text",
  number: "Number",
  boolean: "Yes / no",
  date: "Date",
  select: "Dropdown",
};

export const APPLIES_TO_LABELS: Record<CustomFieldAppliesTo, string> = {
  customer: "Customers",
  job: "Jobs",
  quote: "Quotes",
};

function nowIso(): string {
  return new Date().toISOString();
}

function parseFieldType(raw: unknown): CustomFieldType | null {
  return raw === "text" ||
    raw === "number" ||
    raw === "boolean" ||
    raw === "date" ||
    raw === "select"
    ? raw
    : null;
}

export function parseAppliesTo(raw: unknown): CustomFieldAppliesTo[] {
  if (!Array.isArray(raw)) return ["customer"];
  const out: CustomFieldAppliesTo[] = [];
  for (const item of raw) {
    if (
      (item === "customer" || item === "job" || item === "quote") &&
      !out.includes(item)
    ) {
      out.push(item);
    }
  }
  return out.length ? out : ["customer"];
}

export function parseOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeDefinition(raw: unknown): CustomFieldDefinition | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) return null;
  const fieldType = parseFieldType(row.fieldType ?? row.field_type);
  if (!fieldType) return null;
  const options = parseOptions(row.options);
  return {
    id:
      typeof row.id === "string" && row.id
        ? row.id
        : `cfd_${Math.random().toString(36).slice(2, 10)}`,
    name,
    fieldType,
    appliesTo: parseAppliesTo(row.appliesTo ?? row.applies_to),
    options,
    required: Boolean(row.required),
    sortOrder:
      typeof row.sortOrder === "number"
        ? row.sortOrder
        : typeof row.sort_order === "number"
          ? row.sort_order
          : 0,
    archived: Boolean(row.archived),
    createdAt:
      typeof row.createdAt === "string"
        ? row.createdAt
        : typeof row.created_at === "string"
          ? row.created_at
          : nowIso(),
    updatedAt:
      typeof row.updatedAt === "string"
        ? row.updatedAt
        : typeof row.updated_at === "string"
          ? row.updated_at
          : nowIso(),
  };
}

export function migrateCustomFieldValues(raw: unknown): CustomFieldValues {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: CustomFieldValues = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      out[key] = value;
    }
  }
  return out;
}

export function customFieldValuesOf(entity: {
  customFieldValues?: CustomFieldValues | null;
}): CustomFieldValues {
  return entity.customFieldValues ?? {};
}

export function formatCustomFieldValue(
  definition: CustomFieldDefinition,
  value: CustomFieldValue | undefined,
): string {
  if (value === undefined || value === null || value === "") return "—";
  if (definition.fieldType === "boolean") {
    return value === true ? "Yes" : value === false ? "No" : "—";
  }
  if (definition.fieldType === "number" && typeof value === "number") {
    return String(value);
  }
  return String(value);
}

export function coerceCustomFieldValue(
  fieldType: CustomFieldType,
  raw: unknown,
): CustomFieldValue {
  if (raw === undefined || raw === null || raw === "") return null;
  if (fieldType === "boolean") {
    if (raw === true || raw === "true" || raw === "yes" || raw === "1") {
      return true;
    }
    if (raw === false || raw === "false" || raw === "no" || raw === "0") {
      return false;
    }
    return null;
  }
  if (fieldType === "number") {
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    return Number.isFinite(n) ? n : null;
  }
  if (fieldType === "date") {
    const s = String(raw).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  }
  return String(raw);
}

export function setCustomFieldValue(
  values: CustomFieldValues,
  definitionId: string,
  value: CustomFieldValue,
): CustomFieldValues {
  const next = { ...values };
  if (value === null || value === "") {
    delete next[definitionId];
  } else {
    next[definitionId] = value;
  }
  return next;
}

export function isCustomFieldType(raw: unknown): raw is CustomFieldType {
  return parseFieldType(raw) !== null;
}
