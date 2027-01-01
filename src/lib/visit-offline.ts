/**
 * Device cache for tech visit work when the shop write cannot land.
 * Job snapshots live in localStorage so a reload can restore them before paint.
 * Photo bytes live in IndexedDB.
 * Both stores are scoped to one org and one signed-in user.
 */

import type { Customer } from "@/lib/customers";
import type { Job, VisitPhotoStub } from "@/lib/schedule";
import type { Crew, TeamMember } from "@/lib/team";
import type { MembershipRole } from "@/lib/permissions";
import type { WorkspaceSettings } from "@/lib/settings";

export const VISIT_OFFLINE_EVENT = "jobsflow-visit-offline-change";
export const OFFLINE_CONFLICT_MARK = "[Offline conflict]";
const SCOPE_KEY = "jobsflow.visit-offline.scope.v2";
const LEGACY_JOBS_KEY = "jobsflow.visit-offline.v1";
const LEGACY_PHOTO_DB = "jobsflow-visit-photos";

export type VisitOfflineConflict = {
  officeUpdatedAt: string;
  officeVisitNotes: string;
  techVisitNotes: string;
  /** Full tech visit kept beside the office row. */
  techJob: Job;
};

export type VisitOfflineRecord = {
  job: Job;
  /** Server updatedAt the tech started from. */
  baseUpdatedAt: string;
  pending: boolean;
  conflict: VisitOfflineConflict | null;
  /** Job as it was before the first offline edit. Missing on older records. */
  startedFrom?: Job;
  /** True when the server will not take this visit from this tech. */
  refused?: boolean;
};

export type VisitOfflineWorkspace = {
  orgId: string;
  userId: string;
  orgName: string | null;
  orgSlug: string | null;
  userEmail: string | null;
  membershipRole: MembershipRole | null;
  customers: Customer[];
  members: TeamMember[];
  crews: Crew[];
  settings: WorkspaceSettings;
};

type VisitOfflineState = {
  jobs: Record<string, VisitOfflineRecord>;
};

type VisitOfflineScope = {
  orgId: string;
  userId: string;
  cacheJobs: boolean;
};

let memoryScope: VisitOfflineScope | null = null;

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function scopeToken(orgId: string, userId: string): string {
  return `${orgId}.${userId}`;
}

function jobsKey(scope: VisitOfflineScope): string {
  return `jobsflow.visit-offline.v2.${scopeToken(scope.orgId, scope.userId)}`;
}

function workspaceKey(scope: VisitOfflineScope): string {
  return `jobsflow.visit-offline.workspace.v2.${scopeToken(scope.orgId, scope.userId)}`;
}

function photoDbName(scope: VisitOfflineScope): string {
  return `jobsflow-visit-photos.${scopeToken(scope.orgId, scope.userId)}`;
}

export function bindVisitOfflineScope(input: {
  orgId: string;
  userId: string;
  cacheJobs: boolean;
}) {
  memoryScope = {
    orgId: input.orgId,
    userId: input.userId,
    cacheJobs: input.cacheJobs,
  };
  if (!canUseStorage()) return;
  writeLocal(SCOPE_KEY, JSON.stringify(memoryScope));
}

export function readVisitOfflineScope(): VisitOfflineScope | null {
  if (memoryScope) return memoryScope;
  if (!canUseStorage()) return null;
  try {
    const raw = localStorage.getItem(SCOPE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VisitOfflineScope>;
    if (!parsed.orgId || !parsed.userId) return null;
    memoryScope = {
      orgId: parsed.orgId,
      userId: parsed.userId,
      cacheJobs: Boolean(parsed.cacheJobs),
    };
    return memoryScope;
  } catch {
    return null;
  }
}

export function visitOfflineCacheEnabled(): boolean {
  return Boolean(readVisitOfflineScope()?.cacheJobs);
}

function readState(): VisitOfflineState {
  const scope = readVisitOfflineScope();
  if (!canUseStorage() || !scope) return { jobs: {} };
  try {
    const raw = localStorage.getItem(jobsKey(scope));
    if (!raw) return { jobs: {} };
    const parsed = JSON.parse(raw) as Partial<VisitOfflineState>;
    if (!parsed.jobs || typeof parsed.jobs !== "object") return { jobs: {} };
    return { jobs: parsed.jobs };
  } catch {
    return { jobs: {} };
  }
}

/** localStorage can throw when the phone is out of quota. A cache miss must not stop a shop save. */
function writeLocal(key: string, value: string) {
  if (!canUseStorage()) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Quota or private-mode failures stay on this device cache only.
  }
}

function writeState(state: VisitOfflineState) {
  const scope = readVisitOfflineScope();
  if (!canUseStorage() || !scope) return;
  writeLocal(jobsKey(scope), JSON.stringify(state));
  window.dispatchEvent(new Event(VISIT_OFFLINE_EVENT));
}

export function saveVisitOfflineWorkspace(snapshot: VisitOfflineWorkspace) {
  const scope = readVisitOfflineScope();
  if (!canUseStorage() || !scope || !scope.cacheJobs) return;
  if (scope.orgId !== snapshot.orgId || scope.userId !== snapshot.userId) return;
  writeLocal(workspaceKey(scope), JSON.stringify(snapshot));
}

export function readVisitOfflineWorkspace(): VisitOfflineWorkspace | null {
  const scope = readVisitOfflineScope();
  if (!canUseStorage() || !scope) return null;
  try {
    const raw = localStorage.getItem(workspaceKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VisitOfflineWorkspace;
    if (parsed.orgId !== scope.orgId || parsed.userId !== scope.userId) return null;
    if (!Array.isArray(parsed.customers)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function visitWorkSignature(job: Job): string {
  return JSON.stringify({
    status: job.status,
    visitNotes: job.visitNotes,
    customerReportNotes: job.customerReportNotes,
    checklistItems: job.checklistItems,
    attachedChecklists: job.attachedChecklists,
    customFieldValues: job.customFieldValues,
    charges: job.charges,
    beforePhotos: (job.beforePhotos || []).map((photo) => photo.id),
    afterPhotos: (job.afterPhotos || []).map((photo) => photo.id),
    startedAt: job.startedAt,
    pausedAt: job.pausedAt,
    onSiteAccumulatedMs: job.onSiteAccumulatedMs,
    completedAt: job.completedAt,
  });
}

/** True when the office row moved after the tech's base and the visit work differs. */
export function visitOfflineConflict(
  baseUpdatedAt: string,
  local: Job,
  server: Job,
): boolean {
  if (!server.updatedAt || server.updatedAt <= baseUpdatedAt) return false;
  return visitWorkSignature(local) !== visitWorkSignature(server);
}

function checklistSummary(job: Job): string {
  const items = job.checklistItems || [];
  if (!items.length) return "(no checklist)";
  return items
    .map((item) => `${item.done ? "done" : "open"}: ${item.label}`)
    .join("; ");
}

function attachedChecklistSummary(job: Job): string {
  const attached = job.attachedChecklists || [];
  if (!attached.length) return "(no attached checklists)";
  return attached
    .map((form) => {
      const answers = (form.items || [])
        .map((item) => {
          const value =
            item.type === "checkbox"
              ? item.checked
                ? "yes"
                : "no"
              : item.type === "number"
                ? item.numberValue == null
                  ? ""
                  : String(item.numberValue)
                : item.textValue;
          return `${item.label}: ${value || "(blank)"}`;
        })
        .join("; ");
      return `${form.templateName}: ${answers || "(no answers)"}`;
    })
    .join(" | ");
}

function chargeSummary(job: Job): string {
  const charges = job.charges || [];
  if (!charges.length) return "(no charges)";
  return charges
    .map((charge) => `${charge.kind} ${charge.label} ${charge.amountCents}`)
    .join("; ");
}

export function conflictNote(tech: Job, office: Job): string {
  const techNotes = tech.visitNotes.trim() || "(no visit notes)";
  const officeNotes = office.visitNotes.trim() || "(no visit notes)";
  return [
    OFFLINE_CONFLICT_MARK,
    "The tech saved this visit while offline, and the office changed it too.",
    "The office row was kept. The tech copy is below.",
    `Tech status: ${tech.status}`,
    `Tech started: ${tech.startedAt || "(none)"}`,
    `Tech paused: ${tech.pausedAt || "(none)"}`,
    `Tech completed: ${tech.completedAt || "(none)"}`,
    `Tech on-site ms: ${tech.onSiteAccumulatedMs || 0}`,
    `Tech visit notes: ${techNotes}`,
    `Tech customer notes: ${tech.customerReportNotes.trim() || "(none)"}`,
    `Tech checklist: ${checklistSummary(tech)}`,
    `Tech attached checklists: ${attachedChecklistSummary(tech)}`,
    `Tech charges: ${chargeSummary(tech)}`,
    `Office status: ${office.status}`,
    `Office visit notes: ${officeNotes}`,
  ].join("\n");
}

export function jobHasOfflineConflict(job: Job): boolean {
  return (job.internalNotes || "").includes(OFFLINE_CONFLICT_MARK);
}

export const MISSING_PHOTO_MARK = "[Photo missing]";

/** Drop local photos whose bytes are gone, and flag the job once. */
export function dropMissingVisitPhotos(job: Job, missingIds: string[]): Job {
  if (!missingIds.length) return job;
  const missing = new Set(missingIds);
  const keep = (photos: Job["beforePhotos"]) =>
    (photos || []).filter((photo) => !missing.has(photo.id));
  const note = `${MISSING_PHOTO_MARK} A photo saved on this phone is gone and was removed from the visit.`;
  const internalNotes = (job.internalNotes || "").includes(MISSING_PHOTO_MARK)
    ? job.internalNotes
    : [job.internalNotes, note].filter((part) => part.trim()).join("\n\n");
  return {
    ...job,
    beforePhotos: keep(job.beforePhotos),
    afterPhotos: keep(job.afterPhotos),
    internalNotes,
  };
}

export function jobHasLocalVisitPhotos(job: Job): boolean {
  const photos = [...(job.beforePhotos || []), ...(job.afterPhotos || [])];
  return photos.some((photo) => isLocalVisitPhoto(photo));
}

export function readVisitOfflineRecord(jobId: string): VisitOfflineRecord | null {
  return readState().jobs[jobId] ?? null;
}

export function listPendingVisitJobs(): VisitOfflineRecord[] {
  return Object.values(readState().jobs).filter(
    (record) => record.pending && !record.refused,
  );
}

export function listRefusedVisitJobs(): VisitOfflineRecord[] {
  return Object.values(readState().jobs).filter((record) => record.refused);
}

export function listCachedVisitJobs(): Job[] {
  return Object.values(readState().jobs).map((record) => record.job);
}

export function hasVisitOfflineCache(): boolean {
  return Object.keys(readState().jobs).length > 0 || Boolean(readVisitOfflineWorkspace());
}

export function rememberVisitJob(
  job: Job,
  opts?: {
    pending?: boolean;
    baseUpdatedAt?: string;
    startedFrom?: Job;
    refused?: boolean;
  },
) {
  if (!visitOfflineCacheEnabled()) return;
  const state = readState();
  const prev = state.jobs[job.id];
  const pending = opts?.pending ?? prev?.pending ?? false;
  const startedFrom =
    opts?.startedFrom ??
    prev?.startedFrom ??
    (pending && prev && !prev.pending ? prev.job : undefined);
  state.jobs[job.id] = {
    job: cloneVisitJob(job),
    baseUpdatedAt: opts?.baseUpdatedAt ?? prev?.baseUpdatedAt ?? job.updatedAt,
    pending,
    conflict: prev?.conflict ?? null,
    startedFrom: startedFrom ? cloneVisitJob(startedFrom) : undefined,
    refused: opts?.refused ?? prev?.refused ?? false,
  };
  writeState(state);
}

export function markVisitJobSynced(job: Job) {
  if (!readVisitOfflineScope()) return;
  const state = readState();
  if (!state.jobs[job.id] && !visitOfflineCacheEnabled()) return;
  state.jobs[job.id] = {
    job: cloneVisitJob(job),
    baseUpdatedAt: job.updatedAt,
    pending: false,
    conflict: null,
    refused: false,
  };
  writeState(state);
}

export function markVisitJobConflict(
  officeJob: Job,
  conflict: VisitOfflineConflict,
  baseUpdatedAt: string,
) {
  const state = readState();
  state.jobs[officeJob.id] = {
    job: officeJob,
    baseUpdatedAt,
    pending: false,
    conflict,
  };
  writeState(state);
}

/**
 * Overlay cached visit work onto the jobs just loaded for this device.
 * Never adds a cached job that is not already in the loaded list.
 */
export function overlayVisitOfflineJobs(jobs: Job[]): Job[] {
  const cached = readState().jobs;
  if (Object.keys(cached).length === 0) return jobs;
  return jobs.map((job) => {
    const record = cached[job.id];
    if (!record) return job;
    if (record.pending || record.refused) return record.job;
    return job;
  });
}

/**
 * Drop synced visit copies from other days.
 * Pending work and unresolved conflicts stay, even when the job date is not today.
 */
export function dropStaleVisitJobs(today: string) {
  if (!readVisitOfflineScope()) return;
  const state = readState();
  let changed = false;
  for (const [id, record] of Object.entries(state.jobs)) {
    if (record.pending || record.conflict || record.refused) continue;
    if (record.job.date === today) continue;
    delete state.jobs[id];
    changed = true;
  }
  if (changed) writeState(state);
}

export function cacheTodayVisitJobs(
  jobs: Job[],
  today: string,
  assigned?: { memberId: string | null; crewIds: string[] },
) {
  if (!visitOfflineCacheEnabled()) return;
  dropStaleVisitJobs(today);
  const state = readState();
  for (const job of jobs) {
    if (job.date !== today) continue;
    if (assigned?.memberId) {
      const assignedToTech =
        job.assigneeId === assigned.memberId ||
        Boolean(job.crewId && assigned.crewIds.includes(job.crewId));
      if (!assignedToTech) continue;
    }
    const prev = state.jobs[job.id];
    if (prev?.pending || prev?.conflict || prev?.refused) continue;
    state.jobs[job.id] = {
      job: cloneVisitJob(job),
      baseUpdatedAt: job.updatedAt,
      pending: false,
      conflict: null,
    };
  }
  writeState(state);
}

function deletePhotoDb(name: string): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

/** Drop this device's visit cache, photos, and the previous unscoped keys. */
export async function clearVisitOfflineCache(): Promise<void> {
  const scope = readVisitOfflineScope();
  if (canUseStorage()) {
    if (scope) {
      localStorage.removeItem(jobsKey(scope));
      localStorage.removeItem(workspaceKey(scope));
    }
    localStorage.removeItem(SCOPE_KEY);
    localStorage.removeItem(LEGACY_JOBS_KEY);
  }
  memoryScope = null;
  if (scope) await deletePhotoDb(photoDbName(scope));
  await deletePhotoDb(LEGACY_PHOTO_DB);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(VISIT_OFFLINE_EVENT));
  }
}

export async function clearVisitOfflineServiceWorker(): Promise<void> {
  if (typeof window === "undefined") return;
  if ("caches" in window) {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith("jobsflow-visit-offline"))
        .map((key) => caches.delete(key)),
    );
  }
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration(
    "/visit-offline-sw.js",
  );
  registration?.active?.postMessage("jobsflow-visit-offline-clear");
  registration?.waiting?.postMessage("jobsflow-visit-offline-clear");
}

function openPhotoDb(): Promise<IDBDatabase> {
  const scope = readVisitOfflineScope();
  if (!scope) return Promise.reject(new Error("Visit photo cache is not scoped"));
  const name = photoDbName(scope);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("photos")) {
        db.createObjectStore("photos");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Photo cache failed"));
  });
}

export async function saveVisitPhotoBlob(
  photoId: string,
  blob: Blob,
): Promise<void> {
  const db = await openPhotoDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").put(blob, photoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save photo"));
  });
  db.close();
}

export async function readVisitPhotoBlob(photoId: string): Promise<Blob | null> {
  const db = await openPhotoDb();
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction("photos", "readonly");
    const request = tx.objectStore("photos").get(photoId);
    request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read photo"));
  });
  db.close();
  return blob;
}

export async function deleteVisitPhotoBlob(photoId: string): Promise<void> {
  const db = await openPhotoDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").delete(photoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not clear photo"));
  });
  db.close();
}

export function isLocalVisitPhoto(photo: VisitPhotoStub): boolean {
  return Boolean(photo.path?.startsWith("local:"));
}

export async function localVisitPhotoUrl(
  photo: VisitPhotoStub,
): Promise<string | null> {
  if (!isLocalVisitPhoto(photo)) return photo.url ?? null;
  const blob = await readVisitPhotoBlob(photo.id);
  if (!blob) return photo.url ?? null;
  return URL.createObjectURL(blob);
}

/** Rebuild object URLs for photos that were kept on this device. */
export async function restoreLocalVisitPhotos(jobs: Job[]): Promise<Job[]> {
  async function restore(photos: VisitPhotoStub[] | undefined) {
    if (!photos?.length) return photos;
    const next: VisitPhotoStub[] = [];
    for (const photo of photos) {
      if (!isLocalVisitPhoto(photo)) {
        next.push(photo);
        continue;
      }
      const url = await localVisitPhotoUrl(photo);
      next.push(url ? { ...photo, url } : photo);
    }
    return next;
  }

  const restored: Job[] = [];
  for (const job of jobs) {
    const beforePhotos = await restore(job.beforePhotos);
    const afterPhotos = await restore(job.afterPhotos);
    if (beforePhotos === job.beforePhotos && afterPhotos === job.afterPhotos) {
      restored.push(job);
      continue;
    }
    restored.push({
      ...job,
      beforePhotos: beforePhotos ?? job.beforePhotos,
      afterPhotos: afterPhotos ?? job.afterPhotos,
    });
  }
  return restored;
}

const VISIT_MERGE_FIELDS = [
  "status",
  "startedAt",
  "pausedAt",
  "completedAt",
  "onSiteAccumulatedMs",
  "visitNotes",
  "customerReportNotes",
  "checklistItems",
  "attachedChecklists",
  "customFieldValues",
  "beforePhotos",
  "afterPhotos",
  "charges",
  "visits",
  "currentVisitIndex",
  "workOrderPhase",
] as const;

/** Fields a tech can save that are not visit work, assignment, prices, or billing. */
const TECH_OTHER_FIELDS = [
  "title",
  "service",
  "address",
  "date",
  "startTime",
  "durationMinutes",
  "priority",
  "sortOrder",
  "driveMinutes",
  "liveEtaMinutes",
  "liveEtaUpdatedAt",
  "liveEtaStatus",
  "lat",
  "lng",
  "onDemand",
  "rescheduledFrom",
  "notes",
  "partsRequestId",
  "diagnoseNotes",
  "accessNotes",
  "internalNotes",
] as const;

const VISIT_NOTE_SKIP = new Set(["visits", "currentVisitIndex", "workOrderPhase"]);

function sameVisitValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function cloneVisitJob(job: Job): Job {
  return JSON.parse(JSON.stringify(job)) as Job;
}

function photoSummary(photos: Job["beforePhotos"] | undefined): string {
  const list = photos || [];
  if (!list.length) return "(no photos)";
  return list.map((photo) => photo.id).join(", ");
}

function officeVisitValueText(field: string, office: Job): string {
  if (field === "checklistItems") return checklistSummary(office);
  if (field === "attachedChecklists") return attachedChecklistSummary(office);
  if (field === "charges") {
    const charges = office.charges || [];
    if (!charges.length) return "(no charges)";
    return charges.map((charge) => charge.label).join("; ");
  }
  if (field === "beforePhotos") return photoSummary(office.beforePhotos);
  if (field === "afterPhotos") return photoSummary(office.afterPhotos);
  const value = office[field as keyof Job];
  if (value == null || value === "") return "(none)";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "(changed)";
}

/** Put the tech's visit edits on the current office row. */
export function mergeOfflineVisitWork(startedFrom: Job, tech: Job, office: Job): Job {
  const merged: Job = { ...office };
  const officeChanges: string[] = [];
  for (const field of TECH_OTHER_FIELDS) {
    const techChanged = !sameVisitValue(startedFrom[field], tech[field]);
    const officeChanged = !sameVisitValue(startedFrom[field], office[field]);
    if (techChanged && !officeChanged) merged[field] = tech[field] as never;
  }
  for (const field of VISIT_MERGE_FIELDS) {
    if (field === "customFieldValues") {
      const started = startedFrom.customFieldValues || {};
      const techValues = tech.customFieldValues || {};
      const officeValues = office.customFieldValues || {};
      const keys = new Set([
        ...Object.keys(started),
        ...Object.keys(techValues),
        ...Object.keys(officeValues),
      ]);
      const next = { ...officeValues };
      let techChangedAny = false;
      for (const key of keys) {
        const techChanged = !sameVisitValue(started[key], techValues[key]);
        if (!techChanged) continue;
        techChangedAny = true;
        next[key] = techValues[key] ?? null;
        const officeChanged = !sameVisitValue(started[key], officeValues[key]);
        if (officeChanged && !sameVisitValue(techValues[key], officeValues[key])) {
          officeChanges.push(
            `Office custom field ${key}: ${
              officeValues[key] == null || officeValues[key] === ""
                ? "(none)"
                : String(officeValues[key])
            }`,
          );
        }
      }
      if (techChangedAny) merged.customFieldValues = next;
      continue;
    }
    const techChanged = !sameVisitValue(startedFrom[field], tech[field]);
    if (!techChanged) continue;
    merged[field] = tech[field] as never;
    const officeChanged = !sameVisitValue(startedFrom[field], office[field]);
    if (
      officeChanged &&
      !sameVisitValue(tech[field], office[field]) &&
      !VISIT_NOTE_SKIP.has(field)
    ) {
      officeChanges.push(`Office ${field}: ${officeVisitValueText(field, office)}`);
    }
  }
  if (officeChanges.length) {
    merged.internalNotes = [merged.internalNotes, ...officeChanges]
      .filter((part) => String(part || "").trim())
      .join("\n\n");
  }
  merged.updatedAt = new Date().toISOString();
  return merged;
}

export function techAssignedToJob(
  job: Pick<Job, "assigneeId" | "crewId">,
  member: { id: string; crewIds: string[] } | null | undefined,
): boolean {
  if (!member) return false;
  if (job.assigneeId && job.assigneeId === member.id) return true;
  return Boolean(job.crewId && member.crewIds.includes(job.crewId));
}

export function markVisitJobRefused(job: Job) {
  if (!readVisitOfflineScope()) return;
  const state = readState();
  const prev = state.jobs[job.id];
  state.jobs[job.id] = {
    job: cloneVisitJob(job),
    baseUpdatedAt: prev?.baseUpdatedAt ?? job.updatedAt,
    pending: false,
    conflict: prev?.conflict ?? null,
    startedFrom: prev?.startedFrom ? cloneVisitJob(prev.startedFrom) : undefined,
    refused: true,
  };
  writeState(state);
}

export function dropVisitOfflineJob(jobId: string) {
  const state = readState();
  if (!state.jobs[jobId]) return;
  delete state.jobs[jobId];
  writeState(state);
}

export function browserIsOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
