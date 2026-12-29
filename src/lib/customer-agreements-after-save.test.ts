import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";

mock.module("next/navigation", {
  namedExports: { useRouter: () => ({ push() {}, replace() {} }) },
});
import { Window } from "happy-dom";
import {
  emptyCustomer,
  getCustomersSnapshot,
  subscribeCustomers,
  upsertCustomer,
} from "./customers.ts";
import { addDaysIso, emptyJob, todayIsoDate, type Job } from "./schedule.ts";
import {
  agreementToRow,
  customerStaffToRow,
  customerToRow,
  jobToRow,
} from "./workspace/mappers.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  retryFailedSaves,
  setWorkspaceClientForTests,
  workspaceDeleteCustomer,
  workspaceMarkCustomerHasJob,
  workspaceWritesSettled,
} from "./workspace/store.ts";

type Row = Record<string, unknown>;

const ORG = "org-agreements";
const CUSTOMER = "cus-1";
const SERIES = "visit-1";
const STAMP = "2027-01-01T00:00:00.000Z";

let browser: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;

function installDom() {
  browser = new Window({ url: `http://localhost/customers/${CUSTOMER}` });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "FormData",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "Node",
  ] as const) {
    scope[key] = browser[key];
  }
  scope.window = browser;
  scope.self = browser;
  browser.confirm = () => true;
  Object.defineProperty(browser.navigator, "onLine", { configurable: true, value: true });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browser.navigator,
  });
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

function visit(id: string, date: string, patch: Partial<Job> = {}): Row {
  return {
    ...jobToRow(
      emptyJob({
        id,
        title: "Filter change",
        customerId: CUSTOMER,
        date,
        startTime: "09:00",
        recurrence: "weekly",
        seriesId: SERIES,
        visitBillingMode: "per_visit",
        ...patch,
      }),
      ORG,
    ),
    version: 1,
  };
}

/** A fake Supabase client that keeps rows and bumps their versions like Postgres. */
function createShop(agreementEnd: string) {
  const today = todayIsoDate();
  const customer = {
    ...emptyCustomer(),
    id: CUSTOMER,
    companyName: "Chen HVAC",
    firstName: "Li",
    lastName: "Chen",
    email: "li@chen.test",
    createdAt: STAMP,
    updatedAt: STAMP,
  };
  const start = addDaysIso(today, -60);
  const tables: Record<string, Row[]> = {
    organizations: [
      {
        id: ORG,
        name: "Agreement Shop",
        slug: "agreement-shop",
        settings: { businessName: "Agreement Shop", onboardingComplete: true },
        seeded_at: STAMP,
        version: 1,
      },
    ],
    customers: [{ ...customerToRow(customer, ORG), has_job: false, version: 1 }],
    customer_staff: [{ ...customerStaffToRow(customer, ORG), version: 1 }],
    customer_notes: [
      {
        id: "note-1",
        organization_id: ORG,
        customer_id: CUSTOMER,
        body: "Gate code 12",
        scope: "customer",
        created_at: STAMP,
        version: 1,
      },
    ],
    service_agreements: [
      agreementToRow(
        {
          id: "agr-1",
          customerId: CUSTOMER,
          name: "Filter plan",
          siteId: null,
          startDate: start,
          termStartDate: start,
          endDate: agreementEnd,
          visitAllowance: 12,
          status: "active",
          seriesId: SERIES,
          renewedAt: null,
          endedAt: null,
          createdAt: STAMP,
          updatedAt: STAMP,
        },
        ORG,
      ),
    ],
    jobs: [
      visit(SERIES, addDaysIso(today, -7), { status: "done" }),
      visit("visit-2", today),
      visit("visit-3", addDaysIso(today, 7)),
    ],
  };
  const controls = { refuseCustomerDelete: false, failCustomerUpdateOnce: false };

  function from(table: string) {
    let action = "select";
    let payload: Row | Row[] = {};
    let single = false;
    const filters: Array<(row: Row) => boolean> = [];
    const ids: Row = {};
    const execute = () => {
      if (table === "organization_members") {
        const member = { organization_id: ORG, role: "owner" };
        return { data: single ? member : [member], error: null };
      }
      const rows = (tables[table] ??= []);
      const found = rows.filter((row) => filters.every((keep) => keep(row)));
      if (action === "select") {
        const data = structuredClone(found);
        return { data: single ? (data[0] ?? null) : data, error: null };
      }
      if (action === "delete") {
        if (table === "customers" && controls.refuseCustomerDelete) {
          return { data: null, error: { message: "customer_has_records" } };
        }
        tables[table] = rows.filter((row) => !found.includes(row));
        return { data: null, error: null };
      }
      if (action === "update") {
        if (table === "customers" && controls.failCustomerUpdateOnce) {
          controls.failCustomerUpdateOnce = false;
          return { data: null, error: { message: "connection failed" } };
        }
        if (!found.length && table.endsWith("_staff") && !("version" in ids)) {
          rows.push({ ...ids, organization_id: ORG, ...(payload as Row), version: 1 });
          return { data: [rows.at(-1)], error: null };
        }
        for (const row of found) {
          const version = Number(row.version ?? 1) + 1;
          Object.assign(row, structuredClone(payload), { version });
        }
        return { data: structuredClone(found), error: null };
      }
      for (const row of Array.isArray(payload) ? payload : [payload]) {
        const index = rows.findIndex((item) => item.id === row.id);
        if (index >= 0) rows[index] = { ...rows[index], ...structuredClone(row) };
        else rows.push({ version: 1, ...structuredClone(row) });
      }
      return { data: payload, error: null };
    };
    const builder: Record<string, unknown> = {};
    for (const name of ["select", "order", "limit", "gte", "lte", "or"]) {
      builder[name] = () => builder;
    }
    builder.eq = (column: string, value: unknown) => {
      ids[column] = value;
      filters.push(
        (row) => String(row[column] ?? (column === "version" ? 1 : "")) === String(value),
      );
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    for (const name of ["insert", "update", "delete", "upsert"]) {
      builder[name] = (next?: Row | Row[]) => {
        action = name;
        payload = next ?? {};
        return builder;
      };
    }
    builder.maybeSingle = async () => {
      single = true;
      return execute();
    };
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  setWorkspaceClientForTests({
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: { id: "user-1", email: "office@shop.test", user_metadata: {} },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string) => {
      if (name === "god_active_support_session" || name === "get_my_portal_links") {
        return { data: [], error: null };
      }
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      return { data: null, error: null };
    },
    from,
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  } as never);
  return { tables, controls };
}

function shown() {
  const customer = getWorkspaceState().customers.find((item) => item.id === CUSTOMER);
  assert.ok(customer, "customer in state");
  return customer;
}

async function openShop(agreementEnd = addDaysIso(todayIsoDate(), 30)) {
  const shop = createShop(agreementEnd);
  await ensureWorkspace({ force: true });
  await loadScreenData(`/customers/${CUSTOMER}`);
  assert.equal(shown().agreementsLoaded, true);
  assert.equal(shown().agreements?.length, 1);
  assert.equal(getWorkspaceState().jobs.length, 3);
  return shop;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

async function settle() {
  await pause();
  await workspaceWritesSettled();
  await pause();
}

async function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
    input,
    value,
  );
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await pause();
}

const roots: Array<{ unmount: () => void }> = [];

/** The real agreements panel, fed the customer from the store as the customer page does. */
async function openPanel() {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { CustomerAgreementsPanel } = await import(
    "../components/customers/CustomerAgreementsPanel.tsx"
  );
  const messages: string[] = [];
  const Page = () => {
    const { customers } = React.useSyncExternalStore(subscribeCustomers, getCustomersSnapshot);
    const customer = customers.find((item) => item.id === CUSTOMER)!;
    return React.createElement(CustomerAgreementsPanel, {
      customer,
      canEdit: true,
      onToast: (message: string) => messages.push(message),
    });
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(React.createElement(Page));
  await settle();
  const click = async (label: string) => {
    const button = [...host.querySelectorAll("button")].find(
      (item) => item.textContent === label,
    );
    assert.ok(button, `${label} button`);
    button.click();
    await settle();
  };
  return {
    messages,
    click,
    status: () => host.querySelector(".status-badge")?.textContent ?? "no agreement",
    async renew(endDate: string) {
      await click("Renew");
      const form = host.querySelector("form")!;
      await type(form.querySelector('input[type="date"]') as HTMLInputElement, endDate);
      messages.length = 0;
      await click("Save renewal");
      for (let turn = 0; turn < 100 && !messages.length; turn += 1) await pause();
      await settle();
    },
  };
}

function assertKept() {
  assert.deepEqual(
    (shown().agreements ?? []).map((item) => item.id),
    ["agr-1"],
  );
  assert.equal(shown().agreementsLoaded, true);
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("service agreements after a customer save", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T18:00:00Z") });
    installDom();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) root.unmount();
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browser?.happyDOM.close();
    browser = null;
    mock.timers.reset();
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("renews an agreement ended on the same page and puts its visits back", async () => {
    const today = todayIsoDate();
    const shop = await openShop();
    const panel = await openPanel();
    assert.equal(panel.status(), "Active");

    await panel.click("End agreement");
    assert.equal(shop.tables.service_agreements[0].status, "ended");
    assert.deepEqual(
      shop.tables.jobs.map((row) => row.status),
      ["done", "cancelled", "cancelled"],
    );
    assert.equal(panel.status(), "Ended");

    await panel.renew(addDaysIso(today, 7));
    assert.deepEqual(panel.messages, ["Agreement renewed"]);
    assert.equal(shop.tables.service_agreements[0].status, "active");
    assert.equal(panel.status(), "Active");
    assert.deepEqual(
      shop.tables.jobs.filter((row) => row.status === "scheduled").map((row) => row.date),
      [today, addDaysIso(today, 7)],
    );
    assertKept();
  });

  it("renews an agreement the page ended because it expired", async () => {
    const today = todayIsoDate();
    const shop = await openShop(addDaysIso(today, -1));
    const panel = await openPanel();
    assert.equal(shop.tables.service_agreements[0].status, "ended");
    assert.equal(panel.status(), "Ended");

    const end = addDaysIso(today, 14);
    await panel.renew(end);
    assert.deepEqual(panel.messages, ["Agreement renewed"]);
    assert.equal(shop.tables.service_agreements[0].status, "active");
    assert.equal(shop.tables.service_agreements[0].end_date, end);
    assert.equal(panel.status(), "Active");
    assertKept();
  });

  it("keeps the agreements on screen after the customer's name is edited", async () => {
    const shop = await openShop();
    const panel = await openPanel();
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { CustomerForm } = await import("../components/customers/CustomerForm.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    root.render(React.createElement(CustomerForm, { mode: "edit", initial: shown() }));
    await pause();
    const name = host.querySelector('input[placeholder="Ortiz Facilities Group"]');
    assert.ok(name, "company name field");
    await type(name as HTMLInputElement, "Chen Heating");
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    assert.equal(shop.tables.customers[0].company_name, "Chen Heating");
    assert.equal(shown().version, 2);
    assert.equal(panel.status(), "Active");
    assertKept();
  });

  describe("keeps the agreements when the saved copy is shown again", () => {
    it("after a refused save from an old copy", async () => {
      const shop = await openShop();
      Object.assign(shop.tables.customers[0], { company_name: "Theirs", version: 2 });
      upsertCustomer({ ...shown(), companyName: "Mine" });
      await workspaceWritesSettled();
      assert.equal(shown().companyName, "Theirs");
      assertKept();
    });

    it("after a refused note save from an old copy", async () => {
      const shop = await openShop();
      Object.assign(shop.tables.customer_notes[0], { body: "Theirs", version: 2 });
      const customer = shown();
      upsertCustomer({
        ...customer,
        notes: customer.notes.map((note) => ({ ...note, body: "Mine" })),
      });
      await workspaceWritesSettled();
      assert.equal(shown().notes[0].body, "Theirs");
      assertKept();
    });

    it("after a side write finds an old copy", async () => {
      const shop = await openShop();
      Object.assign(shop.tables.customers[0], { company_name: "Theirs", version: 2 });
      workspaceMarkCustomerHasJob(CUSTOMER);
      await workspaceWritesSettled();
      assert.equal(shown().companyName, "Theirs");
      assertKept();
    });

    it("after a refused delete", async () => {
      const shop = await openShop();
      shop.controls.refuseCustomerDelete = true;
      workspaceDeleteCustomer(CUSTOMER);
      await workspaceWritesSettled();
      assertKept();
    });

    it("after a failed save is retried", async () => {
      const shop = await openShop();
      shop.controls.failCustomerUpdateOnce = true;
      upsertCustomer({ ...shown(), companyName: "Chen Heating" });
      await workspaceWritesSettled();
      assert.equal(shop.tables.customers[0].company_name, "Chen HVAC");
      assertKept();
      retryFailedSaves();
      await workspaceWritesSettled();
      assert.equal(shop.tables.customers[0].company_name, "Chen Heating");
      assert.equal(shown().version, 2);
      assertKept();
    });
  });
});
