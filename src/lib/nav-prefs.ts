/**
 * Left-nav pin preference. Browser-local only — matches other AppShell chrome
 * that does not need org sync.
 */

export const NAV_PINNED_KEY = "proflow.nav.pinned";

type Listener = () => void;

let pinnedCache: boolean | null = null;
const pinnedListeners = new Set<Listener>();

function emit(listeners: Set<Listener>) {
  listeners.forEach((listener) => listener());
}

export function readNavPinned(): boolean {
  if (typeof window === "undefined") return true;
  if (pinnedCache !== null) return pinnedCache;
  const raw = window.localStorage.getItem(NAV_PINNED_KEY);
  pinnedCache = raw === null ? true : raw !== "0";
  return pinnedCache;
}

export function writeNavPinned(pinned: boolean): void {
  pinnedCache = pinned;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(NAV_PINNED_KEY, pinned ? "1" : "0");
  }
  emit(pinnedListeners);
}

export function subscribeNavPinned(listener: Listener): () => void {
  pinnedListeners.add(listener);
  return () => pinnedListeners.delete(listener);
}

export function getServerNavPinned(): boolean {
  return true;
}
