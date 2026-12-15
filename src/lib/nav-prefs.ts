/**
 * Lightweight left-nav UI prefs (pin + More overflow). Browser-local only —
 * matches other AppShell chrome that does not need org sync.
 */

export const NAV_PINNED_KEY = "proflow.nav.pinned";
export const NAV_MORE_KEY = "proflow.nav.moreOpen";

/** @deprecated Kept for older localStorage keys; primary rail no longer uses groups. */
export const NAV_GROUPS_KEY = "proflow.nav.expandedGroups";

/** @deprecated Option A group defaults — retained for any stale readers. */
export const DEFAULT_GROUP_EXPANDED: Record<string, boolean> = {
  today: true,
  day: true,
  pipeline: true,
  ops: false,
  people: true,
  support: false,
};

type Listener = () => void;

let pinnedCache: boolean | null = null;
let moreOpenCache: boolean | null = null;
let groupsCache: Record<string, boolean> | null = null;
const pinnedListeners = new Set<Listener>();
const moreOpenListeners = new Set<Listener>();
const groupsListeners = new Set<Listener>();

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

/** User preference for More overflow; active overflow routes force open in UI. */
export function readNavMoreOpen(): boolean {
  if (typeof window === "undefined") return false;
  if (moreOpenCache !== null) return moreOpenCache;
  const raw = window.localStorage.getItem(NAV_MORE_KEY);
  moreOpenCache = raw === "1";
  return moreOpenCache;
}

export function writeNavMoreOpen(open: boolean): void {
  moreOpenCache = open;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(NAV_MORE_KEY, open ? "1" : "0");
  }
  emit(moreOpenListeners);
}

export function subscribeNavMoreOpen(listener: Listener): () => void {
  moreOpenListeners.add(listener);
  return () => moreOpenListeners.delete(listener);
}

export function getServerNavMoreOpen(): boolean {
  return false;
}

/** @deprecated Prefer readNavMoreOpen — left for compatibility. */
export function readExpandedGroups(): Record<string, boolean> {
  if (typeof window === "undefined") return { ...DEFAULT_GROUP_EXPANDED };
  if (groupsCache) return groupsCache;
  try {
    const raw = window.localStorage.getItem(NAV_GROUPS_KEY);
    if (!raw) {
      groupsCache = { ...DEFAULT_GROUP_EXPANDED };
      return groupsCache;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      groupsCache = { ...DEFAULT_GROUP_EXPANDED };
      return groupsCache;
    }
    groupsCache = {
      ...DEFAULT_GROUP_EXPANDED,
      ...(parsed as Record<string, boolean>),
    };
    return groupsCache;
  } catch {
    groupsCache = { ...DEFAULT_GROUP_EXPANDED };
    return groupsCache;
  }
}

/** @deprecated Prefer writeNavMoreOpen. */
export function writeExpandedGroups(groups: Record<string, boolean>): void {
  groupsCache = { ...groups };
  if (typeof window !== "undefined") {
    window.localStorage.setItem(NAV_GROUPS_KEY, JSON.stringify(groupsCache));
  }
  emit(groupsListeners);
}

/** @deprecated Prefer subscribeNavMoreOpen. */
export function subscribeExpandedGroups(listener: Listener): () => void {
  groupsListeners.add(listener);
  return () => groupsListeners.delete(listener);
}

/** @deprecated Prefer getServerNavMoreOpen. */
export function getServerExpandedGroups(): Record<string, boolean> {
  return DEFAULT_GROUP_EXPANDED;
}
