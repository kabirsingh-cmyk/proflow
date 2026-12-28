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

export function clearServerCopies(): void {
  serverCopies.clear();
  pendingCreates.clear();
}

export function changedFields(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (SAVE_SKIP.has(key)) continue;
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
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(changed)) {
    const serverValue = JSON.stringify(server[key] ?? null);
    const baseValue = JSON.stringify(base[key] ?? null);
    const mineValue = JSON.stringify(next[key] ?? null);
    if (serverValue !== baseValue && serverValue !== mineValue) return null;
    if (serverValue !== mineValue) patch[key] = changed[key];
  }
  return patch;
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
