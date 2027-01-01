/** Checklist templates — named forms with checkbox | number | short_text items. */

import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceClient,
} from "@/lib/workspace/store";
import { browserIsOffline } from "@/lib/visit-offline";
import { createEntityId, isDemoSeedOrgSlug, orgScopedSeedId } from "@/lib/ids";

export type ChecklistItemType = "checkbox" | "number" | "short_text";

export type ChecklistTemplateItem = {
  id: string;
  label: string;
  type: ChecklistItemType;
  required: boolean;
  /** Optional unit for number items (e.g. °F, ea). */
  unit: string;
  sortOrder: number;
};

export type ChecklistTemplate = {
  id: string;
  name: string;
  description: string;
  items: ChecklistTemplateItem[];
  /** Seeded starter — shops may edit freely. */
  isSeed: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Snapshotted item + answer on a job/visit. */
export type JobChecklistAnswerItem = {
  id: string;
  label: string;
  type: ChecklistItemType;
  required: boolean;
  unit: string;
  sortOrder: number;
  checked: boolean;
  numberValue: number | null;
  textValue: string;
};

export type JobChecklistAttachment = {
  id: string;
  templateId: string;
  templateName: string;
  items: JobChecklistAnswerItem[];
  attachedAt: string;
};

export type ChecklistsState = {
  templates: ChecklistTemplate[];
  updatedAt: string | null;
};

export const CHECKLISTS_STORAGE_KEY = "proflow.checklists.v1";
export const CHECKLISTS_CHANGE_EVENT = "proflow-checklists-change";

export const ITEM_TYPE_LABELS: Record<ChecklistItemType, string> = {
  checkbox: "Checkbox",
  number: "Number",
  short_text: "Short text",
};

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createChecklistId(prefix = "tpl"): string {
  return id(prefix);
}

export function createChecklistItemId(): string {
  return id("cq");
}

export function createAttachmentId(): string {
  return id("att");
}

function nowIso(): string {
  return new Date().toISOString();
}

function tpl(
  partial: Omit<ChecklistTemplate, "createdAt" | "updatedAt" | "archived" | "isSeed"> & {
    isSeed?: boolean;
    archived?: boolean;
    createdAt?: string;
    updatedAt?: string;
  },
): ChecklistTemplate {
  const t = partial.createdAt ?? "2026-12-05T18:00:00.000Z";
  return {
    isSeed: partial.isSeed ?? false,
    archived: partial.archived ?? false,
    createdAt: t,
    updatedAt: partial.updatedAt ?? t,
    ...partial,
  };
}

/** Three vertical-agnostic starters — HVAC example + two trade-neutral. */
export const DEFAULT_CHECKLIST_TEMPLATES: ChecklistTemplate[] = [
  tpl({
    id: "tpl-hvac-readings",
    name: "HVAC service readings",
    description:
      "Example readings form — shops can edit or replace for any trade.",
    isSeed: true,
    items: [
      {
        id: "cq-system-serviced",
        label: "System serviced",
        type: "checkbox",
        required: true,
        unit: "",
        sortOrder: 0,
      },
      {
        id: "cq-filter-size",
        label: "Filter size",
        type: "short_text",
        required: false,
        unit: "",
        sortOrder: 1,
      },
      {
        id: "cq-temp-split",
        label: "Temperature split",
        type: "number",
        required: true,
        unit: "°F",
        sortOrder: 2,
      },
      {
        id: "cq-issues-notes",
        label: "Issues / notes",
        type: "short_text",
        required: false,
        unit: "",
        sortOrder: 3,
      },
    ],
  }),
  tpl({
    id: "tpl-visit-safety",
    name: "Visit safety closeout",
    description: "Trade-neutral site safety and handoff checks before leaving.",
    isSeed: true,
    items: [
      {
        id: "cq-hazards",
        label: "Site hazards reviewed",
        type: "checkbox",
        required: true,
        unit: "",
        sortOrder: 0,
      },
      {
        id: "cq-ppe",
        label: "PPE worn for the work",
        type: "checkbox",
        required: true,
        unit: "",
        sortOrder: 1,
      },
      {
        id: "cq-walkthrough",
        label: "Customer walkthrough done",
        type: "checkbox",
        required: false,
        unit: "",
        sortOrder: 2,
      },
      {
        id: "cq-follow-up",
        label: "Follow-up needed",
        type: "short_text",
        required: false,
        unit: "",
        sortOrder: 3,
      },
    ],
  }),
  tpl({
    id: "tpl-materials-used",
    name: "Materials used",
    description: "Generic parts / materials capture for any visit.",
    isSeed: true,
    items: [
      {
        id: "cq-parts",
        label: "Parts / materials installed",
        type: "short_text",
        required: true,
        unit: "",
        sortOrder: 0,
      },
      {
        id: "cq-qty",
        label: "Quantity",
        type: "number",
        required: false,
        unit: "ea",
        sortOrder: 1,
      },
      {
        id: "cq-warranty",
        label: "Warranty sticker applied",
        type: "checkbox",
        required: false,
        unit: "",
        sortOrder: 2,
      },
      {
        id: "cq-mat-notes",
        label: "Notes",
        type: "short_text",
        required: false,
        unit: "",
        sortOrder: 3,
      },
    ],
  }),
];

function cloneDefault(): ChecklistsState {
  return {
    templates: DEFAULT_CHECKLIST_TEMPLATES.map((t) => ({
      ...t,
      items: t.items.map((i) => ({ ...i })),
    })),
    updatedAt: null,
  };
}

function normalizeItem(raw: unknown, index: number): ChecklistTemplateItem | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const type =
    row.type === "checkbox" || row.type === "number" || row.type === "short_text"
      ? row.type
      : null;
  if (!type) return null;
  const label = typeof row.label === "string" ? row.label.trim() : "";
  if (!label) return null;
  return {
    id: typeof row.id === "string" && row.id ? row.id : createChecklistItemId(),
    label,
    type,
    required: Boolean(row.required),
    unit: typeof row.unit === "string" ? row.unit : "",
    sortOrder:
      typeof row.sortOrder === "number"
        ? row.sortOrder
        : typeof row.sort_order === "number"
          ? row.sort_order
          : index,
  };
}

function normalizeTemplate(raw: unknown): ChecklistTemplate | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) return null;
  const items = Array.isArray(row.items)
    ? row.items
        .map((item, i) => normalizeItem(item, i))
        .filter((item): item is ChecklistTemplateItem => Boolean(item))
        .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];
  return {
    id: typeof row.id === "string" && row.id ? row.id : createChecklistId(),
    name,
    description: typeof row.description === "string" ? row.description : "",
    items,
    isSeed: Boolean(row.isSeed ?? row.is_seed),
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

function emptyChecklists(): ChecklistsState {
  return { templates: [], updatedAt: null };
}

function preferDemoFallback(): boolean {
  const ws = getWorkspaceState();
  if (!ws.orgId) return true;
  return isDemoSeedOrgSlug(ws.orgSlug);
}

function checklistsStorageKey(orgId: string | null | undefined): string {
  return orgId ? `${CHECKLISTS_STORAGE_KEY}:${orgId}` : CHECKLISTS_STORAGE_KEY;
}

function parseState(raw: string | null): ChecklistsState {
  const fallback = preferDemoFallback() ? cloneDefault() : emptyChecklists();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<ChecklistsState>;
    const templates = Array.isArray(parsed.templates)
      ? parsed.templates
          .map((t) => normalizeTemplate(t))
          .filter((t): t is ChecklistTemplate => Boolean(t))
      : fallback.templates;
    const byId = new Map(templates.map((t) => [t.id, t]));
    // Only merge fixed demo PKs for local preview / named demo orgs.
    if (preferDemoFallback()) {
      for (const seed of DEFAULT_CHECKLIST_TEMPLATES) {
        if (!byId.has(seed.id)) {
          byId.set(seed.id, {
            ...seed,
            items: seed.items.map((i) => ({ ...i })),
          });
        }
      }
    }
    return {
      templates: Array.from(byId.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return fallback;
  }
}

let memoryState: ChecklistsState = cloneDefault();
let cachedRaw: string | null = null;
let cachedStorageKey: string | null = null;
const SERVER_SNAPSHOT = emptyChecklists();
let hydratedFromRemote = false;
let hydratedOrgId: string | null = null;
let hydratePromise: Promise<void> | null = null;

function readLocal(): ChecklistsState {
  if (typeof window === "undefined") return memoryState;
  const ws = getWorkspaceState();
  const key = checklistsStorageKey(ws.orgId);
  const raw = window.localStorage.getItem(key);
  if (raw === cachedRaw && key === cachedStorageKey) return memoryState;
  cachedRaw = raw;
  cachedStorageKey = key;
  memoryState = parseState(raw);
  return memoryState;
}

let lastSyncError: string | null = null;

export function getChecklistsSyncError(): string | null {
  return lastSyncError;
}

function emitChecklists() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CHECKLISTS_CHANGE_EVENT));
}

function writeLocal(next: ChecklistsState) {
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const ws = getWorkspaceState();
    const key = checklistsStorageKey(ws.orgId);
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    cachedStorageKey = key;
    window.localStorage.setItem(key, raw);
    emitChecklists();
  }
}

export function getChecklistsSnapshot(): ChecklistsState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

/** True once this org's checklist templates have been read from Postgres. */
export function isChecklistsHydratedForOrg(orgId: string): boolean {
  return hydratedFromRemote && hydratedOrgId === orgId;
}

export function getServerChecklistsSnapshot(): ChecklistsState {
  return SERVER_SNAPSHOT;
}

export function subscribeChecklists(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(CHECKLISTS_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  const unsubWs = subscribeWorkspace(() => {
    void ensureChecklistsHydrated();
    onStoreChange();
  });
  return () => {
    window.removeEventListener(CHECKLISTS_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
    unsubWs();
  };
}

export function activeTemplates(state: ChecklistsState): ChecklistTemplate[] {
  return state.templates
    .filter((t) => !t.archived)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getTemplate(
  state: ChecklistsState,
  templateId: string,
): ChecklistTemplate | undefined {
  return state.templates.find((t) => t.id === templateId);
}

export function emptyTemplateItem(
  type: ChecklistItemType = "checkbox",
): ChecklistTemplateItem {
  return {
    id: createChecklistItemId(),
    label: "",
    type,
    required: false,
    unit: type === "number" ? "" : "",
    sortOrder: 0,
  };
}

export function emptyTemplate(): ChecklistTemplate {
  const t = nowIso();
  return {
    id: createChecklistId(),
    name: "",
    description: "",
    items: [emptyTemplateItem("checkbox")],
    isSeed: false,
    archived: false,
    createdAt: t,
    updatedAt: t,
  };
}

function saveError(err: unknown, fallback: string): string {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
}

async function persistTemplateRow(template: ChecklistTemplate): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  if (browserIsOffline()) throw new Error("You're offline. Connect and try again.");
  const { error } = await workspaceClient()
    .from("checklist_templates")
    .upsert(templateToRow(template, ws.orgId), { onConflict: "id" });
  if (error) throw error;
  lastSyncError = null;
}

async function persistTemplateArchived(
  templateId: string,
  archived: boolean,
): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  if (browserIsOffline()) throw new Error("You're offline. Connect and try again.");
  const { data, error } = await workspaceClient()
    .from("checklist_templates")
    .update({ archived, updated_at: nowIso() })
    .eq("id", templateId)
    .eq("organization_id", ws.orgId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Checklist didn't save");
  lastSyncError = null;
}

export async function upsertTemplate(
  input: ChecklistTemplate,
): Promise<{ ok: true; template: ChecklistTemplate } | { ok: false; reason: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "Name is required." };
  if (input.items.some((item) => !item.label.trim())) {
    return { ok: false, reason: "Enter the question wording." };
  }
  const items = input.items.map((item, index) => ({
    ...item,
    label: item.label.trim(),
    sortOrder: index,
    unit: item.type === "number" ? item.unit.trim() : "",
  }));
  if (!items.length) {
    return { ok: false, reason: "Add at least one item with a label." };
  }
  for (const item of items) {
    if (
      item.type !== "checkbox" &&
      item.type !== "number" &&
      item.type !== "short_text"
    ) {
      return { ok: false, reason: "Item type must be checkbox, number, or short text." };
    }
  }

  const state = readLocal();
  const existing = state.templates.find((t) => t.id === input.id);
  const template: ChecklistTemplate = {
    ...input,
    name,
    description: input.description.trim(),
    items,
    isSeed: existing?.isSeed ?? input.isSeed,
    archived: existing?.archived ?? false,
    createdAt: existing?.createdAt ?? input.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };

  try {
    await persistTemplateRow(template);
  } catch (err) {
    return { ok: false, reason: saveError(err, "Checklist didn't save") };
  }

  const templates = existing
    ? state.templates.map((t) => (t.id === template.id ? template : t))
    : [...state.templates, template];

  writeLocal({ ...state, templates });
  return { ok: true, template };
}

export async function archiveTemplate(
  templateId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const state = readLocal();
  const existing = state.templates.find((t) => t.id === templateId);
  if (!existing) return { ok: false, reason: "Template not found." };
  try {
    await persistTemplateArchived(templateId, true);
  } catch (err) {
    return { ok: false, reason: saveError(err, "Checklist didn't save") };
  }
  writeLocal({
    ...state,
    templates: state.templates.map((t) =>
      t.id === templateId ? { ...t, archived: true, updatedAt: nowIso() } : t,
    ),
  });
  return { ok: true };
}

export async function restoreTemplate(
  templateId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const state = readLocal();
  const existing = state.templates.find((t) => t.id === templateId);
  if (!existing) return { ok: false, reason: "Template not found." };
  try {
    await persistTemplateArchived(templateId, false);
  } catch (err) {
    return { ok: false, reason: saveError(err, "Checklist didn't save") };
  }
  writeLocal({
    ...state,
    templates: state.templates.map((t) =>
      t.id === templateId ? { ...t, archived: false, updatedAt: nowIso() } : t,
    ),
  });
  return { ok: true };
}

export async function duplicateTemplate(
  templateId: string,
): Promise<
  | { ok: true; template: ChecklistTemplate }
  | { ok: false; reason: string }
> {
  const state = readLocal();
  const source = state.templates.find((t) => t.id === templateId);
  if (!source) return { ok: false, reason: "Template not found." };
  const copy: ChecklistTemplate = {
    ...source,
    id: createChecklistId(),
    name: `${source.name} (copy)`,
    isSeed: false,
    archived: false,
    items: source.items.map((item) => ({
      ...item,
      id: createChecklistItemId(),
    })),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  try {
    await persistTemplateRow(copy);
  } catch (err) {
    return { ok: false, reason: saveError(err, "Checklist didn't save") };
  }
  writeLocal({ ...state, templates: [...state.templates, copy] });
  return { ok: true, template: copy };
}

/* —— Job attachment helpers —— */

export function snapshotAttachment(
  template: ChecklistTemplate,
): JobChecklistAttachment {
  return {
    id: createAttachmentId(),
    templateId: template.id,
    templateName: template.name,
    attachedAt: nowIso(),
    items: template.items
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => ({
        id: item.id,
        label: item.label,
        type: item.type,
        required: item.required,
        unit: item.unit,
        sortOrder: item.sortOrder,
        checked: false,
        numberValue: null,
        textValue: "",
      })),
  };
}

export function isAnswerItemFilled(item: JobChecklistAnswerItem): boolean {
  if (item.type === "checkbox") return item.checked;
  if (item.type === "number") {
    return item.numberValue !== null && !Number.isNaN(item.numberValue);
  }
  return item.textValue.trim().length > 0;
}

export function attachmentProgress(attachment: JobChecklistAttachment): {
  done: number;
  total: number;
  requiredLeft: number;
} {
  const total = attachment.items.length;
  const done = attachment.items.filter(isAnswerItemFilled).length;
  const requiredLeft = attachment.items.filter(
    (item) => item.required && !isAnswerItemFilled(item),
  ).length;
  return { done, total, requiredLeft };
}

export function attachedChecklistsReady(
  attachments: JobChecklistAttachment[] | undefined | null,
): boolean {
  const list = attachments || [];
  return list.every((att) => attachmentProgress(att).requiredLeft === 0);
}

export function requiredChecklistBlockers(
  attachments: JobChecklistAttachment[] | undefined | null,
): string[] {
  const blockers: string[] = [];
  for (const att of attachments || []) {
    const missing = att.items.filter(
      (item) => item.required && !isAnswerItemFilled(item),
    );
    if (missing.length) {
      blockers.push(
        `${att.templateName}: ${missing.map((m) => m.label).join(", ")}`,
      );
    }
  }
  return blockers;
}

/* —— Remote sync — Postgres is source of truth when org is online —— */

type TemplateRow = {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  items: unknown;
  is_seed: boolean;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

function templateToRow(
  template: ChecklistTemplate,
  organizationId: string,
): TemplateRow {
  return {
    id: template.id,
    organization_id: organizationId,
    name: template.name,
    description: template.description,
    items: template.items,
    is_seed: template.isSeed,
    archived: template.archived,
    created_at: template.createdAt,
    updated_at: template.updatedAt,
  };
}

function templateFromRow(row: TemplateRow): ChecklistTemplate | null {
  return normalizeTemplate({
    id: row.id,
    name: row.name,
    description: row.description,
    items: row.items,
    isSeed: row.is_seed,
    archived: row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function loadRemote(orgId: string): Promise<ChecklistsState | null> {
  const sb = workspaceClient();
  const { data, error } = await sb
    .from("checklist_templates")
    .select("*")
    .eq("organization_id", orgId);
  if (error) throw error;
  if (!data?.length) return null;
  const templates = data
    .map((row) => templateFromRow(row as TemplateRow))
    .filter((t): t is ChecklistTemplate => Boolean(t));
  if (!templates.length) return null;
  return { templates, updatedAt: nowIso() };
}

async function seedRemote(orgId: string, orgSlug: string | null): Promise<ChecklistsState> {
  const sb = workspaceClient();
  const templates = DEFAULT_CHECKLIST_TEMPLATES.map((t) => ({
    ...t,
    id: orgScopedSeedId(t.id, orgId, orgSlug),
  }));
  const { error } = await sb.from("checklist_templates").upsert(
    templates.map((t) => templateToRow(t, orgId)),
    { onConflict: "id" },
  );
  if (error) throw error;
  return { templates, updatedAt: nowIso() };
}

export function invalidateChecklistsHydration(): void {
  hydratedFromRemote = false;
  hydratedOrgId = null;
  hydratePromise = null;
}

/** Read the saved checklist list again. A failed reload keeps the copy on screen. */
export async function reloadChecklists(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (!hydratedFromRemote || hydratedOrgId !== ws.orgId) {
    await ensureChecklistsHydrated();
    return;
  }
  try {
    const remote = await loadRemote(ws.orgId);
    if (remote) writeLocal(remote);
    lastSyncError = null;
  } catch (err) {
    lastSyncError = saveError(err, "Checklists could not sync from Postgres");
    emitChecklists();
  }
}

export async function ensureChecklistsHydrated(): Promise<void> {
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
      // Starter templates with org-scoped ids (not Greg customers/jobs).
      const seeded = await seedRemote(orgId, orgSlug);
      writeLocal(seeded);
      hydratedFromRemote = true;
      hydratedOrgId = orgId;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Checklists could not sync from Postgres";
      hydratedFromRemote = false;
      emitChecklists();
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
