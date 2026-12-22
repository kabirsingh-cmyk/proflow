/** Demo QuickBooks must not replace a live company connection. */

export function liveQuickBooksBlocksDemo(
  mode: string | null | undefined,
): boolean {
  return mode === "live";
}

export const LIVE_QUICKBOOKS_DEMO_ERROR =
  "A live QuickBooks connection is already in place. Disconnect it before connecting demo books.";
