import type { NotifySentEntry } from "@/lib/notify/types";

export const NOTIFY_SENT_STORAGE_KEY = "proflow.notify.sent.v1";
export const NOTIFY_SENT_CHANGE_EVENT = "proflow-notify-sent-change";

const MAX_ENTRIES = 200;

type SentLogState = {
  entries: NotifySentEntry[];
  updatedAt: string | null;
};

const EMPTY: SentLogState = { entries: [], updatedAt: null };
const SERVER_SNAPSHOT: NotifySentEntry[] = [];

let memoryState: SentLogState = EMPTY;
let hydrated = false;

function emitChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(NOTIFY_SENT_CHANGE_EVENT));
}

function readFromStorage(): SentLogState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(NOTIFY_SENT_STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<SentLogState>;
    const entries = Array.isArray(parsed.entries)
      ? (parsed.entries as NotifySentEntry[])
      : [];
    return {
      entries,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return EMPTY;
  }
}

function ensureHydrated(): SentLogState {
  if (typeof window === "undefined") return EMPTY;
  if (!hydrated) {
    memoryState = readFromStorage();
    hydrated = true;
  }
  return memoryState;
}

function writeRaw(state: SentLogState): SentLogState {
  memoryState = state;
  hydrated = true;
  if (typeof window === "undefined") return state;
  window.localStorage.setItem(NOTIFY_SENT_STORAGE_KEY, JSON.stringify(state));
  emitChange();
  return state;
}

/** Stable client snapshot — same array reference until the log changes. */
export function getNotifySentLog(): NotifySentEntry[] {
  return ensureHydrated().entries;
}

/** Stable empty array for SSR / useSyncExternalStore getServerSnapshot. */
export function getServerNotifySentLog(): NotifySentEntry[] {
  return SERVER_SNAPSHOT;
}

export function subscribeNotifySentLog(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  // Hydrate once so the first client render matches storage before subscribe.
  ensureHydrated();
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key !== NOTIFY_SENT_STORAGE_KEY) return;
    memoryState = readFromStorage();
    hydrated = true;
    onChange();
  };
  window.addEventListener(NOTIFY_SENT_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(NOTIFY_SENT_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function appendNotifySent(entry: NotifySentEntry): NotifySentEntry[] {
  const current = ensureHydrated();
  const entries = [entry, ...current.entries].slice(0, MAX_ENTRIES);
  return writeRaw({
    entries,
    updatedAt: new Date().toISOString(),
  }).entries;
}

export function hasNotifyDedupeKey(dedupeKey: string): boolean {
  return ensureHydrated().entries.some(
    (entry) => entry.dedupeKey === dedupeKey && entry.ok && !entry.skipped,
  );
}

export function clearNotifySentLog(): void {
  writeRaw({ entries: [], updatedAt: new Date().toISOString() });
}

export function createNotifySentId(): string {
  return `ns_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
