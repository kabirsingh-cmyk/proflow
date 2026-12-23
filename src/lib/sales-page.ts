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

/** Old quotes list, with the original query string kept beside the Quotes list. */
export function quotesListRedirect(search: SearchInput = ""): string {
  return salesRedirect(search, "quotes");
}

/** Old assessments list now opens Requests, filtered to assessments. */
export function assessmentsListRedirect(search: SearchInput = ""): string {
  const params = new URLSearchParams();
  appendSearch(params, search);
  params.delete("type");
  params.delete("layout");
  params.set("kind", "assessment");
  const query = params.toString();
  return query ? `/requests?${query}` : "/requests?kind=assessment";
}

export function salesTypesForRole(
  role: MembershipRole | null | undefined,
): SalesType[] {
  return can(role, "nav.quotes") ? ["quotes"] : [];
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
  if (types.includes("quotes")) return "/sales?type=quotes&layout=list";
  return "/sales";
}

export function parseSalesLayout(raw: string | null): SalesLayout {
  return raw === "board" ? "board" : "list";
}

export type AssessmentGroupId = "waiting" | "scheduled" | "draft";

/** Default Newest order inside the open-assessment groups. */
export function sortAssessmentGroupRows<
  T extends {
    createdAt: string;
    visitDate: string | null;
    visitStartTime: string | null;
  },
>(rows: T[], group: AssessmentGroupId): T[] {
  return rows.slice().sort((a, b) => {
    if (group === "waiting") return a.createdAt.localeCompare(b.createdAt);
    if (group === "draft") return b.createdAt.localeCompare(a.createdAt);
    const date = (a.visitDate ?? "").localeCompare(b.visitDate ?? "");
    if (date !== 0) return date;
    return (a.visitStartTime ?? "").localeCompare(b.visitStartTime ?? "");
  });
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
