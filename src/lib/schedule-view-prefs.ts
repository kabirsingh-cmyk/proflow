/**
 * Last Schedule view. Browser-local, same pattern as the nav pin.
 * Jobs list is a separate screen and is not stored here.
 */

export const SCHEDULE_VIEW_KEY = "proflow.schedule.view";

export type RememberedScheduleView = "day" | "week" | "month" | "dispatch";

const SCHEDULE_VIEWS: RememberedScheduleView[] = [
  "day",
  "week",
  "month",
  "dispatch",
];

type Listener = () => void;

let viewCache: RememberedScheduleView | null = null;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function isRememberedScheduleView(
  value: string | null | undefined,
): value is RememberedScheduleView {
  return Boolean(value && (SCHEDULE_VIEWS as string[]).includes(value));
}

export function readScheduleView(): RememberedScheduleView {
  if (typeof window === "undefined") return "day";
  if (viewCache) return viewCache;
  const raw = window.localStorage.getItem(SCHEDULE_VIEW_KEY);
  viewCache = isRememberedScheduleView(raw) ? raw : "day";
  return viewCache;
}

export function writeScheduleView(view: string): void {
  if (!isRememberedScheduleView(view)) return;
  viewCache = view;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(SCHEDULE_VIEW_KEY, view);
  }
  emit();
}

export function subscribeScheduleView(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getServerScheduleView(): RememberedScheduleView {
  return "day";
}
