/** Replay writes the queued rows only. A missing patch is the online full save. */
export function inventoryReplayWritesWholeCatalog(
  patch: object | undefined,
): boolean {
  return patch == null;
}
