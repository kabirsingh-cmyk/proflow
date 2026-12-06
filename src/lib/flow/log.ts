import type { FlowEvent } from "@/lib/flow/types";

export const FLOW_LOG_STORAGE_KEY = "proflow.flow.events.v1";
export const FLOW_LOG_CHANGE_EVENT = "proflow-flow-events-change";

const MAX_ENTRIES = 500;

type LogState = {
  events: FlowEvent[];
  updatedAt: string | null;
};

const EMPTY: LogState = { events: [], updatedAt: null };
const SERVER_SNAPSHOT: FlowEvent[] = [];

let memoryState: LogState = EMPTY;
let hydrated = false;

function emitChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(FLOW_LOG_CHANGE_EVENT));
}

function readFromStorage(): LogState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(FLOW_LOG_STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<LogState>;
    const events = Array.isArray(parsed.events)
      ? (parsed.events as FlowEvent[])
      : [];
    return {
      events,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return EMPTY;
  }
}

function ensureHydrated(): LogState {
  if (typeof window === "undefined") return EMPTY;
  if (!hydrated) {
    memoryState = readFromStorage();
    hydrated = true;
  }
  return memoryState;
}

function writeRaw(state: LogState): LogState {
  memoryState = state;
  hydrated = true;
  if (typeof window === "undefined") return state;
  window.localStorage.setItem(FLOW_LOG_STORAGE_KEY, JSON.stringify(state));
  emitChange();
  return state;
}

/** Stable client snapshot — same array reference until the log changes. */
export function getFlowEventLog(): FlowEvent[] {
  return ensureHydrated().events;
}

/** Stable empty array for SSR / useSyncExternalStore getServerSnapshot. */
export function getServerFlowEventLog(): FlowEvent[] {
  return SERVER_SNAPSHOT;
}

export function subscribeFlowEventLog(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  ensureHydrated();
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key !== FLOW_LOG_STORAGE_KEY) return;
    memoryState = readFromStorage();
    hydrated = true;
    onChange();
  };
  window.addEventListener(FLOW_LOG_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(FLOW_LOG_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function getFlowEventById(id: string): FlowEvent | null {
  return ensureHydrated().events.find((event) => event.id === id) ?? null;
}

export function appendFlowEvent(event: FlowEvent): FlowEvent[] {
  const current = ensureHydrated();
  const events = [event, ...current.events.filter((e) => e.id !== event.id)].slice(
    0,
    MAX_ENTRIES,
  );
  return writeRaw({
    events,
    updatedAt: new Date().toISOString(),
  }).events;
}

export function patchFlowEvent(
  id: string,
  patch: Partial<FlowEvent>,
): FlowEvent | null {
  const current = ensureHydrated();
  const index = current.events.findIndex((event) => event.id === id);
  if (index < 0) return null;
  const next: FlowEvent = { ...current.events[index], ...patch };
  const events = [...current.events];
  events[index] = next;
  writeRaw({ events, updatedAt: new Date().toISOString() });
  return next;
}

/** Merge remote rows under local (local wins on id collision). */
export function mergeFlowEventsFromRemote(remote: FlowEvent[]): void {
  const current = ensureHydrated();
  const byId = new Map<string, FlowEvent>();
  for (const event of remote) byId.set(event.id, event);
  for (const event of current.events) byId.set(event.id, event);
  const events = Array.from(byId.values()).sort((a, b) =>
    a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
  );
  writeRaw({
    events: events.slice(0, MAX_ENTRIES),
    updatedAt: new Date().toISOString(),
  });
}

export function clearFlowEventLog(): void {
  writeRaw({ events: [], updatedAt: new Date().toISOString() });
}

export function createFlowEventId(): string {
  return `fe_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
