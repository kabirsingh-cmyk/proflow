import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { upsertCustomer } from "./customers.ts";
import { upsertInvoice } from "./invoices.ts";
import { addDaysIso, completeVisit, todayIsoDate } from "./schedule.ts";
import { syncExpiredServiceAgreements } from "./service-agreements.ts";
import {
  bindVisitOfflineScope,
  cacheTodayVisitJobs,
  clearVisitOfflineCache,
  saveVisitOfflineWorkspace,
} from "./visit-offline.ts";
import {
  ensureWorkspace,
  getScreenLoadState,
  getWorkspaceState,
  loadOfficeAgreementRows,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  setWorkspaceClientForTests,
} from "./workspace/store.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";

type Row = Record<string, unknown>;

type QueryCall = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  select: string | null;
  filters: Array<[string, string, string]>;
  payload: unknown;
};

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

const browserStorage = memoryStorage();
const browserSession = memoryStorage();

function installBrowser(online: boolean, resetStorage = false) {
  if (resetStorage) {
    for (const key of [
      "jobsflow.visit-offline.scope.v2",
      "jobsflow.visit-offline.v2.org-review.user-review",
      "jobsflow.visit-offline.workspace.v2.org-review.user-review",
    ]) {
      browserStorage.removeItem(key);
    }
  }
  const listeners = new EventTarget();
  const scope = globalThis as typeof globalThis & {
    window?: Record<string, unknown>;
    localStorage?: ReturnType<typeof memoryStorage>;
  };
  scope.localStorage = browserStorage;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: online },
  });
  scope.window = {
    addEventListener: listeners.addEventListener.bind(listeners),
    removeEventListener: listeners.removeEventListener.bind(listeners),
    dispatchEvent: listeners.dispatchEvent.bind(listeners),
    localStorage: browserStorage,
    sessionStorage: browserSession,
  };
}

function matches(row: Row, filters: QueryCall["filters"]) {
  return filters.every(([op, column, value]) => {
    if (op === "eq" && column === "version") {
      return String(row.version ?? 1) === value;
    }
    if (op === "eq") return String(row[column] ?? "") === value;
    if (op === "in") return value.split(",").includes(String(row[column] ?? ""));
    return true;
  });
}

function createShopClient(options: {
  role?: string;
  tables: Record<string, Row[]>;
}) {
  const calls: QueryCall[] = [];
  const tables = options.tables;

  function rowsFor(table: string) {
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function from(table: string) {
    const call: QueryCall = {
      table,
      action: "select",
      select: null,
      filters: [],
      payload: null,
    };
    let maybeSingle = false;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = (columns?: string) => {
      call.select = columns ?? "*";
      return builder;
    };
    builder.eq = (column: string, value: string) => {
      call.filters.push(["eq", column, String(value)]);
      return builder;
    };
    builder.in = (column: string, values: string[]) => {
      call.filters.push(["in", column, values.join(",")]);
      return builder;
    };
    builder.gte = chain;
    builder.lte = chain;
    builder.or = (filters: string) => {
      call.filters.push(["or", "or", filters]);
      return builder;
    };
    builder.order = chain;
    builder.limit = chain;
    builder.delete = () => {
      call.action = "delete";
      return builder;
    };
    builder.update = (payload: Row) => {
      call.action = "update";
      call.payload = payload;
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => {
      call.action = "upsert";
      call.payload = payload;
      return builder;
    };
    builder.insert = (payload: Row | Row[]) => {
      call.action = "insert";
      call.payload = payload;
      return builder;
    };
    const execute = () => {
      calls.push({ ...call, filters: [...call.filters] });
      if (table === "organization_members") {
        if (call.select === "role") {
          return { data: { role: options.role ?? "owner" }, error: null };
        }
        return { data: { organization_id: "org-review" }, error: null };
      }
      if (table === "organizations") {
        return {
          data: {
            id: "org-review",
            name: "Review Shop",
            slug: "review-shop",
            settings: { businessName: "Review Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const rows = rowsFor(table);
      if (call.action === "select") {
        let found = rows.filter((row) => matches(row, call.filters));
        const orFilter = call.filters.find(([op]) => op === "or")?.[2] ?? "";
        if (orFilter.includes("series_id.in.")) {
          const ids = orFilter
            .replace(/.*series_id\.in\.\(([^)]*)\).*/, "$1")
            .split(",")
            .filter(Boolean);
          found = rows.filter(
            (row) =>
              ids.includes(String(row.series_id ?? "")) ||
              ids.includes(String(row.id ?? "")),
          );
        }
        if (maybeSingle) return { data: found[0] ?? null, error: null };
        return { data: found, error: null };
      }
      if (call.action === "delete") {
        tables[table] = rows.filter((row) => !matches(row, call.filters));
        return { data: null, error: null };
      }
      if (call.action === "update") {
        const patch = call.payload as Row;
        let updated = rows.filter((row) => matches(row, call.filters));
        if (!updated.length && table.endsWith("_staff")) {
          const idFilter = call.filters.find(([op]) => op === "eq");
          const created = {
            ...(idFilter ? { [idFilter[1]]: idFilter[2] } : {}),
            organization_id: "org-review",
            ...patch,
          };
          rows.push(created);
          updated = [created];
        } else {
          for (const row of updated) {
            const nextVersion = Number(row.version ?? 1) + 1;
            Object.assign(row, patch, { version: nextVersion });
          }
        }
        return { data: updated, error: null };
      }
      const incoming = Array.isArray(call.payload)
        ? call.payload
        : [call.payload as Row];
      for (const row of incoming) {
        const index = rows.findIndex((item) => item.id === row.id);
        if (index >= 0) rows[index] = { ...rows[index], ...row };
        else rows.push({ ...row });
      }
      return { data: incoming, error: null };
    };
    builder.maybeSingle = async () => {
      maybeSingle = true;
      return execute();
    };
    builder.then = (
      resolve: (value: { data: unknown; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: {
              id: "user-review",
              email: "office@review.test",
              user_metadata: {},
            },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name === "save_invoice_with_retention") {
        const id = String(args?.p_id ?? "");
        const patch = (args?.p_patch ?? {}) as Row;
        const rows = rowsFor("invoices");
        const index = rows.findIndex((row) => row.id === id);
        if (index < 0) return { data: null, error: null };
        rows[index] = { ...rows[index], ...patch, id };
        return { data: rows[index], error: null };
      }
      if (name === "get_portal_organization") {
        return { data: { name: "Review Shop", slug: "review-shop", settings: {} }, error: null };
      }
      return { data: null, error: null };
    },
    from,
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  return { client, calls, tables };
}

async function waitFor(check: () => boolean, label: string) {
  const started = Date.now();
  while (Date.now() - started < 1500) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(label);
}

function localIsoDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function customerRow(): Row {
  return {
    id: "cus-1",
    organization_id: "org-review",
    company_name: "Chen HVAC",
    customer_type: "commercial",
    first_name: "Li",
    last_name: "Chen",
    phone: "",
    email: "li@chen.test",
    unpaid_cents: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

describe("screen-scoped review fixes", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(async () => {
    installBrowser(true, true);
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    await clearVisitOfflineCache();
  });

  afterEach(() => {
    resetWorkspace();
    setWorkspaceClientForTests(null);
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("keeps customer notes when a customer is saved from the invoices screen", async () => {
    const shop = createShopClient({
      tables: {
        customers: [customerRow()],
        sites: [
          {
            id: "site-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            name: "Shop",
            sort_index: 0,
          },
        ],
        customer_notes: [
          {
            id: "note-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            body: "Gate code 12",
            created_at: "2026-01-02T00:00:00.000Z",
            scope: "customer",
          },
        ],
        invoices: [],
        jobs: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/invoices");
    const customer = getWorkspaceState().customers.find((item) => item.id === "cus-1");
    assert.ok(customer);
    assert.equal(customer.notes.length, 0);
    upsertCustomer({
      ...customer,
      unpaidCents: 2500,
      updatedAt: new Date().toISOString(),
    });
    await waitFor(
      () =>
        shop.calls.some(
          (call) => call.table === "customers" && call.action === "update",
        ),
      "customer save did not reach Postgres",
    );
    assert.equal(
      shop.tables.customer_notes.some((row) => row.id === "note-1"),
      true,
    );
    assert.equal(
      shop.calls.some(
        (call) =>
          call.table === "customer_notes" &&
          call.action === "delete" &&
          !call.filters.some(([op, column]) => op === "in" && column === "id"),
      ),
      false,
    );
  });

  it("opens a cached visit offline in the same session and after reopening", async () => {
    const job = {
      id: "job-cached-1",
      kind: "job",
      title: "Cached visit",
      customerId: "cus-1",
      date: localIsoDate(),
      status: "scheduled",
      assigneeId: "tm-1",
      updatedAt: "2026-12-22T12:00:00.000Z",
    };
    const shop = createShopClient({
      role: "tech",
      tables: { jobs: [], customers: [], team_members: [], crews: [] },
    });
    setWorkspaceClientForTests(shop.client as never);
    bindVisitOfflineScope({
      orgId: "org-review",
      userId: "user-review",
      cacheJobs: true,
    });
    saveVisitOfflineWorkspace({
      orgId: "org-review",
      userId: "user-review",
      orgName: "Review Shop",
      orgSlug: "review-shop",
      userEmail: "tech@review.test",
      membershipRole: "tech",
      customers: [
        {
          id: "cus-1",
          companyName: "Chen HVAC",
          customerType: "commercial",
          firstName: "Li",
          lastName: "Chen",
          phone: "",
          email: "",
          contactPreference: null,
          deliveryPreference: "email",
          tags: [],
          archived: false,
          fromImport: false,
          hasJob: true,
          lastVisitAt: null,
          nextVisitAt: null,
          unpaidCents: 0,
          authUserId: null,
          sites: [],
          notes: [],
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      members: [
        {
          id: "tm-1",
          fullName: "Tech One",
          authUserId: "user-review",
          crewIds: [],
        } as never,
      ],
      crews: [],
      settings: DEFAULT_SETTINGS,
    });
    cacheTodayVisitJobs([job as never], job.date, {
      memberId: "tm-1",
      crewIds: [],
    });
    await ensureWorkspace({ force: true });
    installBrowser(false);
    await loadScreenData("/schedule/job-cached-1");
    assert.equal(getScreenLoadState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.some((item) => item.id === "job-cached-1"),
      true,
    );

    resetWorkspaceSessionForTests();
    setWorkspaceClientForTests(shop.client as never);
    installBrowser(false);
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule/job-cached-1");
    assert.equal(getScreenLoadState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.some((item) => item.id === "job-cached-1"),
      true,
    );
    assert.equal(getWorkspaceState().customers.length > 0, true);
  });

  it("updates the unpaid balance after sending from an invoice page", async () => {
    const shop = createShopClient({
      tables: {
        customers: [{ ...customerRow(), unpaid_cents: 0 }],
        invoices: [
          {
            id: "inv-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            number: 10,
            status: "draft",
            issue_date: "2026-12-01",
            due_date: "2026-12-20",
            tax_rate_bps: 0,
            line_items: [
              { id: "line-1", description: "Visit", quantity: 1, unitCents: 10000 },
            ],
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
          {
            id: "inv-2",
            organization_id: "org-review",
            customer_id: "cus-1",
            number: 11,
            status: "sent",
            issue_date: "2026-11-01",
            due_date: "2026-12-30",
            tax_rate_bps: 0,
            line_items: [
              { id: "line-2", description: "Earlier", quantity: 1, unitCents: 4000 },
            ],
            created_at: "2026-11-01T00:00:00.000Z",
            updated_at: "2026-11-01T00:00:00.000Z",
          },
        ],
        jobs: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/invoices/inv-1");
    const invoice = getWorkspaceState().invoices.find((item) => item.id === "inv-1");
    assert.ok(invoice);
    upsertInvoice({ ...invoice, status: "sent", updatedAt: new Date().toISOString() });
    await waitFor(
      () => Number(shop.tables.customers[0]?.unpaid_cents) === 14000,
      `unpaid balance stayed ${String(shop.tables.customers[0]?.unpaid_cents)}`,
    );
    assert.equal(
      shop.calls.some(
        (call) =>
          call.table === "invoices" &&
          call.action === "select" &&
          call.filters.some(
            ([op, column, value]) =>
              op === "eq" && column === "customer_id" && value === "cus-1",
          ),
      ),
      true,
    );
  });

  it("ends an expired agreement after sign-in", async () => {
    const today = todayIsoDate();
    const start = addDaysIso(today, -60);
    const end = addDaysIso(today, -20);
    const shop = createShopClient({
      tables: {
        customers: [customerRow()],
        service_agreements: [
          {
            id: "agr-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            name: "Quarterly",
            start_date: start,
            term_start_date: start,
            end_date: end,
            visit_allowance: 4,
            status: "active",
            series_id: "series-1",
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
          },
        ],
        jobs: [
          {
            id: "series-1",
            organization_id: "org-review",
            kind: "job",
            title: "Anchor",
            customer_id: "cus-1",
            date: end,
            status: "done",
            recurrence: "monthly",
            series_id: "series-1",
          },
          {
            id: "job-future-1",
            organization_id: "org-review",
            kind: "job",
            title: "Future visit",
            customer_id: "cus-1",
            date: addDaysIso(today, 7),
            status: "scheduled",
            recurrence: "monthly",
            series_id: "series-1",
          },
        ],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadOfficeAgreementRows();
    const ended = syncExpiredServiceAgreements(today);
    assert.equal(ended, 1);
    await waitFor(
      () => shop.tables.service_agreements[0]?.status === "ended",
      "expired agreement was not saved as ended",
    );
    await waitFor(
      () =>
        shop.tables.jobs.find((row) => row.id === "job-future-1")?.status ===
        "cancelled",
      "future series visit was not cancelled",
    );
  });

  it("loads the series before the overage check on a job page", async () => {
    const shop = createShopClient({
      tables: {
        customers: [customerRow()],
        service_agreements: [
          {
            id: "agr-2",
            organization_id: "org-review",
            customer_id: "cus-1",
            name: "Monthly",
            start_date: "2026-12-01",
            term_start_date: "2026-12-01",
            end_date: "2027-12-01",
            visit_allowance: 1,
            status: "active",
            series_id: "series-2",
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
        jobs: [
          {
            id: "job-done-1",
            organization_id: "org-review",
            kind: "job",
            title: "First visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "done",
            recurrence: "monthly",
            series_id: "series-2",
          },
          {
            id: "job-open-1",
            organization_id: "org-review",
            kind: "job",
            title: "Second visit",
            customer_id: "cus-1",
            date: "2026-12-22",
            status: "scheduled",
            recurrence: "monthly",
            series_id: "series-2",
          },
        ],
        invoices: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule/job-open-1");
    assert.equal(
      getWorkspaceState().jobs.some((item) => item.id === "job-done-1"),
      false,
    );
    shop.calls.length = 0;
    completeVisit("job-open-1");
    await waitFor(
      () =>
        shop.calls.some(
          (call) =>
            call.table === "jobs" &&
            call.filters.some(
              ([op, , value]) => op === "or" && value.includes("series-2"),
            ),
        ),
      "overage check did not load the series",
    );
    await waitFor(
      () =>
        getWorkspaceState().jobs.some((item) => item.id === "job-done-1") &&
        (getWorkspaceState().customers[0]?.agreements?.length ?? 0) > 0,
      "series visits or agreements were not loaded for the overage check",
    );
  });
});
