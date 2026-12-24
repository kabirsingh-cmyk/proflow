import { can, type MembershipRole } from "./permissions";

export type JobsView = "list" | "day" | "week" | "month" | "dispatch";

type SearchValue = string | string[] | undefined;
type SearchInput = Record<string, SearchValue> | URLSearchParams | string;

const JOBS_VIEWS: JobsView[] = ["list", "day", "week", "month", "dispatch"];

/** Calendar tabs stay on Schedule. List is its own nav item. Dispatch stays hidden. */
export const SCHEDULE_VIEW_TABS: readonly JobsView[] = ["day", "week", "month"];
export const HIDDEN_JOBS_VIEW_TABS: readonly JobsView[] = ["list", "dispatch"];
const LIST_FILTER_KEYS = [
  "from",
  "to",
  "status",
  "unassigned",
  "crew",
  "customer",
  "site",
] as const;

function appendSearch(params: URLSearchParams, search: SearchInput) {
  const source =
    typeof search === "string"
      ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
      : search instanceof URLSearchParams
        ? search
        : null;
  if (source) {
    source.forEach((value, key) => {
      params.append(key, value);
    });
    return;
  }
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string") params.append(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
}

function withSearch(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function searchParamsFrom(search: SearchInput): URLSearchParams {
  const params = new URLSearchParams();
  appendSearch(params, search);
  return params;
}

function hasListFilters(params: URLSearchParams): boolean {
  return LIST_FILTER_KEYS.some((key) => {
    const value = params.get(key);
    return value != null && value !== "";
  });
}

function jobsViewFromRaw(raw: string | null): JobsView | null {
  if (raw && (JOBS_VIEWS as string[]).includes(raw)) return raw as JobsView;
  return null;
}

/** Old schedule board. Missing view opens Day. */
export function scheduleRedirect(search: SearchInput = ""): string {
  const params = searchParamsFrom(search);
  const view = jobsViewFromRaw(params.get("view"));
  params.set("view", view && view !== "list" ? view : "day");
  return withSearch("/jobs", params);
}

/**
 * Old Home board links. Plain "/" stays the dashboard.
 * A view param sends the board to Jobs and keeps the query string.
 */
export function homeBoardRedirect(search: SearchInput = ""): string | null {
  const params = searchParamsFrom(search);
  if (!params.has("view")) return null;
  const view = jobsViewFromRaw(params.get("view"));
  params.set("view", view && view !== "list" ? view : "day");
  return withSearch("/jobs", params);
}

/** Old dispatch address opens the Jobs dispatch board. */
export function dispatchRedirect(search: SearchInput = ""): string {
  const params = searchParamsFrom(search);
  if (!params.has("view")) params.set("view", "dispatch");
  return withSearch("/jobs", params);
}

export function jobsViewsForRole(
  role: MembershipRole | null | undefined,
): JobsView[] {
  const views: JobsView[] = [];
  if (can(role, "nav.jobs")) views.push("list");
  if (can(role, "nav.schedule")) {
    views.push("day", "week", "month");
    if (can(role, "nav.dispatch")) views.push("dispatch");
  }
  return views;
}

export function canSeeJobsNav(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "nav.jobs") || can(role, "nav.schedule");
}

export function jobsHrefForRole(
  role: MembershipRole | null | undefined,
): string {
  if (can(role, "nav.jobs")) return "/jobs?view=list";
  if (can(role, "nav.schedule")) return "/jobs?view=day";
  return "/jobs?view=list";
}

export function jobHref(jobId: string): string {
  return `/jobs/${encodeURIComponent(jobId)}`;
}

export function jobEditHref(jobId: string): string {
  return `${jobHref(jobId)}/edit`;
}

export function scheduleHrefForRole(
  role: MembershipRole | null | undefined,
  view: string | null | undefined = "day",
): string {
  if (can(role, "nav.schedule")) {
    const next =
      view === "week" || view === "month" || view === "dispatch" || view === "day"
        ? view
        : "day";
    return `/jobs?view=${next}`;
  }
  return jobsHrefForRole(role);
}

export function parseJobsView(
  raw: string | null,
  allowed: JobsView[],
  search: SearchInput = "",
): JobsView {
  const requested = jobsViewFromRaw(raw);
  if (requested && allowed.includes(requested)) return requested;
  if (
    !requested &&
    hasListFilters(searchParamsFrom(search)) &&
    allowed.includes("list")
  ) {
    return "list";
  }
  if (allowed.includes("day")) return "day";
  return allowed[0] ?? "day";
}

export function canSeeJobListPrice(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "action.invoiceMoney");
}

export function capabilityForJobsView(
  view: JobsView,
): "nav.jobs" | "nav.schedule" | "nav.dispatch" {
  if (view === "list") return "nav.jobs";
  if (view === "dispatch") return "nav.dispatch";
  return "nav.schedule";
}
