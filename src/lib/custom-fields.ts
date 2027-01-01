/** Org-level custom field definitions + entity value helpers (Jobber-style). */

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createEntityId, isDemoSeedOrgSlug, orgScopedSeedId } from "@/lib/ids";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceClient,
} from "@/lib/workspace/store";
import { browserIsOffline } from "@/lib/visit-offline";
import {
  APPLIES_TO_LABELS,
  FIELD_TYPE_LABELS,
  coerceCustomFieldValue,
  customFieldValuesOf,
  formatCustomFieldValue,
  isCustomFieldType,
  migrateCustomFieldValues,
  normalizeDefinition,
  parseAppliesTo,
  parseOptions,
  setCustomFieldValue,
  type CustomFieldAppliesTo,
  type CustomFieldDefinition,
  type CustomFieldType,
  type CustomFieldValue,
  type CustomFieldValues,
} from "@/lib/custom-fields-core";

export type {
  CustomFieldAppliesTo,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValue,
  CustomFieldValues,
};

export {
  APPLIES_TO_LABELS,
  FIELD_TYPE_LABELS,
  coerceCustomFieldValue,
  customFieldValuesOf,
  formatCustomFieldValue,
  migrateCustomFieldValues,
  normalizeDefinition,
  setCustomFieldValue,
};

export type CustomFieldsState = {
  definitions: CustomFieldDefinition[];
  updatedAt: string | null;
};

export const CUSTOM_FIELDS_STORAGE_KEY = "proflow.custom-fields.v1";
export const CUSTOM_FIELDS_CHANGE_EVENT = "proflow-custom-fields-change";

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createCustomFieldId(prefix = "cfd"): string {
  return id(prefix);
}

function nowIso(): string {
  return new Date().toISOString();
}

function def(
  partial: Omit<
    CustomFieldDefinition,
    "createdAt" | "updatedAt" | "archived" | "required" | "sortOrder" | "options"
  > & {
    required?: boolean;
    sortOrder?: number;
    options?: string[];
    archived?: boolean;
    createdAt?: string;
    updatedAt?: string;
  },
): CustomFieldDefinition {
  const t = partial.createdAt ?? "2026-12-15T18:00:00.000Z";
  return {
    required: partial.required ?? false,
    sortOrder: partial.sortOrder ?? 0,
    options: partial.options ?? [],
    archived: partial.archived ?? false,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
    ...partial,
  };
}

/** Trade-neutral starters — shops edit freely. */
export const DEFAULT_CUSTOM_FIELD_DEFINITIONS: CustomFieldDefinition[] = [
  def({
    id: "cfd-account-number",
    name: "Account number",
    fieldType: "text",
    appliesTo: ["customer"],
    sortOrder: 0,
  }),
  def({
    id: "cfd-gate-code",
    name: "Gate code",
    fieldType: "text",
    appliesTo: ["customer", "job"],
    sortOrder: 1,
  }),
  def({
    id: "cfd-priority-tier",
    name: "Priority tier",
    fieldType: "select",
    appliesTo: ["customer", "job", "quote"],
    options: ["Standard", "Preferred", "VIP"],
    sortOrder: 2,
  }),
  def({
    id: "cfd-po-number",
    name: "PO number",
    fieldType: "text",
    appliesTo: ["job", "quote"],
    sortOrder: 3,
  }),
];

function cloneDefault(): CustomFieldsState {
  return {
    definitions: DEFAULT_CUSTOM_FIELD_DEFINITIONS.map((d) => ({
      ...d,
      appliesTo: [...d.appliesTo],
      options: [...d.options],
    })),
    updatedAt: null,
  };
}

function emptyCustomFields(): CustomFieldsState {
  return { definitions: [], updatedAt: null };
}

function preferDemoFallback(): boolean {
  const ws = getWorkspaceState();
  if (!ws.orgId) return true;
  return isDemoSeedOrgSlug(ws.orgSlug);
}

function storageKey(orgId: string | null | undefined): string {
  return orgId
    ? `${CUSTOM_FIELDS_STORAGE_KEY}:${orgId}`
    : CUSTOM_FIELDS_STORAGE_KEY;
}

function parseState(raw: string | null): CustomFieldsState {
  const fallback = preferDemoFallback() ? cloneDefault() : emptyCustomFields();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<CustomFieldsState>;
    const definitions = Array.isArray(parsed.definitions)
      ? parsed.definitions
          .map((d) => normalizeDefinition(d))
          .filter((d): d is CustomFieldDefinition => Boolean(d))
      : fallback.definitions;
    const byId = new Map(definitions.map((d) => [d.id, d]));
    if (preferDemoFallback()) {
      for (const seed of DEFAULT_CUSTOM_FIELD_DEFINITIONS) {
        if (!byId.has(seed.id)) {
          byId.set(seed.id, {
            ...seed,
            appliesTo: [...seed.appliesTo],
            options: [...seed.options],
          });
        }
      }
    }
    return {
      definitions: Array.from(byId.values()).sort(
        (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
      ),
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return fallback;
  }
}

let memoryState: CustomFieldsState = cloneDefault();
let cachedRaw: string | null = null;
let cachedStorageKey: string | null = null;
const SERVER_SNAPSHOT = emptyCustomFields();
let hydratedFromRemote = false;
let hydratedOrgId: string | null = null;
let hydratePromise: Promise<void> | null = null;
let lastSyncError: string | null = null;

function readLocal(): CustomFieldsState {
  if (typeof window === "undefined") return memoryState;
  const ws = getWorkspaceState();
  const key = storageKey(ws.orgId);
  const raw = window.localStorage.getItem(key);
  if (raw === cachedRaw && key === cachedStorageKey) return memoryState;
  cachedRaw = raw;
  cachedStorageKey = key;
  memoryState = parseState(raw);
  return memoryState;
}

function emitCustomFields() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CUSTOM_FIELDS_CHANGE_EVENT));
}

function writeLocal(next: CustomFieldsState) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const ws = getWorkspaceState();
    const key = storageKey(ws.orgId);
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    cachedStorageKey = key;
    window.localStorage.setItem(key, raw);
    emitCustomFields();
  }
}

export function getCustomFieldsSyncError(): string | null {
  return lastSyncError;
}

export function getCustomFieldsSnapshot(): CustomFieldsState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

export function getServerCustomFieldsSnapshot(): CustomFieldsState {
  return SERVER_SNAPSHOT;
}

export function subscribeCustomFields(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(CUSTOM_FIELDS_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  const unsubWs = subscribeWorkspace(() => {
    void ensureCustomFieldsHydrated();
    onStoreChange();
  });
  return () => {
    window.removeEventListener(CUSTOM_FIELDS_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
    unsubWs();
  };
}

export function activeDefinitions(
  state: CustomFieldsState,
  appliesTo?: CustomFieldAppliesTo,
): CustomFieldDefinition[] {
  return state.definitions
    .filter((d) => !d.archived)
    .filter((d) => (appliesTo ? d.appliesTo.includes(appliesTo) : true))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export function emptyDefinition(
  fieldType: CustomFieldType = "text",
): CustomFieldDefinition {
  const t = nowIso();
  return {
    id: createCustomFieldId(),
    name: "",
    fieldType,
    appliesTo: [],
    options: fieldType === "select" ? ["Option 1"] : [],
    required: false,
    sortOrder: 0,
    archived: false,
    createdAt: t,
    updatedAt: t,
  };
}

function saveError(err: unknown, fallback: string): string {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
}

async function persistDefinitionRow(
  definition: CustomFieldDefinition,
): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  if (browserIsOffline()) throw new Error("You're offline. Connect and try again.");
  const { error } = await workspaceClient()
    .from("custom_field_definitions")
    .upsert(definitionToRow(definition, ws.orgId), { onConflict: "id" });
  if (error) throw error;
  lastSyncError = null;
}

async function persistDefinitionPatch(
  definitionId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  if (browserIsOffline()) throw new Error("You're offline. Connect and try again.");
  const { data, error } = await workspaceClient()
    .from("custom_field_definitions")
    .update({ ...fields, updated_at: nowIso() })
    .eq("id", definitionId)
    .eq("organization_id", ws.orgId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Custom field didn't save");
  lastSyncError = null;
}

function nextSortOrder(definitions: CustomFieldDefinition[]): number {
  return definitions.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
}

export async function upsertDefinition(
  input: CustomFieldDefinition,
): Promise<
  | { ok: true; definition: CustomFieldDefinition }
  | { ok: false; reason: string }
> {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "Name is required." };
  if (!isCustomFieldType(input.fieldType)) {
    return { ok: false, reason: "Pick a field type." };
  }
  if (!Array.isArray(input.appliesTo) || input.appliesTo.length === 0) {
    return { ok: false, reason: "Choose where this field applies." };
  }
  const appliesTo = parseAppliesTo(input.appliesTo);
  if (!appliesTo.length) {
    return { ok: false, reason: "Choose where this field applies." };
  }
  const fieldType = input.fieldType;
  const options = fieldType === "select" ? parseOptions(input.options) : [];
  if (fieldType === "select" && options.length === 0) {
    return { ok: false, reason: "Dropdowns need at least one option." };
  }

  const state = readLocal();
  const existing = state.definitions.find((d) => d.id === input.id);
  const lockedType = existing?.fieldType ?? fieldType;
  const definition: CustomFieldDefinition = {
    ...input,
    name,
    fieldType: lockedType,
    appliesTo,
    options: lockedType === "select" ? parseOptions(input.options) : [],
    // v1: required UI removed; keep column always false (no migration).
    required: false,
    sortOrder: existing
      ? existing.sortOrder
      : nextSortOrder(state.definitions),
    archived: existing?.archived ?? false,
    createdAt: existing?.createdAt ?? input.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };
  if (definition.fieldType === "select" && definition.options.length === 0) {
    return { ok: false, reason: "Dropdowns need at least one option." };
  }

  try {
    await persistDefinitionRow(definition);
  } catch (err) {
    return { ok: false, reason: saveError(err, "Custom field didn't save") };
  }

  const definitions = existing
    ? state.definitions.map((d) => (d.id === definition.id ? definition : d))
    : [...state.definitions, definition];

  writeLocal({ ...state, definitions });
  return { ok: true, definition };
}

export async function archiveDefinition(
  definitionId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const state = readLocal();
  if (!state.definitions.some((d) => d.id === definitionId)) {
    return { ok: false, reason: "Field not found." };
  }
  try {
    await persistDefinitionPatch(definitionId, { archived: true });
  } catch (err) {
    return { ok: false, reason: saveError(err, "Custom field didn't save") };
  }
  writeLocal({
    ...state,
    definitions: state.definitions.map((d) =>
      d.id === definitionId
        ? { ...d, archived: true, updatedAt: nowIso() }
        : d,
    ),
  });
  return { ok: true };
}

export async function restoreDefinition(
  definitionId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const state = readLocal();
  if (!state.definitions.some((d) => d.id === definitionId)) {
    return { ok: false, reason: "Field not found." };
  }
  try {
    await persistDefinitionPatch(definitionId, { archived: false });
  } catch (err) {
    return { ok: false, reason: saveError(err, "Custom field didn't save") };
  }
  writeLocal({
    ...state,
    definitions: state.definitions.map((d) =>
      d.id === definitionId
        ? { ...d, archived: false, updatedAt: nowIso() }
        : d,
    ),
  });
  return { ok: true };
}

export async function moveDefinition(
  definitionId: string,
  direction: -1 | 1,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const state = readLocal();
  const active = activeDefinitions(state);
  const index = active.findIndex((row) => row.id === definitionId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= active.length) return { ok: true };
  const next = active.slice();
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved!);
  const changed = next
    .map((row, sortOrder) => ({ row, sortOrder }))
    .filter(({ row, sortOrder }) => row.sortOrder !== sortOrder);
  const now = nowIso();
  try {
    for (const { row, sortOrder } of changed) {
      await persistDefinitionPatch(row.id, { sort_order: sortOrder });
    }
  } catch (err) {
    return { ok: false, reason: saveError(err, "Custom field didn't save") };
  }
  const orderById = new Map(next.map((row, sortOrder) => [row.id, sortOrder]));
  writeLocal({
    ...state,
    definitions: state.definitions.map((row) => {
      const sortOrder = orderById.get(row.id);
      if (sortOrder === undefined || row.sortOrder === sortOrder) return row;
      return { ...row, sortOrder, updatedAt: now };
    }),
  });
  return { ok: true };
}

/* —— Remote sync —— */

type DefinitionRow = {
  id: string;
  organization_id: string;
  name: string;
  field_type: string;
  applies_to: string[];
  options: unknown;
  required: boolean;
  sort_order: number;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

function definitionToRow(
  definition: CustomFieldDefinition,
  organizationId: string,
): DefinitionRow {
  return {
    id: definition.id,
    organization_id: organizationId,
    name: definition.name,
    field_type: definition.fieldType,
    applies_to: definition.appliesTo,
    options: definition.options,
    required: definition.required,
    sort_order: definition.sortOrder,
    archived: definition.archived,
    created_at: definition.createdAt,
    updated_at: definition.updatedAt,
  };
}

function definitionFromRow(row: DefinitionRow): CustomFieldDefinition | null {
  return normalizeDefinition({
    id: row.id,
    name: row.name,
    fieldType: row.field_type,
    appliesTo: row.applies_to,
    options: row.options,
    required: row.required,
    sortOrder: row.sort_order,
    archived: row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function loadRemote(orgId: string): Promise<CustomFieldsState | null> {
  const sb = workspaceClient();
  const { data, error } = await sb
    .from("custom_field_definitions")
    .select("*")
    .eq("organization_id", orgId);
  if (error) throw error;
  if (!data?.length) return null;
  const definitions = data
    .map((row) => definitionFromRow(row as DefinitionRow))
    .filter((d): d is CustomFieldDefinition => Boolean(d));
  if (!definitions.length) return null;
  return {
    definitions: definitions.sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
    ),
    updatedAt: nowIso(),
  };
}

async function seedRemote(
  orgId: string,
  orgSlug: string | null,
): Promise<CustomFieldsState> {
  const sb = workspaceClient();
  const definitions = DEFAULT_CUSTOM_FIELD_DEFINITIONS.map((d) => ({
    ...d,
    id: orgScopedSeedId(d.id, orgId, orgSlug),
  }));
  const { error } = await sb.from("custom_field_definitions").upsert(
    definitions.map((d) => definitionToRow(d, orgId)),
    { onConflict: "id" },
  );
  if (error) throw error;
  return { definitions, updatedAt: nowIso() };
}

export function invalidateCustomFieldsHydration(): void {
  hydratedFromRemote = false;
  hydratedOrgId = null;
  hydratePromise = null;
}

/** Read the saved field list again. A failed reload keeps the copy on screen. */
export async function reloadCustomFields(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (!hydratedFromRemote || hydratedOrgId !== ws.orgId) {
    await ensureCustomFieldsHydrated();
    return;
  }
  try {
    const remote = await loadRemote(ws.orgId);
    if (remote) writeLocal(remote);
    lastSyncError = null;
  } catch (err) {
    lastSyncError = saveError(err, "Custom fields could not sync from Postgres");
    emitCustomFields();
  }
}

export async function ensureCustomFieldsHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote && hydratedOrgId === ws.orgId) return;
  if (hydratePromise) return hydratePromise;

  const orgId = ws.orgId;
  const orgSlug = ws.orgSlug;
  if (hydratedOrgId !== orgId) {
    hydratedFromRemote = false;
    hydratedOrgId = orgId;
  }

  hydratePromise = (async () => {
    try {
      const remote = await loadRemote(orgId);
      if (remote) {
        writeLocal(remote);
        hydratedFromRemote = true;
        hydratedOrgId = orgId;
        lastSyncError = null;
        return;
      }
      const seeded = await seedRemote(orgId, orgSlug);
      writeLocal(seeded);
      hydratedFromRemote = true;
      hydratedOrgId = orgId;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Custom fields could not sync from Postgres";
      hydratedFromRemote = false;
      emitCustomFields();
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
