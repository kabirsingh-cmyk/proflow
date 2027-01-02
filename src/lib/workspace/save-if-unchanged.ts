/** Version checks so a save from an old copy does not overwrite a newer row. */

const TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:?\d\d)$/;

/**
 * Text for comparing two values. Postgres returns the keys of a saved object
 * in its own order, and writes the same time as +00:00 instead of Z.
 */
export function stable(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, nested) => {
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const record = nested as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    }
    if (typeof nested === "string" && TIMESTAMP.test(nested)) {
      const time = new Date(nested);
      return Number.isNaN(time.getTime()) ? nested : time.toISOString();
    }
    return nested;
  });
}

export function versionOf(row: object | null | undefined): number | undefined {
  if (!row || !("version" in row)) return undefined;
  const value = (row as { version?: unknown }).version;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function withVersion<T extends object>(row: T, version: number): T {
  return Object.assign(row, { version });
}

const ownVersionSteps = new Map<string, Map<number, number>>();

function stepKey(collection: string, id: string): string {
  return `${collection}:${id}`;
}

/** Follow this tab's own earlier saves forward from the version this copy had. */
export function expectedVersion(
  collection: string,
  id: string,
  loadedVersion: number,
): number {
  let expected = loadedVersion;
  const steps = ownVersionSteps.get(stepKey(collection, id));
  while (steps?.has(expected)) {
    const next = steps.get(expected)!;
    if (next === expected) break;
    expected = next;
  }
  return expected;
}

export function rememberVersionStep(
  collection: string,
  id: string,
  from: number,
  to: number,
): void {
  const key = stepKey(collection, id);
  const steps = ownVersionSteps.get(key) ?? new Map<number, number>();
  steps.set(from, to);
  ownVersionSteps.set(key, steps);
}

export function clearOwnVersionSteps(): void {
  ownVersionSteps.clear();
  clearServerCopies();
}

const serverCopies = new Map<string, Record<string, unknown>>();
const pendingCreates = new Map<string, Record<string, unknown>>();
const ownWrites = new Map<
  string,
  { versions: Set<number>; fields: Map<string, { value: unknown; version: number }> }
>();
const triedValues = new Map<string, Record<string, unknown>>();
type LostWrite = {
  expected: number;
  base: Record<string, unknown>;
  changed: Record<string, unknown>;
  patch: Record<string, unknown>;
};
const lostWrites = new Map<string, LostWrite[]>();

const SAVE_SKIP = new Set([
  "id",
  "organization_id",
  "created_at",
  "updated_at",
  "updatedAt",
  "version",
]);

function copyKey(kind: string, id: string, version: number): string {
  return `${kind}:${id}:${version}`;
}

/** Keep one server copy per record id and version. */
export function rememberServerCopy(
  kind: string,
  id: string,
  version: number,
  fields: Record<string, unknown>,
): void {
  if (!id || !Number.isFinite(version)) return;
  serverCopies.set(copyKey(kind, id, version), { ...fields, version });
}

export function serverCopy(
  kind: string,
  id: string,
  version: number,
): Record<string, unknown> | null {
  return serverCopies.get(copyKey(kind, id, version)) ?? null;
}

/** The create payload, kept until the server copy is known. */
export function rememberPendingCreate(
  kind: string,
  id: string,
  fields: Record<string, unknown>,
): void {
  pendingCreates.set(`${kind}:${id}`, { ...fields });
}

export function pendingCreate(
  kind: string,
  id: string,
): Record<string, unknown> | null {
  return pendingCreates.get(`${kind}:${id}`) ?? null;
}

export function clearPendingCreate(kind: string, id: string): void {
  pendingCreates.delete(`${kind}:${id}`);
}

/** Remember the last value this tab tried to save in each field, saved or not. */
export function rememberTriedValues(
  kind: string,
  id: string,
  fields: Record<string, unknown>,
): void {
  const key = `${kind}:${id}`;
  triedValues.set(key, { ...triedValues.get(key), ...fields });
}

/** Remember each value this tab saved, and the version that save made. */
export function rememberOwnWrite(
  kind: string,
  id: string,
  version: number,
  fields: Record<string, unknown>,
): void {
  const key = `${kind}:${id}`;
  const own = ownWrites.get(key) ?? { versions: new Set<number>(), fields: new Map() };
  own.versions.add(version);
  for (const [field, value] of Object.entries(fields)) own.fields.set(field, { value, version });
  ownWrites.set(key, own);
}

/** True when this tab made every version after `from`, up to and including `to`. */
export function onlyOwnVersionsSince(kind: string, id: string, from: number, to: number): boolean {
  const own = ownWrites.get(`${kind}:${id}`);
  for (let version = from + 1; version <= to; version += 1) {
    if (!own?.versions.has(version)) return false;
  }
  return true;
}

/**
 * A quick second edit starts from a screen that already shows the first one,
 * but still carries the version loaded before it. Compare the second edit with
 * the first, once the first is saved. A save older than the loaded copy is
 * already in that copy, or someone else has changed the field since.
 *
 * `screen` is the copy this edit replaced, given only when it carried the same
 * version. A screen that never showed this tab's last value is an old copy.
 */
export function followOwnWrites(
  kind: string,
  id: string,
  base: Record<string, unknown>,
  screen: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!screen) return base;
  const tried = triedValues.get(`${kind}:${id}`) ?? {};
  const loaded = Number(base.version ?? 0);
  const next = { ...base };
  for (const [field, own] of ownWrites.get(`${kind}:${id}`)?.fields ?? []) {
    if (own.version > loaded && stable(screen[field]) === stable(tried[field])) {
      next[field] = own.value;
    }
  }
  return next;
}

/** A save failed without an answer. The server may have saved it anyway. */
export function rememberLostWrite(kind: string, id: string, write: LostWrite): void {
  const key = `${kind}:${id}`;
  lostWrites.set(key, [...(lostWrites.get(key) ?? []), write]);
}

/** Check the server's copy for saves that landed although their answer was lost. */
export function confirmLostWrites(
  kind: string,
  id: string,
  server: Record<string, unknown>,
): void {
  const key = `${kind}:${id}`;
  for (const lost of lostWrites.get(key) ?? []) {
    const landed: Record<string, unknown> = {};
    let whole = Number(server.version) === lost.expected + 1;
    for (const [field, sent] of Object.entries(lost.patch)) {
      const arrived = stable(server[field]) === stable(sent);
      if (!arrived) whole = false;
      const value = arrived
        ? lost.changed[field]
        : landedValue(lost.base[field], lost.changed[field], server[field]);
      if (stable(value) !== stable(lost.base[field])) landed[field] = value;
    }
    if (!whole && !Object.keys(landed).length) continue;
    rememberOwnWrite(kind, id, lost.expected + 1, landed);
    if (!whole) ownWrites.get(key)?.versions.delete(lost.expected + 1);
  }
  lostWrites.delete(key);
}

/** The parts of `tried` the server has now. Every other part stays as in `base`. */
function landedValue(base: unknown, tried: unknown, server: unknown): unknown {
  if (stable(tried) === stable(server)) return tried;
  if (Array.isArray(tried) && Array.isArray(server)) {
    const byKey = (list: unknown) =>
      new Map(
        (Array.isArray(list) ? list : []).map((item, index) => {
          const record = item as { id?: unknown; index?: unknown } | null;
          const isObject = record && typeof record === "object";
          return [isObject ? String(record.id ?? record.index ?? index) : stable(item), item];
        }),
      );
    const before = byKey(base);
    const theirs = byKey(server);
    const mine = byKey(tried);
    const next: unknown[] = [];
    for (const [key, item] of mine) {
      if (!before.has(key)) {
        if (theirs.has(key)) next.push(item);
      } else next.push(landedValue(before.get(key), item, theirs.get(key)));
    }
    for (const [key, item] of before) {
      if (!mine.has(key) && theirs.has(key)) next.push(item);
    }
    return next;
  }
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value);
  if (isRecord(tried) && isRecord(server)) {
    const before = isRecord(base) ? base : {};
    const next: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(tried)])) {
      const value = landedValue(before[key], tried[key], server[key]);
      if (value !== undefined) next[key] = value;
    }
    return next;
  }
  return base;
}

/** Forget a record this tab removed. */
export function forgetRecord(kind: string, id: string): void {
  const key = `${kind}:${id}`;
  ownWrites.delete(key);
  triedValues.delete(key);
  lostWrites.delete(key);
  pendingCreates.delete(key);
  for (const copy of [...serverCopies.keys()]) {
    if (copy.startsWith(`${key}:`)) serverCopies.delete(copy);
  }
}

export function clearServerCopies(): void {
  serverCopies.clear();
  ownWrites.clear();
  triedValues.clear();
  lostWrites.clear();
  pendingCreates.clear();
}

type VisitRecord = Record<string, unknown> & { index?: unknown };

function visitList(value: unknown): VisitRecord[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item) => item && typeof item === "object") as VisitRecord[];
}

function visitIndex(visit: VisitRecord, fallback: number): number {
  const index = Number(visit.index);
  return Number.isFinite(index) ? index : fallback;
}

function visitsDiffer(base: unknown, next: unknown): boolean {
  const before = visitList(base) ?? [];
  const after = visitList(next) ?? [];
  if (before.length !== after.length) return true;
  const beforeByIndex = new Map(before.map((visit, index) => [visitIndex(visit, index + 1), visit]));
  for (const [index, visit] of after.entries()) {
    const previous = beforeByIndex.get(visitIndex(visit, index + 1));
    if (!previous) return true;
    const keys = new Set([...Object.keys(previous), ...Object.keys(visit)]);
    for (const key of keys) {
      if (stable(previous[key] ?? null) !== stable(visit[key] ?? null)) return true;
    }
  }
  return false;
}

/** Keep each visit field from the server unless this save changed that field. */
export function mergeVisitFields(
  base: unknown,
  next: unknown,
  server: unknown,
): unknown[] | null {
  const before = visitList(base) ?? [];
  const mine = visitList(next) ?? [];
  const theirs = visitList(server) ?? [];
  const beforeByIndex = new Map(before.map((visit, index) => [visitIndex(visit, index + 1), visit]));
  const serverByIndex = new Map(theirs.map((visit, index) => [visitIndex(visit, index + 1), visit]));
  const merged: VisitRecord[] = [];
  const seen = new Set<number>();
  for (const [index, visit] of mine.entries()) {
    const slot = visitIndex(visit, index + 1);
    seen.add(slot);
    const previous = beforeByIndex.get(slot) ?? {};
    const current = serverByIndex.get(slot);
    if (!current) {
      merged.push({ ...visit, index: slot });
      continue;
    }
    const nextVisit: VisitRecord = { ...current, index: slot };
    const keys = new Set([...Object.keys(previous), ...Object.keys(visit), ...Object.keys(current)]);
    for (const key of keys) {
      if (key === "index") continue;
      const baseValue = stable(previous[key] ?? null);
      const mineValue = stable(visit[key] ?? null);
      const serverValue = stable(current[key] ?? null);
      if (baseValue === mineValue) continue;
      if (serverValue !== baseValue && serverValue !== mineValue) return null;
      nextVisit[key] = visit[key];
    }
    merged.push(nextVisit);
  }
  for (const visit of theirs) {
    const slot = visitIndex(visit, merged.length + 1);
    if (!seen.has(slot) && !beforeByIndex.has(slot)) merged.push(visit);
  }
  return merged;
}

export function changedFields(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (SAVE_SKIP.has(key)) continue;
    if (key === "visits") {
      if (visitsDiffer(base[key], next[key])) patch[key] = next[key];
      continue;
    }
    if (stable(base[key] ?? null) !== stable(next[key] ?? null)) {
      patch[key] = next[key];
    }
  }
  return patch;
}

/**
 * After a refused save, keep a field only when the server still has the base
 * value or already has this person's value. Null means someone else changed it.
 */
function photoList(value: unknown): Array<{ id?: unknown }> {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item && typeof item === "object") as Array<{ id?: unknown }>;
}

function photoId(photo: { id?: unknown }): string {
  return photo.id == null ? "" : String(photo.id);
}

/** Keep the server's photos, then any photo this save added that neither copy had. */
function mergeAddedVisitPhotos(base: unknown, next: unknown, server: unknown): unknown[] {
  const beforeIds = new Set(photoList(base).map(photoId).filter(Boolean));
  const merged = [...photoList(server)];
  const seen = new Set(merged.map(photoId).filter(Boolean));
  for (const photo of photoList(next)) {
    const id = photoId(photo);
    if (!id || beforeIds.has(id) || seen.has(id)) continue;
    merged.push(photo);
    seen.add(id);
  }
  return merged;
}

export function reconcileChangedFields(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
  server: Record<string, unknown>,
  changed: Record<string, unknown>,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(changed)) {
    if (key === "visits") {
      const merged = mergeVisitFields(base[key], next[key], server[key]);
      if (!merged) return null;
      if (visitsDiffer(server[key], merged)) patch[key] = merged;
      continue;
    }
    if (key === "before_photos" || key === "after_photos") {
      if (stable(server[key] ?? null) === stable(next[key] ?? null)) continue;
      patch[key] = mergeAddedVisitPhotos(base[key], next[key], server[key]);
      continue;
    }
    const serverValue = stable(server[key] ?? null);
    const baseValue = stable(base[key] ?? null);
    const mineValue = stable(next[key] ?? null);
    if (serverValue !== baseValue && serverValue !== mineValue) return null;
    if (serverValue !== mineValue) patch[key] = changed[key];
  }
  return patch;
}

type ActivityEntry = { id?: unknown };

/** Add this save's new activity entries and keep everyone else's. */
export function mergeActivityEntries(base: unknown, next: unknown, server: unknown): unknown[] | null {
  const before = Array.isArray(base) ? (base as ActivityEntry[]) : [];
  const mine = Array.isArray(next) ? (next as ActivityEntry[]) : [];
  const theirs = Array.isArray(server) ? [...(server as ActivityEntry[])] : [];
  const beforeIds = new Set(before.map((entry) => String(entry?.id ?? "")));
  const serverById = new Map(theirs.map((entry) => [String(entry?.id ?? ""), entry]));
  for (const entry of mine) {
    const id = String(entry?.id ?? "");
    if (!id || beforeIds.has(id)) {
      const previous = before.find((item) => String(item?.id ?? "") === id);
      const current = serverById.get(id);
      if (
        previous &&
        current &&
        stable(previous) !== stable(entry) &&
        stable(current) !== stable(previous) &&
        stable(current) !== stable(entry)
      ) {
        return null;
      }
      continue;
    }
    if (!serverById.has(id)) theirs.push(entry);
  }
  return theirs;
}

/** Keep tag adds and removals from both copies. */
export function mergeTagLists(base: unknown, next: unknown, server: unknown): string[] {
  const before = new Set(
    (Array.isArray(base) ? base : []).filter((tag): tag is string => typeof tag === "string"),
  );
  const mine = new Set(
    (Array.isArray(next) ? next : []).filter((tag): tag is string => typeof tag === "string"),
  );
  const theirs = (Array.isArray(server) ? server : []).filter(
    (tag): tag is string => typeof tag === "string",
  );
  const removed = new Set([...before].filter((tag) => !mine.has(tag)));
  const added = [...mine].filter((tag) => !before.has(tag));
  const merged = theirs.filter((tag) => !removed.has(tag));
  for (const tag of added) {
    if (!merged.includes(tag)) merged.push(tag);
  }
  return merged;
}

/** Compare an object field by key, so two people can change different keys. */
export function mergeObjectFields(
  base: unknown,
  next: unknown,
  server: unknown,
): Record<string, unknown> | null {
  const before = base && typeof base === "object" && !Array.isArray(base) ? (base as Record<string, unknown>) : {};
  const mine = next && typeof next === "object" && !Array.isArray(next) ? (next as Record<string, unknown>) : {};
  const theirs =
    server && typeof server === "object" && !Array.isArray(server)
      ? { ...(server as Record<string, unknown>) }
      : {};
  const keys = new Set([...Object.keys(before), ...Object.keys(mine)]);
  for (const key of keys) {
    const baseValue = stable(before[key] ?? null);
    const mineValue = stable(mine[key] ?? null);
    if (baseValue === mineValue) continue;
    const serverValue = stable(theirs[key] ?? null);
    if (serverValue !== baseValue && serverValue !== mineValue) return null;
    if (mineValue === stable(null) && !(key in mine)) delete theirs[key];
    else theirs[key] = mine[key];
  }
  return theirs;
}

export function isDuplicateWrite(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "23505" || /duplicate key/i.test(error.message ?? "");
}

export const SAVE_RETRY_LIMIT = 3;

export function changedSettingsFields(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (key === "version") continue;
    if (stable(previous[key]) !== stable(next[key])) {
      patch[key] = next[key];
    }
  }
  return patch;
}

/** A settings save counts only when the reply names the row and its version. */
export function settingsSaveReply(
  data: unknown,
): { id: string; version: number } | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const row = data as { id?: unknown; version?: unknown };
  if (typeof row.id !== "string" || !row.id) return null;
  const version = Number(row.version);
  if (!Number.isFinite(version)) return null;
  return { id: row.id, version };
}

/** True when every field this save writes still matches the other copy. */
export function sameWrittenFields(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (key === "updated_at" || key === "version" || key === "created_at") continue;
    if (stable(left[key] ?? null) !== stable(right[key] ?? null)) {
      return false;
    }
  }
  return true;
}

export function staleSaveNotice(label: string): string {
  return `${label} was changed by someone else, so your change wasn't saved. Their version is showing now — redo your change if it's still needed.`;
}

export function deletedSaveNotice(label: string): string {
  return `${label} was deleted. Your change wasn't saved.`;
}

export function deniedSaveNotice(label: string): string {
  return `You don't have permission to change ${label} — it wasn't saved.`;
}

export type VersionedSaveResult =
  | { status: "saved"; version: number; fields: Record<string, unknown>; inserted?: boolean }
  | { status: "refused"; server: Record<string, unknown> }
  | { status: "missing" }
  | { status: "deleted" };

function rememberShownValues(
  kind: string,
  id: string,
  screen: Record<string, unknown> | undefined,
  shown: Record<string, unknown>,
  changed: Record<string, unknown>,
): void {
  const tried = triedValues.get(`${kind}:${id}`) ?? {};
  // A field put back to its saved value has no change to send, but was still shown.
  const followed = Object.keys(tried).filter(
    (field) => screen && field in shown && stable(screen[field]) === stable(tried[field]),
  );
  rememberTriedValues(
    kind,
    id,
    Object.fromEntries([...Object.keys(changed), ...followed].map((field) => [field, shown[field]])),
  );
}

export type RecordEdit = {
  kind: string;
  id: string;
  version: number | undefined;
  /** The copy to compare with, when the save already found it. */
  base?: Record<string, unknown>;
  next: Record<string, unknown>;
  screen?: Record<string, unknown>;
  shown?: Record<string, unknown>;
};

/**
 * An earlier step failed, so this edit was never sent. The screen still shows
 * it, and the next edit starts from there. Safe to repeat for one edit.
 */
export function rememberUnsentEdit(edit: RecordEdit): void {
  const { kind, id, version, screen, next } = edit;
  const base =
    edit.base ??
    (version == null
      ? (serverCopy(kind, id, 1) ?? pendingCreate(kind, id))
      : serverCopy(kind, id, version));
  if (!base) return;
  const changed = changedFields(followOwnWrites(kind, id, base, screen), next);
  rememberShownValues(kind, id, screen, edit.shown ?? next, changed);
}

/** Save the changed fields of one record, unless someone else changed them first. */
export async function saveVersionedFields(input: {
  kind: string;
  id: string;
  version: number;
  base: Record<string, unknown>;
  next: Record<string, unknown>;
  /** The screen copy this edit replaced, when it carried the same version. */
  screen?: Record<string, unknown>;
  /** What the screen showed for this edit, when the save adds more to it. */
  shown?: Record<string, unknown>;
  reconcile?: typeof reconcileChangedFields;
  write: (
    patch: Record<string, unknown>,
    expected: number,
  ) => Promise<number | null>;
  fetch: () => Promise<Record<string, unknown> | null>;
}): Promise<VersionedSaveResult> {
  const { kind, id, screen } = input;
  const key = `${kind}:${id}`;
  const reconcile = input.reconcile ?? reconcileChangedFields;
  if (lostWrites.has(key)) {
    let server: Record<string, unknown> | null;
    try {
      server = await input.fetch();
    } catch (error) {
      rememberUnsentEdit(input);
      throw error;
    }
    if (!server) return { status: "deleted" };
    confirmLostWrites(kind, id, server);
  }
  const base = followOwnWrites(kind, id, input.base, screen);
  const changed = changedFields(base, input.next);
  rememberShownValues(kind, id, screen, input.shown ?? input.next, changed);
  if (Object.keys(changed).length === 0) {
    return { status: "saved", version: input.version, fields: base };
  }
  let version = input.version;
  let patch = changed;
  let known = input.base;
  for (let attempt = 0; attempt < SAVE_RETRY_LIMIT; attempt += 1) {
    let savedVersion: number | null;
    try {
      savedVersion = await input.write(patch, version);
    } catch (error) {
      rememberLostWrite(kind, id, { expected: version, base, changed, patch });
      throw error;
    }
    if (savedVersion != null) {
      const fields = { ...known, ...patch, version: savedVersion };
      rememberServerCopy(kind, id, savedVersion, fields);
      rememberOwnWrite(kind, id, savedVersion, changed);
      return { status: "saved", version: savedVersion, fields };
    }
    const server = await input.fetch();
    if (!server) return { status: "deleted" };
    const serverVersion = Number(server.version);
    if (Number.isFinite(serverVersion)) rememberServerCopy(kind, id, serverVersion, server);
    const nextPatch = reconcile(base, input.next, server, changed);
    if (!nextPatch) return { status: "refused", server };
    if (Object.keys(nextPatch).length === 0) {
      return {
        status: "saved",
        version: Number.isFinite(serverVersion) ? serverVersion : version,
        fields: server,
      };
    }
    if (!Number.isFinite(serverVersion)) return { status: "refused", server };
    version = serverVersion;
    patch = nextPatch;
    known = server;
  }
  const server = await input.fetch();
  if (!server) return { status: "deleted" };
  return { status: "refused", server };
}
