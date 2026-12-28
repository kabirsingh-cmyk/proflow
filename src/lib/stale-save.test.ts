import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer, upsertCustomer } from "./customers.ts";
import { emptyJob, upsertJob } from "./schedule.ts";
import { saveSettings } from "./settings.ts";
import { upsertQuote } from "./quotes.ts";
import { upsertRequest } from "./requests.ts";
import { upsertMember } from "./team.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceMarkCustomerHasJob,
  workspaceWritesSettled,
} from "./workspace/store.ts";

type Row = Record<string, unknown>;

type QueryCall = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  filters: Array<[string, string]>;
  payload: unknown;
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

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

function matches(row: Row, filters: Array<[string, string]>) {
  return filters.every(([column, value]) => {
    if (column === "version") return String(row.version ?? 1) === value;
    return String(row[column] ?? "") === value;
  });
}

function createShop() {
  const calls: QueryCall[] = [];
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: "org-review",
        company_name: "Chen HVAC",
        customer_type: "commercial",
        first_name: "Li",
        last_name: "Chen",
        phone: "555-0100",
        email: "li@chen.test",
        has_job: false,
        unpaid_cents: 0,
        version: 1,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    sites: [],
    customer_notes: [],
    customer_staff: [],
    jobs: [
      {
        id: "job-1",
        organization_id: "org-review",
        kind: "job",
        title: "Tune-up",
        customer_id: "cus-1",
        date: "2026-12-22",
        status: "scheduled",
        version: 1,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    job_staff: [],
    quotes: [
      {
        id: "quo-1",
        organization_id: "org-review",
        number: 1040,
        customer_id: "cus-1",
        site_id: "",
        status: "draft",
        title: "Spring service",
        version: 1,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    quote_staff: [],
    requests: [
      {
        id: "req-1",
        organization_id: "org-review",
        customer_id: "cus-1",
        site_id: "",
        title: "No heat",
        details: "",
        lifecycle: "open",
        version: 1,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    team_members: [
      {
        id: "mem-1",
        organization_id: "org-review",
        full_name: "Alex Tech",
        title: "Tech",
        email: "alex@shop.test",
        phone: "",
        status: "active",
        role_id: "crew_standard",
        version: 1,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    crews: [],
    organizations: [
      {
        id: "org-review",
        name: "Review Shop",
        slug: "review-shop",
        settings: {
          businessName: "Review Shop",
          phone: "OLD",
          onboardingComplete: true,
        },
        seeded_at: "2026-12-01T00:00:00.000Z",
        version: 1,
      },
    ],
  };

  const controls = {
    failInsert: new Set<string>(),
    loseCustomerUpdate: false,
    settingsRefusal: "null" as "null" | "empty",
    failNextSettings: false,
  };

  function rowsFor(table: string) {
    if (table === "team_members_visible") return tables.team_members;
    if (table.endsWith("_no_prices")) return rowsFor(table.replace(/_no_prices$/, ""));
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function from(table: string) {
    const call: QueryCall = {
      table,
      action: "select",
      filters: [],
      payload: null,
    };
    let maybeSingle = false;
    let selected = false;
    const builder: Record<string, unknown> = {};
    builder.select = () => {
      selected = true;
      return builder;
    };
    builder.eq = (column: string, value: string | number) => {
      call.filters.push([column, String(value)]);
      return builder;
    };
    builder.in = () => builder;
    builder.gte = () => builder;
    builder.lte = () => builder;
    builder.or = () => builder;
    builder.order = () => builder;
    builder.limit = () => builder;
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
        return {
          data: maybeSingle
            ? { organization_id: "org-review", role: "owner" }
            : [{ organization_id: "org-review", role: "owner" }],
          error: null,
        };
      }
      const rows = rowsFor(table === "team_members_visible" ? "team_members" : table);
      if (call.action === "select") {
        const found = rows.filter((row) => matches(row, call.filters));
        if (maybeSingle) return { data: found[0] ? { ...found[0] } : null, error: null };
        return { data: found.map((row) => ({ ...row })), error: null };
      }
      if (call.action === "delete") {
        const keep = rows.filter((row) => !matches(row, call.filters));
        if (table === "team_members_visible") tables.team_members = keep;
        else tables[table] = keep;
        return { data: null, error: null };
      }
      if (call.action === "update") {
        const patch = call.payload as Row;
        let updated = rows.filter((row) => matches(row, call.filters));
        if (!updated.length && table.endsWith("_staff")) {
          const idFilter = call.filters.find(([column]) => column.endsWith("_id"));
          const created = {
            ...(idFilter ? { [idFilter[0]]: idFilter[1] } : {}),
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
        return {
          data: selected ? updated.map((row) => ({ ...row })) : null,
          error: null,
        };
      }
      if (call.action === "insert" && controls.failInsert.has(table)) {
        return { data: null, error: { message: "insert failed" } };
      }
      if (
        call.action === "update" &&
        table === "customers" &&
        controls.loseCustomerUpdate
      ) {
        controls.loseCustomerUpdate = false;
        const patch = call.payload as Row;
        const updated = rows.filter((row) => matches(row, call.filters));
        for (const row of updated) {
          Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
        }
        return { data: [], error: null };
      }
      const incoming = Array.isArray(call.payload)
        ? call.payload
        : [call.payload as Row];
      for (const row of incoming) {
        const stored = { version: 1, ...row };
        const index = rows.findIndex((item) => item.id === stored.id);
        if (index >= 0) rows[index] = { ...rows[index], ...stored };
        else rows.push(stored);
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
      if (name === "get_portal_organization") {
        return {
          data: { name: "Review Shop", slug: "review-shop", settings: {} },
          error: null,
        };
      }
      if (name === "get_my_portal_links") return { data: [], error: null };
      if (name === "save_organization_settings") {
        const org = tables.organizations[0]!;
        const patch = (args?.p_patch ?? {}) as Row;
        calls.push({
          table: "organizations",
          action: "update",
          filters: [["rpc", "save_organization_settings"]],
          payload: { patch, name: args?.p_name ?? null },
        });
        if (controls.failNextSettings) {
          controls.failNextSettings = false;
          return { data: null, error: { message: "settings save failed" } };
        }
        if (Number(args?.p_expected_version) !== Number(org.version ?? 1)) {
          if (controls.settingsRefusal === "empty") {
            return {
              data: {
                id: null,
                version: null,
                name: null,
                settings: null,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        }
        org.settings = { ...(org.settings as Row), ...patch };
        if (typeof args?.p_name === "string" && args.p_name) org.name = args.p_name;
        org.version = Number(org.version ?? 1) + 1;
        return {
          data: {
            id: org.id,
            version: org.version,
            name: org.name,
            settings: org.settings,
          },
          error: null,
        };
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

  return { client, calls, tables, controls };
}

async function openShop() {
  const shop = createShop();
  setWorkspaceClientForTests(shop.client as never);
  await ensureWorkspace({ force: true });
  await loadScreenData("/customers/cus-1");
  await loadScreenData("/team");
  await loadScreenData("/schedule");
  await loadScreenData("/quotes");
  await loadScreenData("/requests");
  await loadScreenData("/settings");
  return shop;
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("saves from an old copy", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
  });

  afterEach(async () => {
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("refuses a customer save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(loaded);
    shop.tables.customers[0]!.phone = "555-0199";
    shop.tables.customers[0]!.version = 2;
    upsertCustomer({ ...loaded, phone: "555-0111", updatedAt: new Date().toISOString() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0199");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
    assert.equal(
      getWorkspaceState().customers.find((row) => row.id === "cus-1")?.phone,
      "555-0199",
    );
  });

  it("refuses a team save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().members.find((row) => row.id === "mem-1");
    assert.ok(loaded);
    shop.tables.team_members[0]!.title = "Lead";
    shop.tables.team_members[0]!.version = 2;
    upsertMember({ ...loaded, title: "Helper" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Lead");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a job save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1");
    assert.ok(loaded);
    shop.tables.jobs[0]!.title = "Office edit";
    shop.tables.jobs[0]!.version = 2;
    upsertJob({ ...loaded, title: "Old copy" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Office edit");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a quote save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().quotes.find((row) => row.id === "quo-1");
    assert.ok(loaded);
    shop.tables.quotes[0]!.title = "Office quote";
    shop.tables.quotes[0]!.version = 2;
    upsertQuote({ ...loaded, title: "Old quote" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes[0]!.title, "Office quote");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a request save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().requests.find((row) => row.id === "req-1");
    assert.ok(loaded);
    shop.tables.requests[0]!.title = "Office request";
    shop.tables.requests[0]!.version = 2;
    upsertRequest({ ...loaded, title: "Old request" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.requests[0]!.title, "Office request");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a settings save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const org = shop.tables.organizations[0]!;
    org.settings = { ...(org.settings as Row), phone: "OTHER" };
    org.version = 2;
    saveSettings({ phone: "MINE" });
    await workspaceWritesSettled();
    assert.equal((org.settings as Row).phone, "OTHER");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("sends only the settings fields that changed", async () => {
    const shop = await openShop();
    saveSettings({ phone: "NEW" });
    await workspaceWritesSettled();
    const save = shop.calls.find(
      (call) =>
        call.table === "organizations" &&
        call.filters.some(([column]) => column === "rpc"),
    );
    assert.ok(save);
    const payload = save.payload as { patch: Row; name: string | null };
    assert.equal(payload.patch.phone, "NEW");
    assert.equal(payload.name, null);
    assert.equal("businessName" in payload.patch, false);
    assert.equal((shop.tables.organizations[0]!.settings as Row).businessName, "Review Shop");
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "NEW");
  });

  it("adding a job updates only the customer's has_job", async () => {
    const shop = await openShop();
    shop.tables.jobs = [];
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(customer);
    // Loading the existing job marks the customer active in memory only.
    customer.hasJob = false;
    const before = { ...shop.tables.customers[0]! };
    upsertJob(
      emptyJob({
        title: "New visit",
        customerId: "cus-1",
        date: "2026-12-23",
      }),
    );
    await workspaceWritesSettled();
    const customerUpdates = shop.calls.filter(
      (call) => call.table === "customers" && call.action === "update",
    );
    assert.equal(customerUpdates.length, 1);
    assert.deepEqual(customerUpdates[0]!.payload, { has_job: true });
    assert.equal(shop.tables.customers[0]!.has_job, true);
    assert.equal(shop.tables.customers[0]!.phone, before.phone);
    assert.equal(shop.tables.customers[0]!.company_name, before.company_name);

    const latest = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(latest);
    upsertCustomer({
      ...latest,
      phone: "555-0144",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0144");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("says a deleted customer was deleted and does not recreate it", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(loaded);
    shop.tables.customers = [];
    upsertCustomer({
      ...loaded,
      phone: "555-0111",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers.length, 0);
    assert.match(getWorkspaceState().saveNotice ?? "", /was deleted/);
    assert.equal(
      getWorkspaceState().customers.some((row) => row.id === "cus-1"),
      false,
    );
  });

  it("refuses a settings save when the reply has no id or version", async () => {
    const shop = await openShop();
    const org = shop.tables.organizations[0]!;
    shop.controls.settingsRefusal = "empty";
    org.settings = { ...(org.settings as Row), phone: "OTHER" };
    org.version = 2;
    saveSettings({ phone: "MINE" });
    await workspaceWritesSettled();
    assert.equal((org.settings as Row).phone, "OTHER");
    assert.equal(getWorkspaceState().settings.phone, "OTHER");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else|permission/);
  });

  it("does not treat an old customer copy as current after a side write", async () => {
    const shop = await openShop();
    shop.tables.jobs = [];
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(customer);
    customer.hasJob = false;
    shop.tables.customers[0]!.phone = "555-0199";
    shop.tables.customers[0]!.version = 2;
    workspaceMarkCustomerHasJob("cus-1");
    await workspaceWritesSettled();
    const local = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(local);
    assert.equal(
      local.phone === customer.phone && local.version === shop.tables.customers[0]!.version,
      false,
    );
    if (local.phone !== "555-0199") {
      upsertCustomer({
        ...local,
        phone: "555-0111",
        updatedAt: new Date().toISOString(),
      });
      await workspaceWritesSettled();
    }
    assert.equal(shop.tables.customers[0]!.phone, "555-0199");
  });

  it("inserts a record again when its first save never landed", async () => {
    const shop = await openShop();
    shop.controls.failInsert.add("customers");
    const customer = emptyCustomer();
    customer.id = "cus-new";
    customer.companyName = "New Shop";
    customer.phone = "555-0102";
    upsertCustomer(customer);
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.some((row) => row.id === "cus-new"),
      false,
    );
    assert.equal(
      getWorkspaceState().customers.some((row) => row.id === "cus-new"),
      true,
    );
    assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /was deleted/);

    shop.controls.failInsert.delete("customers");
    const held = getWorkspaceState().customers.find((row) => row.id === "cus-new");
    assert.ok(held);
    upsertCustomer({ ...held, phone: "555-0103" });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.find((row) => row.id === "cus-new")?.phone,
      "555-0103",
    );

    shop.controls.failInsert.add("customers");
    const waiting = emptyCustomer();
    waiting.id = "cus-job";
    waiting.companyName = "Job First";
    upsertCustomer(waiting);
    await workspaceWritesSettled();
    shop.controls.failInsert.delete("customers");
    upsertJob(
      emptyJob({
        title: "First visit",
        customerId: "cus-job",
        date: "2026-12-24",
      }),
    );
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.some((row) => row.id === "cus-job"),
      true,
    );
    assert.equal(
      shop.tables.jobs.some((row) => row.customer_id === "cus-job"),
      true,
    );

    shop.controls.failInsert.add("quotes");
    upsertQuote({
      ...getWorkspaceState().quotes[0]!,
      id: "quo-new",
      title: "New quote",
    });
    await workspaceWritesSettled();
    shop.controls.failInsert.delete("quotes");
    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-new");
    assert.ok(quote);
    upsertQuote({ ...quote, title: "Saved quote" });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.quotes.find((row) => row.id === "quo-new")?.title,
      "Saved quote",
    );
  });

  it("resends a settings change that did not save", async () => {
    const shop = await openShop();
    shop.controls.failNextSettings = true;
    saveSettings({ phone: "FAILED" });
    await workspaceWritesSettled();
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "OLD");
    saveSettings({ timezone: "America/Chicago" });
    await workspaceWritesSettled();
    const saves = shop.calls.filter(
      (call) =>
        call.table === "organizations" &&
        call.filters.some(([column]) => column === "rpc"),
    );
    const last = saves.at(-1)?.payload as { patch: Row };
    assert.equal(last.patch.phone, "FAILED");
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "FAILED");
  });

  it("keeps a save whose reply was lost, and a QuickBooks link does not block the next edit", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(loaded);
    shop.controls.loseCustomerUpdate = true;
    upsertCustomer({
      ...loaded,
      phone: "555-0122",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0122");
    assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /changed by someone else/);

    const afterLost = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(afterLost);
    upsertCustomer({
      ...afterLost,
      phone: "555-0133",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0133");

    const current = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(current);
    shop.tables.customers[0]!.qbo_customer_id = "qb-9";
    shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version ?? 1) + 1;
    upsertCustomer({
      ...current,
      phone: "555-0144",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0144");
    assert.equal(shop.tables.customers[0]!.qbo_customer_id, "qb-9");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("keeps a tech visit on screen when the server copy moved", async () => {
    const shop = await openShop();
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1");
    assert.ok(loaded);
    shop.tables.jobs[0]!.title = "Office edit";
    shop.tables.jobs[0]!.version = 2;
    upsertJob({ ...loaded, title: "Tech notes" });
    await workspaceWritesSettled();
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.title,
      "Tech notes",
    );
    assert.equal(shop.tables.jobs[0]!.title, "Office edit");
    assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /wasn't saved|was deleted/);
  });
});
