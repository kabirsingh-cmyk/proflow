import { parseJobsView } from "@/lib/jobs-page";
import {
  monthMatrix,
  todayIsoDate,
  weekDates,
} from "@/lib/schedule";
import {
  emptyDomainScope,
  type DomainLoadScope,
} from "@/lib/workspace/load-scope";

export type ScreenLoadPlan = {
  key: string;
  scope: DomainLoadScope;
  /** Full lists replace the cached collection. Detail and day loads merge. */
  replace: Partial<
    Record<
      | "customers"
      | "jobs"
      | "quotes"
      | "invoices"
      | "assessments"
      | "requests"
      | "members"
      | "crews"
      | "payments"
      | "creditMemos",
      boolean
    >
  >;
  invoicesComplete: boolean;
};

function isoDate(raw: string | null, fallback: string): string {
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : fallback;
}

function monthVisibleRange(isoDate: string): { from: string; to: string } {
  const weeks = monthMatrix(isoDate);
  const dates = weeks.flat().filter((value): value is string => Boolean(value));
  const from = dates[0] ?? isoDate;
  const to = dates[dates.length - 1] ?? isoDate;
  return { from, to };
}

function withCustomers(scope: DomainLoadScope): DomainLoadScope {
  return {
    ...scope,
    customers: { kind: "all" },
    sites: true,
    notes: false,
    agreements: false,
  };
}

/** Rows for Needs you now, Money, and Insights. Loaded in the background after Dashboard's light plan. */
export function dashboardInsightsPlan(): ScreenLoadPlan {
  return {
    key: "dashboard-insights",
    scope: {
      ...withTeam(withCustomers(emptyDomainScope())),
      agreements: true,
      jobs: { kind: "all" },
      invoices: { kind: "all" },
      creditMemos: true,
      payments: true,
      quotes: { kind: "all" },
      requests: { kind: "all" },
      assessments: { kind: "all" },
    },
    replace: {
      customers: true,
      jobs: true,
      invoices: true,
      payments: true,
      quotes: true,
      requests: true,
      assessments: true,
      members: true,
      crews: true,
    },
    invoicesComplete: true,
  };
}

function withTeam(scope: DomainLoadScope): DomainLoadScope {
  return { ...scope, members: true, crews: true };
}

function detailCustomer(id: string): DomainLoadScope {
  return {
    ...emptyDomainScope(),
    customers: { kind: "id", id },
    sites: true,
    notes: true,
    agreements: true,
    jobs: { kind: "customer", customerId: id },
    quotes: { kind: "customer", customerId: id },
    invoices: { kind: "customer", customerId: id },
    creditMemos: true,
    assessments: { kind: "customer", customerId: id },
  };
}

function detailJob(id: string): DomainLoadScope {
  return {
    ...withTeam(emptyDomainScope()),
    jobs: { kind: "id", id },
    quotes: { kind: "none" },
    invoices: { kind: "job", jobId: id },
    creditMemos: true,
    payments: true,
  };
}

export function portalCustomerScope(
  customerId: string | null,
  pathname: string,
): DomainLoadScope {
  const scope = emptyDomainScope();
  if (!customerId) {
    return { ...scope, customers: { kind: "none" } };
  }
  const customer = { kind: "id" as const, id: customerId };
  if (pathname.startsWith("/portal/jobs/") && pathname !== "/portal/jobs") {
    const jobId = decodeURIComponent(pathname.slice("/portal/jobs/".length));
    return {
      ...scope,
      customers: customer,
      sites: true,
      jobs: { kind: "id", id: jobId },
    };
  }
  if (pathname.startsWith("/portal/quotes/") && pathname !== "/portal/quotes") {
    const quoteId = decodeURIComponent(pathname.slice("/portal/quotes/".length));
    return {
      ...scope,
      customers: customer,
      sites: true,
      quotes: { kind: "id", id: quoteId },
    };
  }
  if (
    pathname.startsWith("/portal/invoices/") &&
    pathname !== "/portal/invoices"
  ) {
    const invoiceId = decodeURIComponent(
      pathname.slice("/portal/invoices/".length),
    );
    return {
      ...scope,
      customers: customer,
      sites: true,
      invoices: { kind: "id", id: invoiceId },
      creditMemos: true,
      payments: true,
    };
  }
  return {
    ...scope,
    customers: customer,
    sites: true,
    notes: pathname.startsWith("/portal/account"),
    jobs: { kind: "customer", customerId },
    quotes: { kind: "customer", customerId },
    invoices: { kind: "customer", customerId },
    creditMemos: true,
  };
}

function staffPortalScope(
  customerId: string | null,
  pathname: string,
): DomainLoadScope {
  const picker: DomainLoadScope = {
    ...emptyDomainScope(),
    customers: { kind: "all" },
    sites: true,
  };
  if (!customerId) return picker;
  const rows = portalCustomerScope(customerId, pathname);
  return {
    ...rows,
    customers: { kind: "all" },
    sites: true,
  };
}

/** Map the current signed-in route to the rows that screen shows. */
export function screenLoadPlan(
  pathname: string,
  search: string,
  options: {
    portalOnly?: boolean;
    portalCustomerId?: string | null;
  } = {},
): ScreenLoadPlan | null {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const key = `${pathname}?${params.toString()}`;

  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/legal") ||
    pathname.startsWith("/god") ||
    pathname.startsWith("/help") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/mfa") ||
    pathname.startsWith("/c/")
  ) {
    return null;
  }

  if (pathname.startsWith("/portal") || options.portalOnly) {
    const asCustomer = params.get("as") || options.portalCustomerId || null;
    // Office staff preview every customer in the picker. Portal customers stay
    // limited to the linked customer, including when no ?as= is present.
    const scope = options.portalOnly
      ? portalCustomerScope(asCustomer, pathname)
      : staffPortalScope(asCustomer, pathname);
    return {
      key,
      scope,
      replace: {},
      invoicesComplete: false,
    };
  }

  if (pathname === "/") {
    const today = todayIsoDate();
    return {
      key,
      scope: {
        ...withTeam(emptyDomainScope()),
        jobs: { kind: "date", date: today },
        invoices: { kind: "drafts" },
        creditMemos: true,
      },
      replace: {},
      invoicesComplete: false,
    };
  }

  if (pathname === "/jobs" || pathname === "/schedule" || pathname === "/dispatch") {
    const today = todayIsoDate();
    const date = isoDate(params.get("date"), today);
    const view =
      pathname === "/dispatch"
        ? "dispatch"
        : parseJobsView(params.get("view"), ["list", "day", "week", "month", "dispatch"], params.toString());
    let jobs: DomainLoadScope["jobs"] = { kind: "date-or-on-demand", date };
    let replaceJobs = false;
    if (view === "list") {
      const from = params.get("from");
      const to = params.get("to");
      if (
        params.get("completed") !== "1" &&
        from &&
        to &&
        /^\d{4}-\d{2}-\d{2}$/.test(from) &&
        /^\d{4}-\d{2}-\d{2}$/.test(to)
      ) {
        jobs = { kind: "range", from, to };
      } else {
        jobs = { kind: "all" };
        replaceJobs = true;
      }
    } else if (view === "week") {
      const days = weekDates(date);
      jobs = { kind: "range", from: days[0], to: days[days.length - 1] };
    } else if (view === "month") {
      jobs = { kind: "range", ...monthVisibleRange(date) };
    }
    // The "not invoiced" list needs every invoice and agreement to know what is left to bill.
    const uninvoiced = view === "list" && params.get("uninvoiced") === "1";
    const selectedJobId = params.get("job");
    const boardShowsJobPane =
      view === "day" || view === "week" || view === "month";
    return {
      key,
      scope: {
        ...withTeam(withCustomers(emptyDomainScope())),
        agreements: uninvoiced,
        jobs,
        invoices: uninvoiced
          ? { kind: "all" }
          : selectedJobId && boardShowsJobPane
            ? { kind: "job", jobId: selectedJobId }
            : { kind: "none" },
        creditMemos: true,
      },
      replace: { jobs: replaceJobs, customers: true },
      invoicesComplete: false,
    };
  }

  const jobDetail =
    pathname.match(/^\/schedule\/([^/]+)(?:\/edit)?$/) ||
    pathname.match(/^\/jobs\/([^/]+)(?:\/edit)?$/);
  if (jobDetail && jobDetail[1] !== "new") {
    return {
      key,
      scope: detailJob(decodeURIComponent(jobDetail[1])),
      replace: {},
      invoicesComplete: false,
    };
  }

  if (pathname === "/schedule/new" || pathname === "/jobs/new") {
    const scope = withTeam(withCustomers(emptyDomainScope()));
    scope.requests = { kind: "all" };
    scope.assessments = { kind: "all" };
    return {
      key,
      scope,
      replace: { customers: true, requests: true, assessments: true },
      invoicesComplete: false,
    };
  }

  if (pathname === "/customers") {
    return {
      key,
      scope: {
        ...emptyDomainScope(),
        customers: { kind: "all" },
        sites: true,
        notes: true,
        agreements: true,
        jobs: { kind: "all" },
      },
      replace: { customers: true, jobs: true },
      invoicesComplete: false,
    };
  }

  if (pathname === "/customers/import" || pathname === "/support/portal") {
    return {
      key,
      scope: {
        ...emptyDomainScope(),
        customers: { kind: "all" },
        sites: true,
        notes: true,
        agreements: true,
      },
      replace: { customers: true },
      invoicesComplete: false,
    };
  }

  if (pathname === "/customers/new") {
    return { key, scope: emptyDomainScope(), replace: {}, invoicesComplete: false };
  }

  const customerDetail = pathname.match(/^\/customers\/([^/]+)(?:\/edit)?$/);
  if (customerDetail) {
    const scope = detailCustomer(decodeURIComponent(customerDetail[1]));
    scope.customers = { kind: "all" };
    scope.requests = { kind: "all" };
    scope.assessments = { kind: "all" };
    scope.invoices = { kind: "all" };
    scope.payments = true;
    return {
      key,
      scope,
      replace: { customers: true, requests: true },
      invoicesComplete: false,
    };
  }

  if (pathname === "/requests" || pathname.startsWith("/requests/")) {
    const scope = withCustomers(emptyDomainScope());
    scope.assessments = { kind: "all" };
    scope.requests = { kind: "all" };
    scope.members = true;
    scope.crews = true;
    scope.jobs = { kind: "all" };
    return {
      key,
      scope,
      replace: {
        customers: true,
        assessments: true,
        requests: true,
        members: true,
        crews: true,
        jobs: true,
      },
      invoicesComplete: false,
    };
  }

  if (pathname === "/payments" || pathname.startsWith("/payments/")) {
    return {
      key,
      scope: {
        ...withCustomers(emptyDomainScope()),
        invoices: { kind: "all" },
        payments: true,
      },
      replace: { customers: true, invoices: true, payments: true },
      invoicesComplete: true,
    };
  }

  if (pathname === "/sales" || pathname === "/quotes" || pathname === "/assessments") {
    const scope = withCustomers(emptyDomainScope());
    scope.quotes = { kind: "all" };
    return {
      key,
      scope,
      replace: {
        customers: true,
        quotes: true,
      },
      invoicesComplete: false,
    };
  }

  if (pathname === "/quotes/new" || pathname === "/assessments/new") {
    const scope = withCustomers(emptyDomainScope());
    if (pathname === "/quotes/new") {
      scope.requests = { kind: "all" };
      scope.assessments = { kind: "all" };
    }
    return {
      key,
      scope,
      replace: {
        customers: true,
        requests: pathname === "/quotes/new",
        assessments: pathname === "/quotes/new",
      },
      invoicesComplete: false,
    };
  }

  const quoteDetail = pathname.match(/^\/quotes\/([^/]+)$/);
  if (quoteDetail) {
    return {
      key,
      scope: {
        ...withTeam(withCustomers(emptyDomainScope())),
        quotes: { kind: "id", id: decodeURIComponent(quoteDetail[1]) },
        jobs: { kind: "all" },
      },
      replace: {},
      invoicesComplete: false,
    };
  }

  const assessmentDetail = pathname.match(/^\/assessments\/([^/]+)/);
  if (assessmentDetail && assessmentDetail[1] !== "new") {
    return {
      key,
      scope: {
        ...withCustomers(emptyDomainScope()),
        assessments: { kind: "id", id: decodeURIComponent(assessmentDetail[1]) },
        requests: { kind: "all" },
      },
      replace: {},
      invoicesComplete: false,
    };
  }

  if (pathname === "/invoices" || pathname === "/invoices/batch") {
    return {
      key,
      scope: {
        ...withCustomers(emptyDomainScope()),
        invoices: { kind: "all" },
        creditMemos: true,
        payments: true,
        jobs: { kind: "all" },
      },
      replace: { customers: true, invoices: true, jobs: true, creditMemos: true, payments: true },
      invoicesComplete: true,
    };
  }

  if (pathname === "/invoices/new") {
    return {
      key,
      scope: {
        ...withCustomers(emptyDomainScope()),
        jobs: { kind: "all" },
      },
      replace: { customers: true, jobs: true },
      invoicesComplete: false,
    };
  }

  const invoiceDetail = pathname.match(/^\/invoices\/([^/]+)(?:\/edit)?$/);
  if (invoiceDetail) {
    return {
      key,
      scope: {
        ...emptyDomainScope(),
        invoices: { kind: "id", id: decodeURIComponent(invoiceDetail[1]) },
        jobs: { kind: "all" },
        creditMemos: true,
        payments: true,
      },
      replace: { jobs: true },
      invoicesComplete: false,
    };
  }

  if (pathname.startsWith("/team")) {
    return {
      key,
      scope: withTeam(emptyDomainScope()),
      replace: { members: true, crews: true },
      invoicesComplete: false,
    };
  }

  if (
    pathname === "/time" ||
    pathname === "/timesheets" ||
    pathname === "/expenses"
  ) {
    return {
      key,
      scope: {
        ...withTeam(emptyDomainScope()),
        jobs: { kind: "all" },
        customers: { kind: "all" },
        sites: true,
      },
      replace: { members: true, crews: true, jobs: true, customers: true },
      invoicesComplete: false,
    };
  }

  if (pathname === "/insights") {
    return {
      key,
      scope: emptyDomainScope(),
      replace: {},
      invoicesComplete: false,
    };
  }

  if (pathname.startsWith("/settings") || pathname.startsWith("/profile")) {
    return {
      key,
      scope: {
        ...emptyDomainScope(),
        customers: { kind: "all" },
        sites: true,
      },
      replace: { customers: true },
      invoicesComplete: false,
    };
  }

  if (pathname.startsWith("/onboarding")) {
    return {
      key,
      scope: {
        ...withTeam(emptyDomainScope()),
        customers: { kind: "all" },
        sites: true,
        jobs: { kind: "all" },
      },
      replace: { customers: true, jobs: true, members: true, crews: true },
      invoicesComplete: false,
    };
  }

  if (
    pathname.startsWith("/inventory") ||
    pathname.startsWith("/parts-requests") ||
    pathname.startsWith("/price-book")
  ) {
    return {
      key,
      scope: {
        ...withTeam(withCustomers(emptyDomainScope())),
        jobs: { kind: "all" },
        quotes: { kind: "all" },
      },
      replace: { customers: true, jobs: true, quotes: true, members: true, crews: true },
      invoicesComplete: false,
    };
  }

  if (pathname.startsWith("/checklists") || pathname.startsWith("/custom-fields")) {
    return { key, scope: emptyDomainScope(), replace: {}, invoicesComplete: false };
  }

  if (pathname.startsWith("/integrations")) {
    return { key, scope: emptyDomainScope(), replace: {}, invoicesComplete: false };
  }

  if (pathname.startsWith("/activity")) {
    return { key, scope: emptyDomainScope(), replace: {}, invoicesComplete: false };
  }

  // Any other signed-in screen that still reads the snapshot gets the lists it
  // might show, without pulling every table at sign-in.
  return {
    key,
    scope: {
      ...withTeam(withCustomers(emptyDomainScope())),
      jobs: { kind: "all" },
      quotes: { kind: "all" },
      invoices: { kind: "all" },
      assessments: { kind: "all" },
      requests: { kind: "all" },
      creditMemos: true,
      payments: true,
    },
    replace: {
      customers: true,
      jobs: true,
      quotes: true,
      invoices: true,
      assessments: true,
      requests: true,
      members: true,
      crews: true,
    },
    invoicesComplete: true,
  };
}

