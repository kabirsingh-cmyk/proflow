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
}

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
