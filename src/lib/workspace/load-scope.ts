/** What a workspace read is allowed to pull from Postgres. */

export type IdScope =
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "id"; id: string }
  | { kind: "ids"; ids: string[] }
  | { kind: "customer"; customerId: string };

export type JobScope =
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "id"; id: string }
  | { kind: "ids"; ids: string[] }
  | { kind: "date"; date: string }
  | { kind: "date-or-on-demand"; date: string }
  | { kind: "range"; from: string; to: string }
  | { kind: "range-or-on-demand"; from: string; to: string }
  | { kind: "customer"; customerId: string }
  | { kind: "overage-pending" }
  | { kind: "series"; seriesIds: string[] };

export type InvoiceScope =
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "id"; id: string }
  | { kind: "ids"; ids: string[] }
  | { kind: "customer"; customerId: string }
  | { kind: "job"; jobId: string }
  | { kind: "drafts" };

export type DomainLoadScope = {
  customers: IdScope;
  sites: boolean;
  notes: boolean;
  agreements: boolean;
  members: boolean;
  crews: boolean;
  jobs: JobScope;
  quotes: IdScope | { kind: "job"; jobId: string };
  invoices: InvoiceScope;
  creditMemos: boolean;
  payments: boolean;
  assessments: IdScope;
  requests: IdScope;
  organization: boolean;
};

export const BOOT_DOMAIN_TABLES = [
  "customers",
  "sites",
  "customer_notes",
  "service_agreements",
  "team_members",
  "team_members_visible",
  "crews",
  "jobs",
  "quotes",
  "quote_office_approvals",
  "invoices",
  "credit_memos",
  "credit_memo_staff",
  "payments",
  "assessments",
  "requests",
  "customer_staff",
  "site_staff",
  "quote_staff",
  "job_staff",
  "invoice_staff",
] as const;

export function emptyDomainScope(): DomainLoadScope {
  return {
    customers: { kind: "none" },
    sites: false,
    notes: false,
    agreements: false,
    members: false,
    crews: false,
    jobs: { kind: "none" },
    quotes: { kind: "none" },
    invoices: { kind: "none" },
    creditMemos: false,
    payments: false,
    assessments: { kind: "none" },
    requests: { kind: "none" },
    organization: true,
  };
}

export function fullDomainScope(): DomainLoadScope {
  return {
    customers: { kind: "all" },
    sites: true,
    notes: true,
    agreements: true,
    members: true,
    crews: true,
    jobs: { kind: "all" },
    quotes: { kind: "all" },
    invoices: { kind: "all" },
    creditMemos: true,
    payments: true,
    assessments: { kind: "all" },
    requests: { kind: "all" },
    organization: true,
  };
}

export function scopeLoadsNoDomainRows(scope: DomainLoadScope): boolean {
  return (
    scope.customers.kind === "none" &&
    !scope.sites &&
    !scope.notes &&
    !scope.agreements &&
    !scope.members &&
    !scope.crews &&
    scope.jobs.kind === "none" &&
    scope.quotes.kind === "none" &&
    scope.invoices.kind === "none" &&
    !scope.creditMemos &&
    !scope.payments &&
    scope.assessments.kind === "none" &&
    scope.requests.kind === "none"
  );
}
