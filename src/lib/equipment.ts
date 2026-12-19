/**
 * Equipment registry (F6) — customer/site gear + job attach.
 * Types/helpers for AI #2 plate photo (propose→confirm via
 * `/api/ai/data-plate`), #8 customer memory, and Ask (`equipment_at_site`).
 * Vision lives in `src/lib/ai/data-plate.ts` — this module only persists
 * confirmed fields (`source=plate_photo`, `source_photo_path`, `ai_run_id`).
 */

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createEntityId, isDemoSeedOrgSlug } from "@/lib/ids";
import {
  equipmentPhotoAttachFailureMessage,
  isEquipmentPhotoAttachFailure,
} from "@/lib/equipment-photo-attach";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export { persistedEquipmentIdFromPhotoAttachFailure } from "@/lib/equipment-photo-attach";

export type EquipmentKind =
  | "furnace"
  | "ac_condenser"
  | "heat_pump"
  | "water_heater"
  | "boiler"
  | "panel"
  | "other";

export type EquipmentSource = "manual" | "plate_photo" | "import";

export type JobEquipmentAction =
  | "serviced"
  | "installed"
  | "replaced"
  | "removed"
  | "inspected";

/** Freeform plate / nameplate attributes — capacity, fuel, refrigerant, voltage… */
export type EquipmentAttributes = {
  capacity?: string;
  fuel?: string;
  refrigerant?: string;
  voltage?: string;
  [key: string]: string | undefined;
};

export type Equipment = {
  id: string;
  customerId: string;
  siteId: string | null;
  kind: EquipmentKind;
  manufacturer: string;
  model: string;
  serial: string;
  manufacturedOn: string | null;
  installedOn: string | null;
  attributes: EquipmentAttributes;
  locationNote: string;
  source: EquipmentSource;
  sourcePhotoPath: string | null;
  aiRunId: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

export type JobEquipmentLink = {
  jobId: string;
  equipmentId: string;
  action: JobEquipmentAction;
  createdAt: string;
};

export type EquipmentState = {
  equipment: Equipment[];
  jobLinks: JobEquipmentLink[];
  updatedAt: string | null;
};

export const EQUIPMENT_STORAGE_KEY = "proflow.equipment.v1";
export const EQUIPMENT_CHANGE_EVENT = "proflow-equipment-change";

export const EQUIPMENT_KINDS: { value: EquipmentKind; label: string }[] = [
  { value: "furnace", label: "Furnace" },
  { value: "ac_condenser", label: "AC condenser" },
  { value: "heat_pump", label: "Heat pump" },
  { value: "water_heater", label: "Water heater" },
  { value: "boiler", label: "Boiler" },
  { value: "panel", label: "Panel" },
  { value: "other", label: "Other" },
];

export const JOB_EQUIPMENT_ACTIONS: {
  value: JobEquipmentAction;
  label: string;
}[] = [
  { value: "serviced", label: "Serviced" },
  { value: "installed", label: "Installed" },
  { value: "replaced", label: "Replaced" },
  { value: "removed", label: "Removed" },
  { value: "inspected", label: "Inspected" },
];

function nowIso(): string {
  return new Date().toISOString();
}

export function createEquipmentId(): string {
  return createEntityId("eq");
}

export function equipmentKindLabel(kind: EquipmentKind): string {
  return EQUIPMENT_KINDS.find((row) => row.value === kind)?.label ?? "Other";
}

export function jobEquipmentActionLabel(action: JobEquipmentAction): string {
  return (
    JOB_EQUIPMENT_ACTIONS.find((row) => row.value === action)?.label ?? action
  );
}

/** One-line label for lists, job cards, and future Ask / memory prompts. */
export function equipmentDisplayLabel(eq: Equipment): string {
  const makeModel = [eq.manufacturer, eq.model].filter(Boolean).join(" ").trim();
  const head = makeModel || equipmentKindLabel(eq.kind);
  if (eq.serial.trim()) return `${head} · S/N ${eq.serial.trim()}`;
  return head;
}

export function equipmentSummaryLine(eq: Equipment): string {
  const bits = [
    equipmentKindLabel(eq.kind),
    eq.locationNote.trim() || null,
    eq.attributes.capacity ? `${eq.attributes.capacity}` : null,
    eq.attributes.refrigerant ? eq.attributes.refrigerant : null,
  ].filter(Boolean);
  return bits.join(" · ");
}

function isKind(value: unknown): value is EquipmentKind {
  return (
    value === "furnace" ||
    value === "ac_condenser" ||
    value === "heat_pump" ||
    value === "water_heater" ||
    value === "boiler" ||
    value === "panel" ||
    value === "other"
  );
}

function isSource(value: unknown): value is EquipmentSource {
  return value === "manual" || value === "plate_photo" || value === "import";
}

function isAction(value: unknown): value is JobEquipmentAction {
  return (
    value === "serviced" ||
    value === "installed" ||
    value === "replaced" ||
    value === "removed" ||
    value === "inspected"
  );
}

function normalizeAttributes(raw: unknown): EquipmentAttributes {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: EquipmentAttributes = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) {
      out[key] = value.trim();
    }
  }
  return out;
}

function normalizeEquipment(row: unknown): Equipment | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.customerId !== "string") return null;
  return {
    id: r.id,
    customerId: r.customerId,
    siteId: typeof r.siteId === "string" ? r.siteId : null,
    kind: isKind(r.kind) ? r.kind : "other",
    manufacturer: typeof r.manufacturer === "string" ? r.manufacturer : "",
    model: typeof r.model === "string" ? r.model : "",
    serial: typeof r.serial === "string" ? r.serial : "",
    manufacturedOn:
      typeof r.manufacturedOn === "string" ? r.manufacturedOn : null,
    installedOn: typeof r.installedOn === "string" ? r.installedOn : null,
    attributes: normalizeAttributes(r.attributes),
    locationNote: typeof r.locationNote === "string" ? r.locationNote : "",
    source: isSource(r.source) ? r.source : "manual",
    sourcePhotoPath:
      typeof r.sourcePhotoPath === "string" ? r.sourcePhotoPath : null,
    aiRunId: typeof r.aiRunId === "string" ? r.aiRunId : null,
    verifiedBy: typeof r.verifiedBy === "string" ? r.verifiedBy : null,
    verifiedAt: typeof r.verifiedAt === "string" ? r.verifiedAt : null,
    archived: Boolean(r.archived),
    createdAt: typeof r.createdAt === "string" ? r.createdAt : nowIso(),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : nowIso(),
  };
}

function normalizeLink(row: unknown): JobEquipmentLink | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.jobId !== "string" || typeof r.equipmentId !== "string") {
    return null;
  }
  return {
    jobId: r.jobId,
    equipmentId: r.equipmentId,
    action: isAction(r.action) ? r.action : "serviced",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : nowIso(),
  };
}

function cloneDefault(): EquipmentState {
  return { equipment: [], jobLinks: [], updatedAt: null };
}

/** Classic demo PKs from `demoSeedEquipment` — never push to real orgs. */
const DEMO_EQUIPMENT_IDS = new Set([
  "eq-chen-rtu-1",
  "eq-chen-rtu-2",
  "eq-chen-split-1",
]);
const DEMO_CUSTOMER_ID = "cus-chen";
const DEMO_JOB_IDS = new Set(["job-chen-mow"]);

function isClassicDemoEquipment(eq: Equipment): boolean {
  return (
    DEMO_EQUIPMENT_IDS.has(eq.id) || eq.customerId === DEMO_CUSTOMER_ID
  );
}

function isClassicDemoLink(link: JobEquipmentLink): boolean {
  return (
    DEMO_EQUIPMENT_IDS.has(link.equipmentId) || DEMO_JOB_IDS.has(link.jobId)
  );
}

function scrubClassicDemoSeed(state: EquipmentState): EquipmentState {
  const equipment = state.equipment.filter((row) => !isClassicDemoEquipment(row));
  const jobLinks = state.jobLinks.filter((link) => !isClassicDemoLink(link));
  if (
    equipment.length === state.equipment.length &&
    jobLinks.length === state.jobLinks.length
  ) {
    return state;
  }
  return { equipment, jobLinks, updatedAt: nowIso() };
}

function demoSeedEquipment(): { equipment: Equipment[]; jobLinks: JobEquipmentLink[] } {
  const at = "2026-12-07T18:00:00.000Z";
  const equipment: Equipment[] = [
    {
      id: "eq-chen-rtu-1",
      customerId: "cus-chen",
      siteId: "site-chen-1",
      kind: "ac_condenser",
      manufacturer: "Carrier",
      model: "50TC-D16",
      serial: "4918X12345",
      manufacturedOn: "2018-06-01",
      installedOn: "2019-03-12",
      attributes: {
        capacity: "13 ton",
        refrigerant: "R-410A",
        voltage: "208/230V-3",
      },
      locationNote: "Roof RTU-1 (north)",
      source: "manual",
      sourcePhotoPath: null,
      aiRunId: null,
      verifiedBy: "Greg Edwards",
      verifiedAt: at,
      archived: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      id: "eq-chen-rtu-2",
      customerId: "cus-chen",
      siteId: "site-chen-1",
      kind: "ac_condenser",
      manufacturer: "Carrier",
      model: "50TC-D14",
      serial: "4919Y67890",
      manufacturedOn: "2019-04-01",
      installedOn: "2019-08-20",
      attributes: {
        capacity: "12.5 ton",
        refrigerant: "R-410A",
        voltage: "208/230V-3",
      },
      locationNote: "Roof RTU-2 (south)",
      source: "manual",
      sourcePhotoPath: null,
      aiRunId: null,
      verifiedBy: null,
      verifiedAt: null,
      archived: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      id: "eq-chen-split-1",
      customerId: "cus-chen",
      siteId: "site-chen-2",
      kind: "heat_pump",
      manufacturer: "Mitsubishi",
      model: "PUZ-A36NKA7",
      serial: "12U000123",
      manufacturedOn: null,
      installedOn: "2021-11-02",
      attributes: {
        capacity: "3 ton",
        refrigerant: "R-410A",
      },
      locationNote: "Suite 200 mech closet",
      source: "manual",
      sourcePhotoPath: null,
      aiRunId: null,
      verifiedBy: null,
      verifiedAt: null,
      archived: false,
      createdAt: at,
      updatedAt: at,
    },
  ];
  const jobLinks: JobEquipmentLink[] = [
    {
      jobId: "job-chen-mow",
      equipmentId: "eq-chen-rtu-1",
      action: "serviced",
      createdAt: at,
    },
    {
      jobId: "job-chen-mow",
      equipmentId: "eq-chen-rtu-2",
      action: "inspected",
      createdAt: at,
    },
  ];
  return { equipment, jobLinks };
}

function parseState(raw: string | null): EquipmentState {
  if (!raw) return cloneDefault();
  try {
    const parsed = JSON.parse(raw) as Partial<EquipmentState>;
    const equipment = Array.isArray(parsed.equipment)
      ? parsed.equipment
          .map((row) => normalizeEquipment(row))
          .filter((row): row is Equipment => Boolean(row))
      : [];
    const jobLinks = Array.isArray(parsed.jobLinks)
      ? parsed.jobLinks
          .map((row) => normalizeLink(row))
          .filter((row): row is JobEquipmentLink => Boolean(row))
      : [];
    return {
      equipment,
      jobLinks,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return cloneDefault();
  }
}

let memoryState: EquipmentState = cloneDefault();
let cachedRaw: string | null = null;
const SERVER_SNAPSHOT = cloneDefault();
let hydratedFromRemote = false;
let hydratePromise: Promise<void> | null = null;
let lastSyncError: string | null = null;

export function getEquipmentSyncError(): string | null {
  return lastSyncError;
}

function readLocal(): EquipmentState {
  if (typeof window === "undefined") return memoryState;
  const raw = window.localStorage.getItem(EQUIPMENT_STORAGE_KEY);
  if (raw === cachedRaw) return memoryState;
  cachedRaw = raw;
  memoryState = parseState(raw);
  return memoryState;
}

function writeLocal(next: EquipmentState, opts?: { skipRemote?: boolean }) {
  const previous = memoryState;
  memoryState = { ...next, updatedAt: nowIso() };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(memoryState);
    cachedRaw = raw;
    window.localStorage.setItem(EQUIPMENT_STORAGE_KEY, raw);
    window.dispatchEvent(new Event(EQUIPMENT_CHANGE_EVENT));
  }
  if (!opts?.skipRemote) {
    void persistRemote(memoryState, previous).catch((err) => {
      lastSyncError =
        err instanceof Error ? err.message : "Equipment sync failed";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(EQUIPMENT_CHANGE_EVENT));
      }
    });
  }
}

export function getEquipmentSnapshot(): EquipmentState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!getWorkspaceState().ready) return SERVER_SNAPSHOT;
  return readLocal();
}

export function getServerEquipmentSnapshot(): EquipmentState {
  return SERVER_SNAPSHOT;
}

export function subscribeEquipment(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = () => onStoreChange();
  window.addEventListener(EQUIPMENT_CHANGE_EVENT, onEvent);
  const unsubWs = subscribeWorkspace(() => onStoreChange());
  return () => {
    window.removeEventListener(EQUIPMENT_CHANGE_EVENT, onEvent);
    unsubWs();
  };
}

/**
 * Demo Chen RTUs only for named demo orgs once workspace is ready.
 * Never seed into empty/localStorage before org is known (pollutes real orgs).
 */
function ensureDemoSeed(): void {
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isDemoSeedOrgSlug(ws.orgSlug)) return;
  const state = readLocal();
  if (state.equipment.length > 0) return;
  const seed = demoSeedEquipment();
  writeLocal(
    {
      equipment: seed.equipment,
      jobLinks: seed.jobLinks,
      updatedAt: nowIso(),
    },
    { skipRemote: true },
  );
}

/** Drop classic Chen demo rows stuck in localStorage on real orgs. */
function scrubDemoSeedForRealOrg(): void {
  const ws = getWorkspaceState();
  if (!ws.orgId || isDemoSeedOrgSlug(ws.orgSlug)) return;
  const state = readLocal();
  const scrubbed = scrubClassicDemoSeed(state);
  if (scrubbed === state) return;
  writeLocal(scrubbed, { skipRemote: true });
}

export type UpsertEquipmentInput = {
  id?: string;
  customerId: string;
  siteId?: string | null;
  kind?: EquipmentKind;
  manufacturer?: string;
  model?: string;
  serial?: string;
  manufacturedOn?: string | null;
  installedOn?: string | null;
  attributes?: EquipmentAttributes;
  locationNote?: string;
  source?: EquipmentSource;
  sourcePhotoPath?: string | null;
  aiRunId?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  archived?: boolean;
};

function buildUpsertedEquipment(
  input: UpsertEquipmentInput,
  state: EquipmentState,
): { next: Equipment; equipment: Equipment[]; at: string } {
  const existing = input.id
    ? state.equipment.find((row) => row.id === input.id)
    : undefined;
  const at = nowIso();
  const next: Equipment = {
    id: existing?.id ?? input.id ?? createEquipmentId(),
    customerId: input.customerId,
    siteId:
      input.siteId !== undefined
        ? input.siteId
        : (existing?.siteId ?? null),
    kind: input.kind ?? existing?.kind ?? "other",
    manufacturer: (input.manufacturer ?? existing?.manufacturer ?? "").trim(),
    model: (input.model ?? existing?.model ?? "").trim(),
    serial: (input.serial ?? existing?.serial ?? "").trim(),
    manufacturedOn:
      input.manufacturedOn !== undefined
        ? input.manufacturedOn
        : (existing?.manufacturedOn ?? null),
    installedOn:
      input.installedOn !== undefined
        ? input.installedOn
        : (existing?.installedOn ?? null),
    attributes: normalizeAttributes(
      input.attributes ?? existing?.attributes ?? {},
    ),
    locationNote: (
      input.locationNote ??
      existing?.locationNote ??
      ""
    ).trim(),
    source: input.source ?? existing?.source ?? "manual",
    sourcePhotoPath:
      input.sourcePhotoPath !== undefined
        ? input.sourcePhotoPath
        : (existing?.sourcePhotoPath ?? null),
    aiRunId:
      input.aiRunId !== undefined
        ? input.aiRunId
        : (existing?.aiRunId ?? null),
    verifiedBy:
      input.verifiedBy !== undefined
        ? input.verifiedBy
        : (existing?.verifiedBy ?? null),
    verifiedAt:
      input.verifiedAt !== undefined
        ? input.verifiedAt
        : (existing?.verifiedAt ?? null),
    archived: input.archived ?? existing?.archived ?? false,
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
  };

  const equipment = existing
    ? state.equipment.map((row) => (row.id === next.id ? next : row))
    : [next, ...state.equipment];

  return { next, equipment, at };
}

export function upsertEquipment(input: UpsertEquipmentInput): Equipment {
  const state = readLocal();
  const { next, equipment, at } = buildUpsertedEquipment(input, state);
  writeLocal({ ...state, equipment, updatedAt: at });
  return next;
}

/**
 * Row persisted, but plate photo upload / second save failed (#37).
 * Callers should keep the dialog open, stash `equipment.id` on the draft,
 * and let Save retry the same unit (pending plate file is already retained).
 */
export class EquipmentPhotoAttachError extends Error {
  readonly equipment: Equipment;

  constructor(equipment: Equipment, cause?: unknown) {
    super(equipmentPhotoAttachFailureMessage(equipment.id, cause));
    this.name = "EquipmentPhotoAttachError";
    this.equipment = equipment;
  }
}

export function isEquipmentPhotoAttachError(
  err: unknown,
): err is EquipmentPhotoAttachError {
  return (
    err instanceof EquipmentPhotoAttachError ||
    isEquipmentPhotoAttachFailure(err)
  );
}

/**
 * Upsert locally, then await Postgres persist. Throws if the server write
 * cannot run or fails — callers that log ai_outcomes must use this so
 * accepted/edited are never recorded on a local-only save.
 *
 * Optional `plateFile`: persist the row first, then upload/attach the plate
 * photo so a failed DB write never leaves storage orphans (#36).
 * If the row saves but photo attach fails, throws `EquipmentPhotoAttachError`
 * with the saved unit so retry updates the same id (#37).
 */
export async function upsertEquipmentAndPersist(
  input: UpsertEquipmentInput,
  opts?: {
    plateFile?: File | null;
    organizationId?: string | null;
  },
): Promise<Equipment> {
  const plateFile = opts?.plateFile ?? null;
  const organizationId = opts?.organizationId ?? null;

  const first = await persistEquipmentRow(input);
  if (!plateFile || !organizationId) return first;

  let uploadedPath: string | null = null;
  try {
    uploadedPath = await uploadEquipmentPlatePhoto({
      organizationId,
      customerId: input.customerId,
      file: plateFile,
    });
    return await persistEquipmentRow({
      ...input,
      id: first.id,
      sourcePhotoPath: uploadedPath,
    });
  } catch (err) {
    if (uploadedPath) {
      await removeEquipmentPlatePhoto(uploadedPath);
    }
    throw new EquipmentPhotoAttachError(first, err);
  }
}

async function persistEquipmentRow(
  input: UpsertEquipmentInput,
): Promise<Equipment> {
  const previous = readLocal();
  const { next, equipment, at } = buildUpsertedEquipment(input, previous);
  writeLocal(
    { ...previous, equipment, updatedAt: at },
    { skipRemote: true },
  );

  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) {
    const msg = "Equipment could not sync to the server";
    // Failed save leaves nothing behind locally (retry would duplicate it).
    writeLocal(previous, { skipRemote: true });
    lastSyncError = msg;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(EQUIPMENT_CHANGE_EVENT));
    }
    throw new Error(msg);
  }

  try {
    await persistRemote(readLocal(), previous);
    lastSyncError = null;
    return next;
  } catch (err) {
    // Failed save leaves nothing behind locally (retry would duplicate it).
    writeLocal(previous, { skipRemote: true });
    lastSyncError =
      err instanceof Error ? err.message : "Equipment sync failed";
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(EQUIPMENT_CHANGE_EVENT));
    }
    throw err instanceof Error ? err : new Error(lastSyncError);
  }
}

export function archiveEquipment(id: string): Equipment | null {
  const row = readLocal().equipment.find((item) => item.id === id);
  if (!row) return null;
  return upsertEquipment({ ...row, archived: true });
}

export function attachEquipmentToJob(opts: {
  jobId: string;
  equipmentId: string;
  action?: JobEquipmentAction;
}): JobEquipmentLink | null {
  const state = readLocal();
  const eq = state.equipment.find(
    (row) => row.id === opts.equipmentId && !row.archived,
  );
  if (!eq) return null;

  const existing = state.jobLinks.find(
    (link) =>
      link.jobId === opts.jobId && link.equipmentId === opts.equipmentId,
  );
  const link: JobEquipmentLink = {
    jobId: opts.jobId,
    equipmentId: opts.equipmentId,
    action: opts.action ?? existing?.action ?? "serviced",
    createdAt: existing?.createdAt ?? nowIso(),
  };
  const jobLinks = existing
    ? state.jobLinks.map((row) =>
        row.jobId === link.jobId && row.equipmentId === link.equipmentId
          ? link
          : row,
      )
    : [...state.jobLinks, link];
  writeLocal({ ...state, jobLinks, updatedAt: nowIso() });
  return link;
}

export function detachEquipmentFromJob(
  jobId: string,
  equipmentId: string,
): void {
  const state = readLocal();
  writeLocal({
    ...state,
    jobLinks: state.jobLinks.filter(
      (link) =>
        !(link.jobId === jobId && link.equipmentId === equipmentId),
    ),
    updatedAt: nowIso(),
  });
}

export function setJobEquipmentAction(
  jobId: string,
  equipmentId: string,
  action: JobEquipmentAction,
): JobEquipmentLink | null {
  return attachEquipmentToJob({ jobId, equipmentId, action });
}

/** Active (non-archived) equipment for a customer — customer page + #8 memory. */
export function equipmentForCustomer(customerId: string): Equipment[] {
  return readLocal()
    .equipment.filter(
      (row) => row.customerId === customerId && !row.archived,
    )
    .sort((a, b) => {
      const site = (a.siteId || "").localeCompare(b.siteId || "");
      if (site !== 0) return site;
      return equipmentDisplayLabel(a).localeCompare(equipmentDisplayLabel(b));
    });
}

/** Active equipment at a site — Ask tool `equipment_at_site` shape. */
export function equipmentAtSite(siteId: string): Equipment[] {
  return readLocal()
    .equipment.filter(
      (row) => row.siteId === siteId && !row.archived,
    )
    .sort((a, b) =>
      equipmentDisplayLabel(a).localeCompare(equipmentDisplayLabel(b)),
    );
}

/** Equipment attached to a job (with action). */
export function equipmentForJob(
  jobId: string,
): Array<{ equipment: Equipment; link: JobEquipmentLink }> {
  const state = readLocal();
  const byId = new Map(state.equipment.map((row) => [row.id, row]));
  return state.jobLinks
    .filter((link) => link.jobId === jobId)
    .map((link) => {
      const equipment = byId.get(link.equipmentId);
      if (!equipment || equipment.archived) return null;
      return { equipment, link };
    })
    .filter(
      (row): row is { equipment: Equipment; link: JobEquipmentLink } =>
        Boolean(row),
    )
    .sort((a, b) =>
      equipmentDisplayLabel(a.equipment).localeCompare(
        equipmentDisplayLabel(b.equipment),
      ),
    );
}

export function jobLinksForEquipment(equipmentId: string): JobEquipmentLink[] {
  return readLocal().jobLinks.filter(
    (link) => link.equipmentId === equipmentId,
  );
}

export function emptyEquipmentDraft(
  customerId: string,
  siteId?: string | null,
): UpsertEquipmentInput {
  return {
    customerId,
    siteId: siteId ?? null,
    kind: "other",
    manufacturer: "",
    model: "",
    serial: "",
    manufacturedOn: null,
    installedOn: null,
    attributes: {},
    locationNote: "",
    source: "manual",
  };
}

/**
 * Upload a plate photo after DB persist (not on propose / not before save)
 * so failed upserts leave no storage orphans.
 * Path: visit-photos/{org}/equipment/{customerId}/plate-….
 */
export async function uploadEquipmentPlatePhoto(opts: {
  organizationId: string;
  customerId: string;
  file: File;
}): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new Error("Sign in to a workspace to save the plate photo");
  }
  const sb = createClient();
  const ext =
    opts.file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
    (opts.file.type.includes("png")
      ? "png"
      : opts.file.type.includes("webp")
        ? "webp"
        : opts.file.type.includes("gif")
          ? "gif"
          : "jpg");
  const id = `plate-${Date.now().toString(36)}`;
  const path = `${opts.organizationId}/equipment/${opts.customerId || "unknown"}/${id}.${ext}`;
  const { error } = await sb.storage.from("visit-photos").upload(path, opts.file, {
    upsert: true,
    contentType: opts.file.type || "image/jpeg",
  });
  if (error) throw error;
  return path;
}

/** Best-effort delete when attach fails after upload (or legacy upload-before-save). */
export async function removeEquipmentPlatePhoto(path: string): Promise<void> {
  if (!path || !isSupabaseConfigured()) return;
  const { error } = await createClient()
    .storage.from("visit-photos")
    .remove([path]);
  if (error) console.error("[equipment] plate photo cleanup failed", error.message);
}

/* ---------- Supabase row mapping ---------- */

type EquipmentRow = {
  id: string;
  organization_id: string;
  customer_id: string;
  site_id: string | null;
  kind: string;
  manufacturer: string;
  model: string;
  serial: string;
  manufactured_on: string | null;
  installed_on: string | null;
  attributes: unknown;
  location_note: string;
  source: string;
  source_photo_path: string | null;
  ai_run_id: string | null;
  verified_by: string | null;
  verified_at: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

type JobEquipmentRow = {
  job_id: string;
  equipment_id: string;
  organization_id: string;
  action: string;
  created_at: string;
};

function equipmentToRow(eq: Equipment, orgId: string): EquipmentRow {
  return {
    id: eq.id,
    organization_id: orgId,
    customer_id: eq.customerId,
    site_id: eq.siteId,
    kind: eq.kind,
    manufacturer: eq.manufacturer,
    model: eq.model,
    serial: eq.serial,
    manufactured_on: eq.manufacturedOn,
    installed_on: eq.installedOn,
    attributes: eq.attributes,
    location_note: eq.locationNote,
    source: eq.source,
    source_photo_path: eq.sourcePhotoPath,
    ai_run_id: eq.aiRunId,
    verified_by: eq.verifiedBy,
    verified_at: eq.verifiedAt,
    archived: eq.archived,
    created_at: eq.createdAt,
    updated_at: eq.updatedAt,
  };
}

function equipmentFromRow(row: EquipmentRow): Equipment | null {
  return normalizeEquipment({
    id: row.id,
    customerId: row.customer_id,
    siteId: row.site_id,
    kind: row.kind,
    manufacturer: row.manufacturer,
    model: row.model,
    serial: row.serial,
    manufacturedOn: row.manufactured_on,
    installedOn: row.installed_on,
    attributes: row.attributes,
    locationNote: row.location_note,
    source: row.source,
    sourcePhotoPath: row.source_photo_path,
    aiRunId: row.ai_run_id,
    verifiedBy: row.verified_by,
    verifiedAt: row.verified_at,
    archived: row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function linkToRow(link: JobEquipmentLink, orgId: string): JobEquipmentRow {
  return {
    job_id: link.jobId,
    equipment_id: link.equipmentId,
    organization_id: orgId,
    action: link.action,
    created_at: link.createdAt,
  };
}

function linkFromRow(row: JobEquipmentRow): JobEquipmentLink | null {
  return normalizeLink({
    jobId: row.job_id,
    equipmentId: row.equipment_id,
    action: row.action,
    createdAt: row.created_at,
  });
}

async function loadRemote(orgId: string): Promise<EquipmentState | null> {
  try {
    const sb = createClient();
    const [eqRes, linkRes] = await Promise.all([
      sb.from("equipment").select("*").eq("organization_id", orgId),
      sb.from("job_equipment").select("*").eq("organization_id", orgId),
    ]);
    if (eqRes.error) return null;
    const equipment = (eqRes.data || [])
      .map((row) => equipmentFromRow(row as EquipmentRow))
      .filter((row): row is Equipment => Boolean(row));
    const jobLinks = (linkRes.data || [])
      .map((row) => linkFromRow(row as JobEquipmentRow))
      .filter((row): row is JobEquipmentLink => Boolean(row));
    if (!equipment.length && !jobLinks.length) return null;
    return { equipment, jobLinks, updatedAt: nowIso() };
  } catch {
    return null;
  }
}

async function persistRemote(
  state: EquipmentState,
  previous?: EquipmentState,
): Promise<void> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return;
  const sb = createClient();
  const orgId = ws.orgId;
  const demoOrg = isDemoSeedOrgSlug(ws.orgSlug);

  // Real orgs must never upsert classic Chen demo PKs (FK → cus-chen / job-chen-mow).
  const equipment = demoOrg
    ? state.equipment
    : state.equipment.filter((row) => !isClassicDemoEquipment(row));
  const jobLinks = demoOrg
    ? state.jobLinks
    : state.jobLinks.filter((link) => !isClassicDemoLink(link));

  if (equipment.length) {
    const { error } = await sb.from("equipment").upsert(
      equipment.map((row) => equipmentToRow(row, orgId)),
      { onConflict: "id" },
    );
    if (error) throw error;
  }

  // Only delete links this client just removed — never wipe remote rows that
  // other users/devices still have but this local copy hasn't loaded.
  if (previous) {
    const nextKeys = new Set(
      jobLinks.map((link) => `${link.jobId}::${link.equipmentId}`),
    );
    const removed = previous.jobLinks.filter((link) => {
      if (!demoOrg && isClassicDemoLink(link)) return false;
      return !nextKeys.has(`${link.jobId}::${link.equipmentId}`);
    });
    for (const link of removed) {
      const { error } = await sb
        .from("job_equipment")
        .delete()
        .eq("organization_id", orgId)
        .eq("job_id", link.jobId)
        .eq("equipment_id", link.equipmentId);
      if (error) throw error;
    }
  }

  if (jobLinks.length) {
    const { error } = await sb.from("job_equipment").upsert(
      jobLinks.map((link) => linkToRow(link, orgId)),
      { onConflict: "job_id,equipment_id" },
    );
    if (error) throw error;
  }

  lastSyncError = null;
}

export async function ensureEquipmentHydrated(): Promise<void> {
  if (typeof window === "undefined") return;

  const ws = getWorkspaceState();
  // Scrub pollution before any seed/persist; seed only for demo orgs when ready.
  scrubDemoSeedForRealOrg();
  ensureDemoSeed();

  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      scrubDemoSeedForRealOrg();
      const remote = await loadRemote(ws.orgId!);
      if (remote && (remote.equipment.length || remote.jobLinks.length)) {
        writeLocal(remote, { skipRemote: true });
        hydratedFromRemote = true;
        lastSyncError = null;
        return;
      }
      // Empty remote: densify demo seed only for named demo orgs.
      if (isDemoSeedOrgSlug(ws.orgSlug)) {
        ensureDemoSeed();
        const local = readLocal();
        if (local.equipment.length || local.jobLinks.length) {
          await persistRemote(local);
        }
        writeLocal(local, { skipRemote: true });
      } else {
        // Real org with empty remote — keep scrubbed empty local, do not seed.
        const local = scrubClassicDemoSeed(readLocal());
        writeLocal(local, { skipRemote: true });
      }
      hydratedFromRemote = true;
      lastSyncError = null;
    } catch (err) {
      lastSyncError =
        err instanceof Error
          ? err.message
          : "Equipment could not sync from Postgres";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(EQUIPMENT_CHANGE_EVENT));
      }
    }
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}
