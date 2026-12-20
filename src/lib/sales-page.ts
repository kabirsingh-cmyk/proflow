import { can, type MembershipRole } from "./permissions";

export type SalesLayout = "list" | "board";
export type SalesType = "all" | "assessments" | "quotes";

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

function salesRedirect(
  search: SearchInput,
  type: "quotes" | "assessments",
): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.set("type", type);
  params.set("layout", "list");
  return `/sales?${params.toString()}`;
}

/** Old quotes list, with the original query string kept beside the Sales list. */
export function quotesListRedirect(search: SearchInput = ""): string {
  return salesRedirect(search, "quotes");
}

/** Old assessments list, with the original query string kept beside the Sales list. */
export function assessmentsListRedirect(search: SearchInput = ""): string {
  return salesRedirect(search, "assessments");
}

export function salesTypesForRole(
  role: MembershipRole | null | undefined,
): SalesType[] {
  const assessments = can(role, "nav.assessments");
  const quotes = can(role, "nav.quotes");
  const types: SalesType[] = [];
  if (assessments && quotes) types.push("all");
  if (assessments) types.push("assessments");
  if (quotes) types.push("quotes");
  return types;
}

export function canSeeSalesNav(
  role: MembershipRole | null | undefined,
): boolean {
  return (
    can(role, "nav.sales") ||
    can(role, "nav.quotes") ||
    can(role, "nav.assessments")
  );
}

export function salesHrefForRole(
  role: MembershipRole | null | undefined,
): string {
  const types = salesTypesForRole(role);
  if (types.includes("all") || types.length === 0) return "/sales";
  if (types.includes("quotes") && !types.includes("assessments")) {
    return "/sales?type=quotes";
  }
  if (types.includes("assessments") && !types.includes("quotes")) {
    return "/sales?type=assessments";
  }
  return "/sales";
}

export function parseSalesLayout(raw: string | null): SalesLayout {
  return raw === "board" ? "board" : "list";
}

export function parseSalesType(
  raw: string | null,
  allowed: SalesType[],
): SalesType {
  if (raw === "assessments" || raw === "quotes" || raw === "all") {
    if (allowed.includes(raw)) return raw;
  }
  return allowed[0] ?? "all";
}
