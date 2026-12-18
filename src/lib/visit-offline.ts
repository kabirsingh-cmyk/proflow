/**
 * Device cache for tech visit work when the shop write cannot land.
 * Job snapshots live in localStorage so a reload can restore them before paint.
 * Photo bytes live in IndexedDB.
 */

import type { Job, VisitPhotoStub } from "@/lib/schedule";

export const VISIT_OFFLINE_KEY = "jobsflow.visit-offline.v1";
export const VISIT_OFFLINE_EVENT = "jobsflow-visit-offline-change";
export const OFFLINE_CONFLICT_MARK = "[Offline conflict]";

export type VisitOfflineConflict = {
  officeUpdatedAt: string;
  officeVisitNotes: string;
  techVisitNotes: string;
};

export type VisitOfflineRecord = {
  job: Job;
  /** Server updatedAt the tech started from. */
  baseUpdatedAt: string;
  pending: boolean;
  conflict: VisitOfflineConflict | null;
};

type VisitOfflineState = {
  jobs: Record<string, VisitOfflineRecord>;
};

const EMPTY: VisitOfflineState = { jobs: {} };

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function readState(): VisitOfflineState {
  if (!canUseStorage()) return EMPTY;
  try {
    const raw = localStorage.getItem(VISIT_OFFLINE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<VisitOfflineState>;
    if (!parsed.jobs || typeof parsed.jobs !== "object") return EMPTY;
    return { jobs: parsed.jobs };
  } catch {
    return EMPTY;
  }
}

function writeState(state: VisitOfflineState) {
  if (!canUseStorage()) return;
  localStorage.setItem(VISIT_OFFLINE_KEY, JSON.stringify(state));
  window.dispatchEvent(new Event(VISIT_OFFLINE_EVENT));
}

export function visitWorkSignature(job: Job): string {
  return JSON.stringify({
    status: job.status,
    visitNotes: job.visitNotes,
    customerReportNotes: job.customerReportNotes,
    checklistItems: job.checklistItems,
    attachedChecklists: job.attachedChecklists,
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

export function conflictNote(tech: Job, office: Job): string {
  const techNotes = tech.visitNotes.trim() || "(no visit notes)";
  const officeNotes = office.visitNotes.trim() || "(no visit notes)";
  return [
    OFFLINE_CONFLICT_MARK,
    "The tech saved this visit while offline, and the office changed it too.",
    `Tech visit notes: ${techNotes}`,
    `Office visit notes: ${officeNotes}`,
  ].join("\n");
}

export function jobHasOfflineConflict(job: Job): boolean {
  return (job.internalNotes || "").includes(OFFLINE_CONFLICT_MARK);
}

export function readVisitOfflineRecord(jobId: string): VisitOfflineRecord | null {
  return readState().jobs[jobId] ?? null;
}

export function listPendingVisitJobs(): VisitOfflineRecord[] {
  return Object.values(readState().jobs).filter((record) => record.pending);
}

export function listCachedVisitJobs(): Job[] {
  return Object.values(readState().jobs).map((record) => record.job);
}

export function hasVisitOfflineCache(): boolean {
  return Object.keys(readState().jobs).length > 0;
}

export function visitOfflinePending(jobId: string): boolean {
  const record = readVisitOfflineRecord(jobId);
  return Boolean(record?.pending || record?.conflict);
}

export function rememberVisitJob(
  job: Job,
  opts?: { pending?: boolean; baseUpdatedAt?: string },
) {
  const state = readState();
  const prev = state.jobs[job.id];
  state.jobs[job.id] = {
    job,
    baseUpdatedAt: opts?.baseUpdatedAt ?? prev?.baseUpdatedAt ?? job.updatedAt,
    pending: opts?.pending ?? prev?.pending ?? false,
    conflict: prev?.conflict ?? null,
  };
  writeState(state);
}

export function markVisitJobSynced(job: Job) {
  const state = readState();
  state.jobs[job.id] = {
    job,
    baseUpdatedAt: job.updatedAt,
    pending: false,
    conflict: null,
  };
  writeState(state);
}

export function markVisitJobConflict(
  local: Job,
  conflict: VisitOfflineConflict,
) {
  const state = readState();
  const prev = state.jobs[local.id];
  state.jobs[local.id] = {
    job: local,
    baseUpdatedAt: prev?.baseUpdatedAt ?? local.updatedAt,
    pending: true,
    conflict,
  };
  writeState(state);
}

/** Overlay cached visit work onto the jobs just loaded for this device. */
export function overlayVisitOfflineJobs(jobs: Job[]): Job[] {
  const cached = readState().jobs;
  if (Object.keys(cached).length === 0) return jobs;
  const seen = new Set(jobs.map((job) => job.id));
  const next = jobs.map((job) => {
    const record = cached[job.id];
    if (!record) return job;
    if (record.pending || record.conflict) return record.job;
    return job;
  });
  for (const record of Object.values(cached)) {
    if (!seen.has(record.job.id) && (record.pending || record.job.date)) {
      next.push(record.job);
    }
  }
  return next;
}

export function cacheTodayVisitJobs(jobs: Job[], today: string) {
  const state = readState();
  for (const job of jobs) {
    if (job.date !== today) continue;
    const prev = state.jobs[job.id];
    if (prev?.pending || prev?.conflict) continue;
    state.jobs[job.id] = {
      job,
      baseUpdatedAt: job.updatedAt,
      pending: false,
      conflict: null,
    };
  }
  writeState(state);
}

const PHOTO_DB = "jobsflow-visit-photos";
const PHOTO_STORE = "photos";

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PHOTO_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        db.createObjectStore(PHOTO_STORE);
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
    const tx = db.transaction(PHOTO_STORE, "readwrite");
    tx.objectStore(PHOTO_STORE).put(blob, photoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save photo"));
  });
  db.close();
}

export async function readVisitPhotoBlob(photoId: string): Promise<Blob | null> {
  const db = await openPhotoDb();
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, "readonly");
    const request = tx.objectStore(PHOTO_STORE).get(photoId);
    request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read photo"));
  });
  db.close();
  return blob;
}

export async function deleteVisitPhotoBlob(photoId: string): Promise<void> {
  const db = await openPhotoDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, "readwrite");
    tx.objectStore(PHOTO_STORE).delete(photoId);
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

export function browserIsOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
