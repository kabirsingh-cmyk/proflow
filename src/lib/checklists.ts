/** Checklist templates — named forms with checkbox | number | short_text items. */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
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

function writeLocal(next: ChecklistsState, opts?: { skipRemote?: boolean }) {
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
  if (!opts?.skipRemote) {
    void persistRemote(memoryState).catch((err) => {
      lastSyncError =
        err instanceof Error ? err.message : "Checklists sync failed";
      emitChecklists();
    });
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

export function upsertTemplate(
  input: ChecklistTemplate,
): { ok: true; template: ChecklistTemplate } | { ok: false; reason: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "Name is required." };
  const items = input.items
    .map((item, index) => ({
      ...item,
      label: item.label.trim(),
      sortOrder: index,
      unit: item.type === "number" ? item.unit.trim() : "",
    }))
    .filter((item) => item.label.length > 0);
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

  const templates = existing
    ? state.templates.map((t) => (t.id === template.id ? template : t))
    : [...state.templates, template];

  writeLocal({ ...state, templates });
  return { ok: true, template };
}

export function archiveTemplate(templateId: string): boolean {
  const state = readLocal();
  const templates = state.templates.map((t) =>
    t.id === templateId ? { ...t, archived: true, updatedAt: nowIso() } : t,
  );
  if (!state.templates.some((t) => t.id === templateId)) return false;
  writeLocal({ ...state, templates });
  return true;
}

export function restoreTemplate(templateId: string): boolean {
  const state = readLocal();
  const templates = state.templates.map((t) =>
    t.id === templateId ? { ...t, archived: false, updatedAt: nowIso() } : t,
  );
  if (!state.templates.some((t) => t.id === templateId)) return false;
  writeLocal({ ...state, templates });
  return true;
}

export function duplicateTemplate(templateId: string): ChecklistTemplate | null {
  const state = readLocal();
  const source = state.templates.find((t) => t.id === templateId);
  if (!source) return null;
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
  writeLocal({ ...state, templates: [...state.templates, copy] });
  return copy;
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

export function migrateAttachedChecklists(raw: unknown): JobChecklistAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const items = Array.isArray(row.items)
        ? row.items
            .map((item, index) => {
              if (!item || typeof item !== "object") return null;
              const it = item as Record<string, unknown>;
              const type =
                it.type === "checkbox" ||
                it.type === "number" ||
                it.type === "short_text"
                  ? it.type
                  : null;
              if (!type) return null;
              const label = typeof it.label === "string" ? it.label : "";
              if (!label) return null;
              return {
                id:
                  typeof it.id === "string" && it.id
                    ? it.id
                    : createChecklistItemId(),
                label,
                type,
                required: Boolean(it.required),
                unit: typeof it.unit === "string" ? it.unit : "",
                sortOrder:
                  typeof it.sortOrder === "number" ? it.sortOrder : index,
                checked: Boolean(it.checked),
                numberValue:
                  typeof it.numberValue === "number"
                    ? it.numberValue
                    : it.numberValue === null
                      ? null
                      : null,
                textValue: typeof it.textValue === "string" ? it.textValue : "",
              } satisfies JobChecklistAnswerItem;
            })
            .filter((item): item is JobChecklistAnswerItem => Boolean(item))
        : [];
      return {
        id:
          typeof row.id === "string" && row.id
            ? row.id
            : createAttachmentId(),
        templateId:
          typeof row.templateId === "string" ? row.templateId : "",
        templateName:
          typeof row.templateName === "string"
            ? row.templateName
            : "Checklist",
        items,
        attachedAt:
          typeof row.attachedAt === "string" ? row.attachedAt : nowIso(),
      } satisfies JobChecklistAttachment;
    })
    .filter((att): att is JobChecklistAttachment => Boolean(att));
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
  const sb = createClient();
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
  const sb = createClient();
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

async function persistRemote(state: ChecklistsState): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const sb = createClient();
  const { error } = await sb.from("checklist_templates").upsert(
    state.templates.map((t) => templateToRow(t, ws.orgId!)),
    { onConflict: "id" },
  );
  if (error) throw error;
  lastSyncError = null;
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
        writeLocal(remote, { skipRemote: true });
        hydratedFromRemote = true;
        hydratedOrgId = orgId;
        lastSyncError = null;
        return;
      }
      // Starter templates with org-scoped ids (not Greg customers/jobs).
      const seeded = await seedRemote(orgId, orgSlug);
      writeLocal(seeded, { skipRemote: true });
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
