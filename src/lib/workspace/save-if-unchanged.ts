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

export function staleSaveNotice(label: string): string {
  return `${label} was changed by someone else, so your change wasn't saved. Their version is showing now — redo your change if it's still needed.`;
}

export function deletedSaveNotice(label: string): string {
  return `${label} was deleted. Your change wasn't saved.`;
}

export function deniedSaveNotice(label: string): string {
  return `You don't have permission to change ${label} — it wasn't saved.`;
}
