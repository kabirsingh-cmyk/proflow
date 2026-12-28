/** Version checks so a save from an old copy does not overwrite a newer row. */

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
const ownWrites = new Map<string, { version: number; fields: Record<string, unknown> }>();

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

/** Remember the values this tab saved, and the version that save made. */
export function rememberOwnWrite(
  kind: string,
  id: string,
  from: number,
  to: number,
  fields: Record<string, unknown>,
): void {
  const key = `${kind}:${id}`;
  const earlier = ownWrites.get(key);
  // Someone else saved in between, so the earlier values may be gone.
  const kept = earlier?.version === from ? earlier.fields : {};
  ownWrites.set(key, { version: to, fields: { ...kept, ...fields } });
}

/** True when the last save of this record came from this tab. */
export function isOwnVersion(kind: string, id: string, version: number): boolean {
  return ownWrites.get(`${kind}:${id}`)?.version === version;
}

/**
 * A quick second edit starts from a screen that already shows the first one.
 * Once the first is saved, compare the second against it, not the loaded copy.
 * Pass `previous` only when it was the same loaded version as this edit.
 */
export function followOwnWrites(
  kind: string,
  id: string,
  base: Record<string, unknown>,
  previous: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const own = ownWrites.get(`${kind}:${id}`);
  if (!own || !previous) return base;
  const next = { ...base };
  for (const [key, value] of Object.entries(own.fields)) {
    if (JSON.stringify(previous[key] ?? null) === JSON.stringify(value ?? null)) next[key] = value;
  }
  return next;
}

const MERGED_BY_PART = new Set(["visits", "tags", "profile", "custom_field_values", "activity"]);

/**
 * The database can return a saved list with its keys in another order.
 * When this tab made the server's version, use the server's copy of those values.
 */
export function sameFormatAsServer(
  kind: string,
  id: string,
  loaded: Record<string, unknown>,
  followed: Record<string, unknown>,
  server: Record<string, unknown>,
): Record<string, unknown> {
  if (!isOwnVersion(kind, id, Number(server.version))) return followed;
  const next = { ...followed };
  for (const key of Object.keys(followed)) {
    if (followed[key] !== loaded[key] && !MERGED_BY_PART.has(key)) next[key] = server[key];
  }
  return next;
}

export function clearServerCopies(): void {
  serverCopies.clear();
  ownWrites.clear();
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
      if (JSON.stringify(previous[key] ?? null) !== JSON.stringify(visit[key] ?? null)) return true;
    }
  }
  return false;
}

/** Keep each visit field from the server unless this save changed that field. */
export function mergeVisitFields(
  base: unknown,
  next: unknown,
  server: unknown,
  own?: unknown,
): unknown[] | null {
  const before = visitList(base) ?? [];
  const mine = visitList(next) ?? [];
  const theirs = visitList(server) ?? [];
  const beforeByIndex = new Map(before.map((visit, index) => [visitIndex(visit, index + 1), visit]));
  const serverByIndex = new Map(theirs.map((visit, index) => [visitIndex(visit, index + 1), visit]));
  const ownVisits = visitList(own) ?? [];
  const ownByIndex = new Map(ownVisits.map((visit, index) => [visitIndex(visit, index + 1), visit]));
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
      const baseValue = JSON.stringify(previous[key] ?? null);
      const mineValue = JSON.stringify(visit[key] ?? null);
      const serverValue = JSON.stringify(current[key] ?? null);
      if (baseValue === mineValue) continue;
      const ownVisit = ownByIndex.get(slot);
      const ownValue = JSON.stringify(ownVisit?.[key] ?? null);
      if (
        serverValue !== baseValue &&
        serverValue !== mineValue &&
        !(ownVisit && serverValue === ownValue)
      ) {
        return null;
      }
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
    if (JSON.stringify(base[key] ?? null) !== JSON.stringify(next[key] ?? null)) {
      patch[key] = next[key];
    }
  }
  return patch;
}

/**
 * After a refused save, keep a field only when the server still has the base
 * value or already has this person's value. Null means someone else changed it.
 */
export function reconcileChangedFields(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
  server: Record<string, unknown>,
  changed: Record<string, unknown>,
  own?: Record<string, unknown> | null,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(changed)) {
    if (key === "visits") {
      const merged = mergeVisitFields(base[key], next[key], server[key], own?.visits);
      if (!merged) return null;
      if (visitsDiffer(server[key], merged)) patch[key] = merged;
      continue;
    }
    const serverValue = JSON.stringify(server[key] ?? null);
    const baseValue = JSON.stringify(base[key] ?? null);
    const mineValue = JSON.stringify(next[key] ?? null);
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
        JSON.stringify(previous) !== JSON.stringify(entry) &&
        JSON.stringify(current) !== JSON.stringify(previous) &&
        JSON.stringify(current) !== JSON.stringify(entry)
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
    const baseValue = JSON.stringify(before[key] ?? null);
    const mineValue = JSON.stringify(mine[key] ?? null);
    if (baseValue === mineValue) continue;
    const serverValue = JSON.stringify(theirs[key] ?? null);
    if (serverValue !== baseValue && serverValue !== mineValue) return null;
    if (mineValue === JSON.stringify(null) && !(key in mine)) delete theirs[key];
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
    if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) {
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
    if (JSON.stringify(left[key] ?? null) !== JSON.stringify(right[key] ?? null)) {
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
