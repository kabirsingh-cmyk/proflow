import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer, emptySite, upsertCustomer } from "./customers.ts";
import { saveSettings } from "./settings.ts";
import { completeVisit, todayIsoDate, upsertJob } from "./schedule.ts";
import { markInvoiceSent, upsertInvoice } from "./invoices.ts";
import {
  dashboardInsightsSettled,
  ensureWorkspace,
  getDashboardInsightsState,
  getScreenLoadState,
  getWorkspaceState,
  loadDashboardInsights,
  loadScreenData,
  resetWorkspace,
  setDashboardInsightsLoadedAtForTests,
  setWorkspaceClientForTests,
  workspaceReplaceJobs,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

type QueryCall = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  select: string | null;
  filters: Array<[string, string, string]>;
  payload: unknown;
};

const READ_WRITE_MS = 50;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
const mountedRoots: Array<{ unmount: () => void }> = [];

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/customers" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.CustomEvent = browserWindow.CustomEvent;
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
  scope.HTMLElement = browserWindow.HTMLElement;
  scope.Node = browserWindow.Node;
  scope.MutationObserver = browserWindow.MutationObserver;
  scope.getComputedStyle = browserWindow.getComputedStyle.bind(browserWindow);
  scope.requestAnimationFrame = (callback: FrameRequestCallback) =>
    setTimeout(() => callback(Date.now()), 0) as unknown as number;
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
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

function createDelayedShop(options: {
  role?: string;
  orgId?: string;
  portalOnly?: boolean;
  hangWrites?: boolean;
  failFullJobs?: boolean;
  requestMs?: number;
  tables: Record<string, Row[]>;
}) {
  const calls: QueryCall[] = [];
  const rpcCalls: string[] = [];
  const tables = options.tables;
  const requestMs = options.requestMs ?? READ_WRITE_MS;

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
        if (options.portalOnly) return { data: null, error: null };
        if (call.select === "role") {
          return { data: { role: options.role ?? "owner" }, error: null };
        }
        return {
          data: {
            organization_id: options.orgId ?? "org-review",
            role: options.role ?? "owner",
          },
          error: null,
        };
      }
      if (table === "organizations") {
        return {
          data: {
            id: options.orgId ?? "org-review",
            name: "Review Shop",
            slug: "review-shop",
            settings: {
              businessName: "Review Shop",
              onboardingComplete: options.portalOnly ? true : false,
              laborRateCents: 12500,
            },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const rows = rowsFor(table);
      if (
        options.failFullJobs &&
        table === "jobs" &&
        call.action === "select" &&
        !call.filters.some(([op, column]) => op === "eq" && column === "date")
      ) {
        return { data: null, error: { message: "insights load failed" } };
      }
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
        return { data: found.map((row) => ({ ...row })), error: null };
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
    const delayed = async () => {
      const write = call.action !== "select";
      if (write && options.hangWrites) {
        calls.push({ ...call, filters: [...call.filters] });
        await new Promise(() => undefined);
      }
      await sleep(requestMs / 2);
      const result = execute();
      await sleep(requestMs / 2);
      void write;
      return result;
    };
    builder.maybeSingle = async () => {
      maybeSingle = true;
      return delayed();
    };
    builder.then = (
      resolve: (value: { data: unknown; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => delayed().then(resolve, reject);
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
      rpcCalls.push(name);
      await sleep(requestMs / 2);
      let result: { data: unknown; error: null } = { data: null, error: null };
      if (name === "god_active_support_session") result = { data: [], error: null };
      else if (name === "org_quickbooks_connected") result = { data: false, error: null };
      else if (name === "get_portal_organization") {
        result = {
          data: { name: "Review Shop", slug: "review-shop", settings: {} },
          error: null,
        };
      } else if (name === "get_my_portal_links") {
        result = {
          data: options.portalOnly
            ? [
                {
                  organization_id: "org-review",
                  customer_id: "cus-1",
                  org_name: "Review Shop",
                  org_slug: "review-shop",
                },
              ]
            : [],
          error: null,
        };
      } else if (name === "create_invoice") {
        const row = { ...((args?.p_invoice ?? {}) as Row) };
        row.number = row.number ?? 1001;
        row.version = row.version ?? 1;
        rowsFor("invoices").push(row);
        result = { data: { invoice: row, created: true }, error: null };
      } else if (name === "save_invoice_with_retention") {
        const id = String(args?.p_id ?? "");
        const patch = (args?.p_patch ?? {}) as Row;
        const rows = rowsFor("invoices");
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) {
          const version = Number(rows[index].version ?? 1) + 1;
          rows[index] = { ...rows[index], ...patch, id, version };
        }
        result = { data: index >= 0 ? rows[index] : null, error: null };
      }
      await sleep(requestMs / 2);
      return result;
    },
    from,
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  return { client, calls, rpcCalls, tables };
}

async function waitFor(check: () => boolean, label: string, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (check()) return;
    await sleep(20);
  }
  assert.fail(label);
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
    labor_rate_cents: 12500,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function siteRow(line1 = "1 Old St"): Row {
  return {
    id: "site-1",
    organization_id: "org-review",
    customer_id: "cus-1",
    name: "Shop",
    kind: "commercial",
    line1,
    line2: "",
    city: "Oakland",
    state: "CA",
    zip: "94607",
    country: "US",
    is_primary: true,
    is_billing: true,
    sort_index: 0,
  };
}

after(() => {
  // React's scheduler keeps this test process alive after the component render.
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("workspace load races and gated routes", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
  });

  afterEach(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("keeps a customer address and notes across a reload and a second edit", async () => {
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        jobs: [],
        quotes: [],
        invoices: [],
        assessments: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/customers/cus-1");
    const loaded = getWorkspaceState().customers.find((item) => item.id === "cus-1");
    assert.ok(loaded);
    upsertCustomer({
      ...loaded,
      sites: loaded.sites.map((site) =>
        site.id === "site-1" ? { ...site, line1: "10 New St" } : site,
      ),
      notes: [
        {
          id: "note-1",
          body: "Call before arrival",
          createdAt: "2026-12-22T18:00:00.000Z",
          scope: "customer",
          siteId: null,
        },
      ],
      updatedAt: new Date().toISOString(),
    });
    await loadScreenData("/customers/cus-1");
    const afterReload = getWorkspaceState().customers.find((item) => item.id === "cus-1");
    assert.equal(afterReload?.sites[0]?.line1, "10 New St");
    assert.equal(afterReload?.notes[0]?.body, "Call before arrival");
    upsertCustomer({
      ...afterReload!,
      sites: afterReload!.sites.map((site) =>
        site.id === "site-1" ? { ...site, line1: "20 Newer St" } : site,
      ),
      notes: [
        {
          id: "note-1",
          body: "Use the side gate",
          createdAt: "2026-12-22T18:00:00.000Z",
          scope: "customer",
          siteId: null,
        },
      ],
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    const onScreen = getWorkspaceState().customers.find((item) => item.id === "cus-1");
    assert.equal(onScreen?.sites[0]?.line1, "20 Newer St");
    assert.equal(onScreen?.notes[0]?.body, "Use the side gate");
    assert.equal(shop.tables.sites[0]?.line1, "20 Newer St");
    assert.equal(shop.tables.customer_notes[0]?.body, "Use the side gate");
  });

  it("saves other settings when a form address is refused", async () => {
    const shop = createDelayedShop({ tables: {} });
    let saved: Row = { contactFormEnabled: true, contactFormSlug: "mine", phone: "OLD" };
    const from = shop.client.from;
    let settingsVersion = 1;
    const client = {
      ...shop.client,
      rpc: async (name: string, args?: Record<string, unknown>) => {
        if (name !== "save_organization_settings") {
          return shop.client.rpc(name, args);
        }
        await sleep(10);
        const patch = (args?.p_patch ?? {}) as Row;
        if (patch.contactFormSlug === "taken") {
          return {
            data: null,
            error: {
              code: "23505",
              message:
                'duplicate key value violates unique constraint "organizations_contact_form_slug_uidx"',
            },
          };
        }
        if (Number(args?.p_expected_version) !== settingsVersion) {
          return { data: null, error: null };
        }
        saved = { ...saved, ...patch };
        settingsVersion += 1;
        return {
          data: {
            id: "org-review",
            settings: saved,
            version: settingsVersion,
            name: "Review Shop",
          },
          error: null,
        };
      },
      from: (table: string) => {
        if (table !== "organizations") return from(table);
        return {
          ...from(table),
          select: () => {
            const query = {
              eq: () => query,
              maybeSingle: async () => ({
                data: {
                  id: "org-review",
                  name: "Review Shop",
                  slug: "review-shop",
                  settings: saved,
                  version: settingsVersion,
                },
                error: null,
              }),
            };
            return query;
          },
        };
      },
    };
    setWorkspaceClientForTests(client as never);
    await ensureWorkspace({ force: true });

    saveSettings({ contactFormSlug: "taken" });
    saveSettings({ phone: "NEW" });
    await workspaceWritesSettled();
    assert.equal(saved.phone, "NEW");
    assert.equal(saved.contactFormSlug, "mine");
    assert.equal(getWorkspaceState().settings.phone, "NEW");
    assert.equal(getWorkspaceState().settings.contactFormSlug, "mine");
    assert.equal(getWorkspaceState().saveNotice, "That web address is already taken.");

    saveSettings({ phone: "NEWER" });
    await workspaceWritesSettled();
    assert.equal(saved.phone, "NEWER");
  });

  it("lists a customer created just before opening /customers", async () => {
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        service_agreements: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    const created = emptyCustomer();
    created.companyName = "New Shop";
    created.sites = [{ ...emptySite(), id: "site-new", line1: "9 Pine" }];
    upsertCustomer(created);
    await loadScreenData("/customers");
    assert.equal(
      getWorkspaceState().customers.some((customer) => customer.id === created.id),
      true,
    );
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.some((row) => row.id === created.id),
      true,
    );
  });

  it("keeps a completed over-allowance visit done and drafts the invoice", async () => {
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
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
            billing_type: "flat_rate",
            price_cents: 15000,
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
            billing_type: "flat_rate",
            price_cents: 15000,
          },
        ],
        invoices: [],
        quotes: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule/job-open-1");
    completeVisit("job-open-1");
    await waitFor(
      () => shop.rpcCalls.includes("create_invoice"),
      "overage visit did not call create_invoice",
    );
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === "job-open-1")?.status,
      "done",
    );
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.jobs.find((row) => row.id === "job-open-1")?.status,
      "done",
    );
  });

  it("keeps an edit made while a screen load is running", async () => {
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        jobs: [],
        quotes: [],
        invoices: [],
        assessments: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/customers/cus-1");
    const pending = loadScreenData("/customers/cus-1");
    await sleep(10);
    const current = getWorkspaceState().customers.find((item) => item.id === "cus-1");
    assert.ok(current);
    upsertCustomer({
      ...current,
      sites: current.sites.map((site) =>
        site.id === "site-1" ? { ...site, line1: "44 During Load" } : site,
      ),
      updatedAt: new Date().toISOString(),
    });
    await pending;
    assert.equal(
      getWorkspaceState().customers.find((item) => item.id === "cus-1")?.sites[0]
        ?.line1,
      "44 During Load",
    );
  });

  it("loads portal, portal invoice, and onboarding through the component tree", async () => {
    const shop = createDelayedShop({
      tables: {
        customers: [
          customerRow(),
          {
            ...customerRow(),
            id: "cus-other",
            company_name: "Other Co",
          },
        ],
        sites: [siteRow()],
        customer_notes: [],
        jobs: [
          {
            id: "job-portal-1",
            organization_id: "org-review",
            kind: "job",
            title: "Portal visit",
            customer_id: "cus-1",
            date: "2026-12-22",
            status: "scheduled",
          },
        ],
        quotes: [
          {
            id: "quote-portal-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            job_id: "job-portal-1",
            converted_job_id: "job-portal-1",
            number: 12,
            status: "sent",
          },
        ],
        invoices: [
          {
            id: "inv-portal-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            job_id: "job-portal-1",
            number: 44,
            status: "sent",
            issue_date: "2026-12-20",
            due_date: "2026-12-27",
            line_items: [],
          },
        ],
        credit_memos: [],
        payments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
        assessments: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    window.localStorage.setItem("proflow.portal.customerId", "cus-1");

    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { AppShell } = await import("../components/AppShell.tsx");
    const { default: PortalLayout } = await import("../app/portal/layout.tsx");

    async function renderRoute(
      pathname: string,
      child: React.ReactNode,
      params: Record<string, string> = {},
    ) {
      (globalThis as { __jobsflowTestNav?: unknown }).__jobsflowTestNav = {
        pathname,
        search: "",
        params,
      };
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      mountedRoots.push(root);
      root.render(React.createElement(AppShell, null, child));
      await waitFor(
        () =>
          getScreenLoadState().status === "ready" &&
          getScreenLoadState().key === `${pathname}?` &&
          Boolean(host.textContent),
        `${pathname} did not finish a screen load`,
      );
      return { host, root };
    }

    shop.calls.length = 0;
    const portal = await renderRoute(
      "/portal",
      React.createElement(
        PortalLayout,
        null,
        React.createElement("div", null, "portal-home"),
      ),
    );
    assert.match(portal.host.textContent ?? "", /Customer portal/);
    assert.match(portal.host.textContent ?? "", /portal-home/);
    assert.equal(getWorkspaceState().customers.length, 2);
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-portal-1"),
      true,
    );
    assert.equal(
      shop.calls.some(
        (call) =>
          call.table === "customers" &&
          call.action === "select" &&
          !call.filters.some(([op, column]) => op === "eq" && column === "id"),
      ),
      true,
    );
    portal.root.unmount();

    shop.calls.length = 0;
    const invoice = await renderRoute(
      "/portal/invoices/inv-portal-1",
      React.createElement(
        PortalLayout,
        null,
        React.createElement("div", null, "portal-invoice"),
      ),
      { id: "inv-portal-1" },
    );
    assert.match(invoice.host.textContent ?? "", /Customer portal/);
    assert.equal(getWorkspaceState().invoices.some((row) => row.id === "inv-portal-1"), true);
    assert.equal(getWorkspaceState().jobs.some((row) => row.id === "job-portal-1"), true);
    assert.equal(
      getWorkspaceState().quotes.some((row) => row.id === "quote-portal-1"),
      true,
    );
    invoice.root.unmount();

    shop.calls.length = 0;
    const onboarding = await renderRoute(
      "/onboarding",
      React.createElement("div", null, "onboarding-page"),
    );
    assert.match(onboarding.host.textContent ?? "", /onboarding-page/);
    assert.equal(
      shop.calls.some(
        (call) => call.table === "customers" && call.action === "select",
      ),
      true,
    );
    onboarding.root.unmount();

    shop.calls.length = 0;
    (globalThis as { __jobsflowTestNav?: unknown }).__jobsflowTestNav = {
      pathname: "/login",
      search: "",
      params: {},
    };
    const loginHost = document.createElement("div");
    document.body.appendChild(loginHost);
    const loginRoot = createRoot(loginHost);
    mountedRoots.push(loginRoot);
    loginRoot.render(
      React.createElement(
        AppShell,
        null,
        React.createElement("div", null, "login-page"),
      ),
    );
    await sleep(200);
    assert.match(loginHost.textContent ?? "", /login-page/);
    assert.equal(
      shop.calls.some(
        (call) => call.table === "customers" && call.action === "select",
      ),
      false,
    );
    loginRoot.unmount();
  });

  it("saves one changed job and opens the next screen quickly", async () => {
    const jobs = Array.from({ length: 55 }, (_, index) => ({
      id: `job-${index + 1}`,
      organization_id: "org-review",
      kind: "job",
      title: `Visit ${index + 1}`,
      customer_id: "cus-1",
      date: "2026-12-22",
      status: "scheduled",
      updated_at: "2026-12-01T00:00:00.000Z",
    }));
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        service_agreements: [],
        jobs,
        quotes: [],
        invoices: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/jobs?view=list");
    assert.equal(getWorkspaceState().jobs.length, 55);
    const current = getWorkspaceState().jobs.map((job) =>
      job.id === "job-1"
        ? { ...job, status: "en_route" as const, updatedAt: new Date().toISOString() }
        : job,
    );
    shop.calls.length = 0;
    workspaceReplaceJobs(current);
    const started = Date.now();
    await loadScreenData("/customers");
    const elapsed = Date.now() - started;
    assert.equal(getScreenLoadState().status, "ready");
    assert.equal(elapsed < 1500, true, `customers screen took ${elapsed}ms`);
    await workspaceWritesSettled();
    const saved = new Set<string>();
    for (const call of shop.calls) {
      if (call.table !== "jobs" || call.action === "select") continue;
      const idFilter = call.filters.find(
        ([op, column]) => op === "eq" && column === "id",
      );
      if (idFilter) saved.add(idFilter[2]);
      const payload = call.payload;
      if (payload && !Array.isArray(payload) && typeof payload === "object" && "id" in payload) {
        saved.add(String((payload as Row).id));
      }
    }
    assert.deepEqual([...saved], ["job-1"]);
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === "job-1")?.status,
      "en_route",
    );
  });

  it("does not let a stuck save block the next screen or hide the edit", async () => {
    const shop = createDelayedShop({
      hangWrites: true,
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        jobs: [
          {
            id: "job-stuck",
            organization_id: "org-review",
            kind: "job",
            title: "Stuck visit",
            customer_id: "cus-1",
            date: "2026-12-22",
            status: "scheduled",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
        quotes: [],
        invoices: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/jobs?view=list");
    const current = getWorkspaceState().jobs.map((job) =>
      job.id === "job-stuck"
        ? { ...job, status: "en_route" as const, updatedAt: new Date().toISOString() }
        : job,
    );
    workspaceReplaceJobs(current);
    const started = Date.now();
    await loadScreenData("/jobs?view=list");
    const elapsed = Date.now() - started;
    assert.equal(getScreenLoadState().status, "ready");
    assert.equal(elapsed < 2000, true, `stuck save held the screen for ${elapsed}ms`);
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === "job-stuck")?.status,
      "en_route",
    );
  });

  it("lets staff preview every portal customer and keeps portal users on their own", async () => {
    const tables = {
      customers: [
        customerRow(),
        { ...customerRow(), id: "cus-other", company_name: "Other Co" },
      ],
      sites: [
        siteRow(),
        { ...siteRow("2 Other St"), id: "site-other", customer_id: "cus-other" },
      ],
      customer_notes: [],
      jobs: [
        {
          id: "job-portal-1",
          organization_id: "org-review",
          kind: "job",
          title: "Chen visit",
          customer_id: "cus-1",
          date: "2026-12-22",
          status: "scheduled",
        },
        {
          id: "job-other-1",
          organization_id: "org-review",
          kind: "job",
          title: "Other visit",
          customer_id: "cus-other",
          date: "2026-12-22",
          status: "scheduled",
        },
      ],
      quotes: [],
      invoices: [],
      credit_memos: [],
      payments: [],
      assessments: [],
    };

    const staff = createDelayedShop({ tables: structuredClone(tables) });
    setWorkspaceClientForTests(staff.client as never);
    await ensureWorkspace({ force: true });
    window.localStorage.removeItem("proflow.portal.customerId");
    await loadScreenData("/portal");
    assert.equal(getWorkspaceState().customers.length, 2);
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.customerId === "cus-1"),
      true,
    );
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.customerId === "cus-other"),
      false,
    );

    await loadScreenData("/portal", "as=cus-other");
    assert.equal(getWorkspaceState().customers.length, 2);
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-other-1"),
      true,
    );

    resetWorkspace();
    const portal = createDelayedShop({
      portalOnly: true,
      tables: structuredClone(tables),
    });
    setWorkspaceClientForTests(portal.client as never);
    await ensureWorkspace({ force: true });
    assert.equal(getWorkspaceState().portalOnly, true);
    portal.calls.length = 0;
    await loadScreenData("/portal");
    assert.deepEqual(
      getWorkspaceState().customers.map((customer) => customer.id),
      ["cus-1"],
    );
    assert.equal(
      getWorkspaceState().jobs.every((job) => job.customerId === "cus-1"),
      true,
    );
    assert.equal(
      portal.calls.some(
        (call) =>
          call.table === "customers" &&
          call.action === "select" &&
          !call.filters.some(
            ([op, column, value]) =>
              op === "eq" && column === "id" && value === "cus-1",
          ),
      ),
      false,
    );
  });

  it("keeps notes and agreements when an invoice send races the customer page", async () => {
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [
          {
            id: "note-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            body: "Gate code 12",
            created_at: "2026-12-01T00:00:00.000Z",
            scope: "customer",
            site_id: null,
          },
        ],
        service_agreements: [
          {
            id: "agr-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            name: "Monthly care",
            start_date: "2026-12-01",
            term_start_date: "2026-12-01",
            end_date: "2027-12-01",
            visit_allowance: 1,
            status: "active",
            series_id: "series-1",
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
        jobs: [],
        quotes: [],
        invoices: [
          {
            id: "inv-1",
            organization_id: "org-review",
            customer_id: "cus-1",
            number: 12,
            status: "draft",
            issue_date: "2026-12-20",
            due_date: "2026-12-27",
            line_items: [],
            version: 1,
          },
        ],
        credit_memos: [],
        payments: [],
        assessments: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });

    for (const delay of [0, 100, 200, 400, 600]) {
      const invoiceRow = shop.tables.invoices.find((row) => row.id === "inv-1");
      if (invoiceRow) {
        invoiceRow.status = "draft";
        invoiceRow.version = 1;
      }
      resetWorkspace();
      setWorkspaceClientForTests(shop.client as never);
      await ensureWorkspace({ force: true });
      await loadScreenData("/invoices");
      const invoice = getWorkspaceState().invoices.find((item) => item.id === "inv-1");
      assert.ok(invoice);
      upsertInvoice(markInvoiceSent(invoice));
      if (delay) await sleep(delay);
      await loadScreenData("/customers/cus-1");
      const customer = getWorkspaceState().customers.find((item) => item.id === "cus-1");
      assert.equal(customer?.notes[0]?.body, "Gate code 12", `notes missing after ${delay}ms`);
      assert.equal(
        customer?.agreements?.[0]?.name,
        "Monthly care",
        `agreements missing after ${delay}ms`,
      );
    }
  });

  it("keeps a new customer's address and note when the customer page opens during the save", async () => {
    for (const requestMs of [50, 75, 80, 85, 90, 95, 100, 130]) {
      resetWorkspace();
      const shop = createDelayedShop({
        requestMs,
        tables: {
          customers: [],
          sites: [],
          customer_notes: [],
          customer_staff: [],
          site_staff: [],
          jobs: [],
          quotes: [],
          invoices: [],
          assessments: [],
        },
      });
      setWorkspaceClientForTests(shop.client as never);
      await ensureWorkspace({ force: true });
      const created = emptyCustomer();
      created.companyName = "New Shop";
      created.sites = [{ ...emptySite(), id: "site-new", line1: "9 Pine", isPrimary: true, isBilling: true }];
      created.notes = [
        {
          id: "note-new",
          body: "Call before arrival",
          createdAt: "2026-12-22T18:00:00.000Z",
          scope: "customer",
          siteId: null,
        },
      ];
      created.sitesLoaded = true;
      created.notesLoaded = true;
      upsertCustomer(created);
      await loadScreenData(`/customers/${created.id}`);
      const shown = getWorkspaceState().customers.find((customer) => customer.id === created.id);
      assert.equal(shown?.sites[0]?.line1, "9 Pine", `address missing at ${requestMs}ms`);
      assert.equal(shown?.notes[0]?.body, "Call before arrival", `note missing at ${requestMs}ms`);
      await workspaceWritesSettled();
      assert.equal(shop.tables.sites.some((row) => row.line1 === "9 Pine"), true);
      assert.equal(
        shop.tables.customer_notes.some((row) => row.body === "Call before arrival"),
        true,
      );
    }
  });

  it("loads only today's dashboard rows first, then Insights for an owner", async () => {
    const today = todayIsoDate();
    const shop = createDelayedShop({
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [
          {
            id: "inv-draft",
            organization_id: "org-review",
            customer_id: "cus-1",
            status: "draft",
            issue_date: today,
            due_date: today,
          },
          {
            id: "inv-paid",
            organization_id: "org-review",
            customer_id: "cus-1",
            status: "paid",
            issue_date: "2026-12-01",
            due_date: "2026-12-08",
          },
        ],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    assert.deepEqual(
      getWorkspaceState().jobs.map((job) => job.id),
      ["job-today"],
    );
    assert.equal(
      getWorkspaceState().invoices.some((invoice) => invoice.id === "inv-paid"),
      false,
    );
    assert.equal(
      shop.calls.some(
        (call) =>
          call.table === "jobs" &&
          call.action === "select" &&
          !call.filters.some(([op, column]) => op === "eq" && column === "date"),
      ),
      false,
    );
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-later"),
      true,
    );
    assert.equal(
      getWorkspaceState().invoices.some((invoice) => invoice.id === "inv-paid"),
      true,
    );
  });

  it("never loads the full Insights set for a field tech", async () => {
    const today = todayIsoDate();
    const shop = createDelayedShop({
      role: "tech",
      tables: {
        customers_no_prices: [customerRow()],
        sites: [siteRow()],
        jobs_no_prices: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes_no_prices: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    await sleep(80);
    assert.deepEqual(
      getWorkspaceState().jobs.map((job) => job.id),
      ["job-today"],
    );
    assert.equal(getDashboardInsightsState().status, "idle");
    assert.equal(
      shop.calls.some(
        (call) =>
          call.table === "jobs_no_prices" &&
          call.action === "select" &&
          call.select === "*" &&
          !call.filters.some(([op, column]) => op === "eq" && column === "date"),
      ),
      false,
    );
    const moneyTables = [
      "customers",
      "inventory_items",
      "jobs",
      "price_book_items",
      "quotes",
      "timesheet_entries",
    ];
    assert.deepEqual(
      shop.calls
        .filter((call) => call.action === "select")
        .map((call) => call.table)
        .filter((table) => moneyTables.includes(table)),
      [],
    );
  });

  it("discards a dashboard Insights load after leaving the page", async () => {
    const today = todayIsoDate();
    const shop = createDelayedShop({
      requestMs: 80,
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        service_agreements: [],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    assert.equal(getDashboardInsightsState().status, "loading");
    await loadScreenData("/customers");
    await dashboardInsightsSettled();
    await sleep(120);
    assert.notEqual(getDashboardInsightsState().status, "ready");
  });

  it("keeps a job edit made while dashboard Insights is loading", async () => {
    const today = todayIsoDate();
    const shop = createDelayedShop({
      requestMs: 80,
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    const current = getWorkspaceState().jobs.find((job) => job.id === "job-today");
    assert.ok(current);
    upsertJob({ ...current, title: "Edited during insights" });
    await dashboardInsightsSettled();
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === "job-today")?.title,
      "Edited during insights",
    );
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-later"),
      true,
    );
  });

  it("clears Insights ready on a shop switch and loads the new shop", async () => {
    const today = todayIsoDate();
    const options = {
      orgId: "org-review",
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      } as Record<string, Row[]>,
    };
    const shop = createDelayedShop(options);
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");

    options.orgId = "org-other";
    options.tables.jobs = [
      {
        id: "job-other-today",
        organization_id: "org-other",
        kind: "job",
        title: "Other today",
        customer_id: "cus-1",
        date: today,
        status: "scheduled",
      },
      {
        id: "job-other-later",
        organization_id: "org-other",
        kind: "job",
        title: "Other later",
        customer_id: "cus-1",
        date: "2026-12-10",
        status: "scheduled",
      },
    ];
    await ensureWorkspace({ force: true, preferOrgId: "org-other" });
    assert.notEqual(getDashboardInsightsState().status, "ready");
    await loadScreenData("/");
    await dashboardInsightsSettled();
    assert.equal(getWorkspaceState().orgId, "org-other");
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-other-later"),
      true,
    );
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-later"),
      false,
    );
  });

  it("ends ready after an Insights failure, retry, and tab switch", async () => {
    const today = todayIsoDate();
    const options = {
      failFullJobs: true,
      requestMs: 60,
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    };
    const shop = createDelayedShop(options);
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "error");
    options.failFullJobs = false;
    const retry = loadDashboardInsights();
    await loadScreenData("/", "tab=margins");
    await retry;
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-later"),
      true,
    );
  });

  it("refreshes stale Insights after returning without hiding the current rows", async () => {
    const today = todayIsoDate();
    const shop = createDelayedShop({
      requestMs: 60,
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        service_agreements: [],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    const later = shop.tables.jobs.find((job) => job.id === "job-later");
    assert.ok(later);
    later.title = "Changed elsewhere";
    setDashboardInsightsLoadedAtForTests(Date.now() - 5 * 60 * 1000 - 1);
    await loadScreenData("/customers");
    await loadScreenData("/");
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.some((job) => job.id === "job-today"),
      true,
    );
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === "job-later")?.title,
      "Changed elsewhere",
    );
  });

  it("keeps the previous Insights rows when a stale refresh fails", async () => {
    const today = todayIsoDate();
    const options = {
      requestMs: 40,
      failFullJobs: false,
      tables: {
        customers: [customerRow()],
        sites: [siteRow()],
        customer_notes: [],
        service_agreements: [],
        jobs: [
          {
            id: "job-today",
            organization_id: "org-review",
            kind: "job",
            title: "Today visit",
            customer_id: "cus-1",
            date: today,
            status: "scheduled",
          },
          {
            id: "job-later",
            organization_id: "org-review",
            kind: "job",
            title: "Later visit",
            customer_id: "cus-1",
            date: "2026-12-10",
            status: "scheduled",
          },
        ],
        invoices: [],
        payments: [],
        quotes: [],
        assessments: [],
        team_members: [],
        team_members_visible: [],
        crews: [],
      },
    };
    const shop = createDelayedShop(options);
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    options.failFullJobs = true;
    setDashboardInsightsLoadedAtForTests(Date.now() - 5 * 60 * 1000 - 1);
    await loadScreenData("/customers");
    await loadScreenData("/");
    assert.equal(getDashboardInsightsState().status, "ready");
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === "job-later")?.title,
      "Later visit",
    );
  });
});
