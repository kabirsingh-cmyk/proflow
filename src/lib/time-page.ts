import { can, type MembershipRole } from "./permissions";

export type TimeTab = "time" | "period" | "receipts";

type SearchValue = string | string[] | undefined;
type SearchInput = Record<string, SearchValue> | URLSearchParams | string;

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

/** Old timesheets address. Job margins go to Insights; everything else goes to Time. */
export function timesheetsRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  if (params.get("tab") === "jobs") {
    params.delete("tab");
    params.set("tab", "margins");
    return withSearch("/insights", params);
  }
  const tab = params.get("tab");
  if (tab === "period") {
    params.set("tab", "period");
  } else if (tab === "entries" || tab === "time" || tab == null || tab === "") {
    params.delete("tab");
  } else {
    params.delete("tab");
  }
  return withSearch("/time", params);
}

/** Old expenses address, with the original query string kept beside the receipts tab. */
export function expensesRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.delete("tab");
  params.set("tab", "receipts");
  return withSearch("/time", params);
}

export function timeTabsForRole(
  role: MembershipRole | null | undefined,
): TimeTab[] {
  const tabs: TimeTab[] = [];
  if (can(role, "nav.timesheets")) {
    tabs.push("time", "period");
  }
  if (can(role, "nav.expenses")) tabs.push("receipts");
  return tabs;
}

export function canSeeTimeNav(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "nav.timesheets") || can(role, "nav.expenses");
}

export function timeHrefForRole(
  role: MembershipRole | null | undefined,
): string {
  if (can(role, "nav.timesheets")) return "/time";
  if (can(role, "nav.expenses")) return "/time?tab=receipts";
  return "/time";
}

export function parseTimeTab(
  raw: string | null,
  allowed: TimeTab[],
): TimeTab {
  if (raw === "entries") raw = "time";
  if (raw === "time" || raw === "period" || raw === "receipts") {
    if (allowed.includes(raw)) return raw;
  }
  return allowed[0] ?? "time";
}

export function canSeeJobMarginsTab(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "nav.insights") && can(role, "action.viewJobMargins");
}
