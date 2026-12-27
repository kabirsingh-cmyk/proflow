import { can, type MembershipRole } from "./permissions";

export type TimesheetTab = "timesheets" | "period";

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

/** Old Time & expenses address. Receipts go to Expenses; everything else to Timesheets. */
export function timePageRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  const tab = params.get("tab");
  if (tab === "receipts") {
    params.delete("tab");
    return withSearch("/expenses", params);
  }
  if (tab === "period") {
    params.delete("tab");
    return withSearch("/timesheets", params);
  }
  if (tab === "jobs") {
    params.delete("tab");
    params.set("tab", "margins");
    return withSearch("/", params);
  }
  params.delete("tab");
  return withSearch("/timesheets", params);
}

/** Timesheets address. Job margins still go to Dashboard. */
export function timesheetsRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  if (params.get("tab") === "jobs") {
    params.delete("tab");
    params.set("tab", "margins");
    return withSearch("/", params);
  }
  if (params.get("tab") === "period") params.delete("tab");
  return withSearch("/timesheets", params);
}

/** Expenses is its own page. Drop a leftover receipts tab. */
export function expensesRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.delete("tab");
  return withSearch("/expenses", params);
}

export function timesheetTabsForRole(
  role: MembershipRole | null | undefined,
): TimesheetTab[] {
  if (!can(role, "nav.timesheets")) return [];
  return ["timesheets"];
}

export function canSeeTimeNav(
  role: MembershipRole | null | undefined,
): boolean {
  return can(role, "nav.timesheets") || can(role, "nav.expenses");
}

export function timeHrefForRole(
  role: MembershipRole | null | undefined,
): string {
  if (can(role, "nav.timesheets")) return "/timesheets";
  if (can(role, "nav.expenses")) return "/expenses";
  return "/timesheets";
}

export function parseTimesheetTab(
  raw: string | null,
  allowed: TimesheetTab[],
): TimesheetTab {
  if (raw === "period" && allowed.includes("period")) return "period";
  return allowed[0] ?? "timesheets";
}
