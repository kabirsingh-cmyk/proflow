import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
const mountedRoots: Array<{ unmount: () => void }> = [];

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/customers/import" });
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
  (globalThis as { __jobsflowTestNav?: unknown }).__jobsflowTestNav = {
    pathname: "/customers/import",
    search: "",
    params: {},
  };
}

function matches(row: Row, filters: Array<[string, string]>) {
  return filters.every(([column, value]) => String(row[column] ?? "") === value);
}

function createShop() {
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
    customer_staff: [
      {
        customer_id: "cus-1",
        organization_id: "org-review",
        tags: [],
        custom_field_values: {},
        profile: {},
        version: 1,
      },
    ],
    site_staff: [],
    jobs: [],
    quotes: [],
    requests: [],
    team_members: [],
    crews: [],
    organizations: [
      {
        id: "org-review",
        name: "Review Shop",
        slug: "review-shop",
        settings: { businessName: "Review Shop", onboardingComplete: true },
        seeded_at: "2026-12-01T00:00:00.000Z",
        version: 1,
      },
    ],
  };

  function rowsFor(table: string) {
    if (table === "team_members_visible") return tables.team_members;
    if (table.endsWith("_no_prices")) return rowsFor(table.replace(/_no_prices$/, ""));
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function from(table: string) {
    const filters: Array<[string, string]> = [];
    let action: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: unknown = null;
    let maybeSingle = false;
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = (column: string, value: string | number) => {
      filters.push([column, String(value)]);
      return builder;
    };
    builder.in = () => builder;
    builder.gte = () => builder;
    builder.lte = () => builder;
    builder.or = () => builder;
    builder.order = () => builder;
    builder.limit = () => builder;
    builder.delete = () => {
      action = "delete";
      return builder;
    };
    builder.update = (next: Row) => {
      action = "update";
      payload = next;
      return builder;
    };
    builder.upsert = (next: Row | Row[]) => {
      action = "upsert";
      payload = next;
      return builder;
    };
    builder.insert = (next: Row | Row[]) => {
      action = "insert";
      payload = next;
      return builder;
    };
    const execute = () => {
      if (table === "organization_members") {
        return {
          data: maybeSingle
            ? { organization_id: "org-review", role: "owner" }
            : [{ organization_id: "org-review", role: "owner" }],
          error: null,
        };
      }
      const rows = rowsFor(table === "team_members_visible" ? "team_members" : table);
      if (action === "select") {
        const found = rows.filter((row) => matches(row, filters));
        if (maybeSingle) return { data: found[0] ?? null, error: null };
        return { data: found, error: null };
      }
      if (action === "delete") {
        const keep = rows.filter((row) => !matches(row, filters));
        tables[table] = keep;
        return { data: null, error: null };
      }
      if (action === "insert") {
        const incomingRows = Array.isArray(payload) ? payload : [payload as Row];
        for (const row of incomingRows) rows.push({ version: 1, ...row });
        return { data: incomingRows, error: null };
      }
      if (action === "update") {
        const patch = payload as Row;
        const updated = rows.filter((row) => matches(row, filters));
        for (const row of updated) Object.assign(row, patch);
        return { data: updated, error: null };
      }
      const incoming = Array.isArray(payload) ? payload : [payload as Row];
      for (const row of incoming) {
        const index = rows.findIndex((item) => item.id === row.id);
        if (index >= 0) rows[index] = { ...rows[index], ...row };
        else rows.push({ version: 1, ...row });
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

  return {
    tables,
    client: {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              user: { id: "user-review", email: "office@review.test", user_metadata: {} },
            },
          },
          error: null,
        }),
      },
      rpc: async (name: string) => {
        if (name === "god_active_support_session") return { data: [], error: null };
        if (name === "org_quickbooks_connected") return { data: false, error: null };
        return { data: null, error: null };
      },
      from,
      channel: () => {
        const channel = { on: () => channel, subscribe: () => channel };
        return channel;
      },
      removeChannel: async () => undefined,
    },
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check: () => boolean, label: string, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (check()) return;
    await sleep(20);
  }
  assert.fail(label);
}

async function renderImport() {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { CustomerImport } = await import("../components/customers/CustomerImport.tsx");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push(root);
  root.render(React.createElement(CustomerImport));
  await waitFor(() => Boolean(host.querySelector("input[type=file]")), "import form missing");
  return host;
}

async function uploadCsv(host: HTMLElement, csv: string) {
  const input = host.querySelector("input[type=file]") as HTMLInputElement | null;
  assert.ok(input);
  const file = new File([csv], "customers.csv", { type: "text/csv" });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(
    () => Boolean(host.querySelector(".import-table tbody tr")),
    "review table missing",
  );
}

function reviewRows(host: HTMLElement) {
  return [...host.querySelectorAll(".import-table tbody tr")];
}

function rowCheckbox(row: Element) {
  return row.querySelector("input[type=checkbox]") as HTMLInputElement | null;
}

function importButton(host: HTMLElement) {
  return [...host.querySelectorAll("button")].find((button) =>
    /Import \d+ customers/.test(button.textContent ?? ""),
  ) as HTMLButtonElement | undefined;
}

const FILE = `company,type,first_name,last_name,phone,email,address,city,state,zip
,residential,Ada,West,(415) 555-0101,ada@west.test,1 Oak,Bend,OR,97701
,residential,Bo,East,(415) 555-0102,bo@east.test,2 Oak,Bend,OR,97701
,residential,No Contact,,,,3 Oak,Bend,OR,97701
`;

describe("customer import review", () => {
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

  after(() => {
    setImmediate(() => process.exit(process.exitCode ?? 0));
  });

  it("starts every row with a phone or email unticked the second time the same file is imported", async () => {
    const shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/customers/import");
    const host = await renderImport();
    await uploadCsv(host, FILE);
    const first = reviewRows(host);
    assert.equal(first.length, 3);
    assert.equal(first.every((row) => rowCheckbox(row)?.checked === true), true);
    const firstButton = importButton(host);
    assert.ok(firstButton);
    assert.equal(firstButton.textContent, "Import 3 customers");
    firstButton.click();
    await workspaceWritesSettled();
    await waitFor(
      () =>
        getWorkspaceState().customers.some((customer) => customer.email === "ada@west.test"),
      "first import did not finish",
    );
    await loadScreenData("/customers/import");
    await uploadCsv(host, FILE);
    await waitFor(
      () => reviewRows(host).some((row) => (row.textContent ?? "").includes("Already a customer")),
      "second import did not flag existing contacts",
    );
    const second = reviewRows(host);
    const ada = second.find((row) => (row.textContent ?? "").includes("ada@west.test"));
    const bo = second.find((row) => (row.textContent ?? "").includes("bo@east.test"));
    const blank = second.find((row) => (row.textContent ?? "").includes("No Contact"));
    assert.ok(ada && bo && blank);
    assert.equal(rowCheckbox(ada)?.checked, false);
    assert.equal(rowCheckbox(bo)?.checked, false);
    assert.match(ada.textContent ?? "", /Already a customer/);
    assert.match(bo.textContent ?? "", /Already a customer/);
    assert.equal(rowCheckbox(blank)?.checked, true);
    await waitFor(() => Boolean(importButton(host)), "second import button missing");
    const secondButton = importButton(host);
    assert.ok(secondButton);
    assert.equal(secondButton.disabled, false);
    assert.equal(secondButton.textContent, "Import 1 customers");
  });

  it("flags only the second of two rows in one file that share a phone", async () => {
    const shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/customers/import");
    const host = await renderImport();
    await uploadCsv(
      host,
      `company,type,first_name,last_name,phone,email,address,city,state,zip
,residential,First,Row,(415) 555-0199,first@row.test,1 Oak,Bend,OR,97701
,residential,Second,Row,(415) 555-0199,second@row.test,2 Oak,Bend,OR,97701
`,
    );
    const rows = reviewRows(host);
    assert.equal(rows.length, 2);
    assert.equal(rowCheckbox(rows[0]!)?.checked, true);
    assert.doesNotMatch(rows[0]!.textContent ?? "", /Repeated in this file|Already a customer/);
    assert.equal(rowCheckbox(rows[1]!)?.checked, false);
    assert.match(rows[1]!.textContent ?? "", /Repeated in this file/);
    const button = importButton(host);
    assert.ok(button);
    assert.equal(button.textContent, "Import 1 customers");
  });

  it("imports a flagged row after the user ticks it", async () => {
    const shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/customers/import");
    const host = await renderImport();
    await uploadCsv(
      host,
      `company,type,first_name,last_name,phone,email,address,city,state,zip
Chen HVAC,commercial,Li,Chen,(555) 555-0100,li@chen.test,10 Main,Salem,OR,97301
,residential,New,Person,(415) 555-0188,new@person.test,4 Pine,Bend,OR,97701
`,
    );
    const rows = reviewRows(host);
    const flagged = rows.find((row) => (row.textContent ?? "").includes("Already a customer"));
    assert.ok(flagged);
    assert.equal(rowCheckbox(flagged)?.checked, false);
    const box = rowCheckbox(flagged)!;
    box.click();
    await waitFor(() => box.checked === true, "flagged row did not stay ticked");
    const button = importButton(host);
    assert.ok(button);
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, "Import 2 customers");
    const before = shop.tables.customers.length;
    button.click();
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers.length, before + 2);
    assert.equal(
      getWorkspaceState().customers.some((row) => row.email === "new@person.test"),
      true,
    );
    assert.equal(
      shop.tables.customers.filter((row) => row.email === "li@chen.test").length,
      2,
    );
  });
});
