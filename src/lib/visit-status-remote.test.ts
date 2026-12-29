import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { createOrOpenInvoiceForJob } from "./invoices.ts";
import { clearNotifySentLog } from "./notify/sent-log.ts";
import { getJob, markEnRoute, todayIsoDate } from "./schedule.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
let ORG = "";
let shopCount = 0;
const today = todayIsoDate();
const browser = (globalThis as unknown as { window: Window & { happyDOM: { close: () => Promise<void> } } }).window;
const scope = globalThis as typeof globalThis & Record<string, unknown>;
let sentWhile: unknown[] = [];

function installBrowser() {
  for (const key of ["Event", "CustomEvent", "HTMLElement", "HTMLInputElement", "Node"] as const) {
    scope[key] = browser[key];
  }
  scope.requestAnimationFrame = (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.__jobsflowTestNavPushes = [];
  browser.alert = () => undefined;
  browser.confirm = () => true;
}

function createShop() {
  const tables: Record<string, Row[]> = {
    customers: [
      { id: "cus-1", organization_id: ORG, company_name: "Chen HVAC", customer_type: "commercial", email: "li@chen.test", version: 1 },
    ],
    jobs: [
      {
        id: "job-1", organization_id: ORG, kind: "job", title: "No cooling", customer_id: "cus-1",
        date: today, status: "scheduled", price_book_lines: [], charges: [], price_cents: 30000,
        billing_type: "flat_rate", version: 1,
      },
    ],
  };
  const controls = {
    deleteJob: "ok" as "ok" | "records" | "nothing",
    failJobSave: false,
    holdJobSave: null as Promise<void> | null,
  };
  const rowsOf = (table: string) => (tables[table.replace(/_no_prices$/, "")] ??= []);

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let patch: Row | null = null;
    let remove = false;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["select", "gte", "lte", "or", "neq", "is", "not", "range", "order", "limit", "like"]) {
      builder[name] = chain;
    }
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) =>
        column === "version" ? String(row.version ?? 1) === String(value) : String(row[column] ?? "") === String(value),
      );
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = builder.upsert;
    builder.update = (payload: Row) => ((patch = payload), builder);
    builder.delete = () => ((remove = true), builder);
    const execute = async () => {
      if (write) {
        for (const row of [write].flat()) rowsOf(table).push({ ...row });
        return { data: null, error: null };
      }
      if (table === "organization_members") return { data: { organization_id: ORG, role: "owner" }, error: null };
      if (table.startsWith("organizations")) {
        return {
          data: {
            id: ORG, name: "Review Shop", slug: "review-shop",
            settings: { businessName: "Review Shop", onboardingComplete: true, proflowSendsCustomerMessages: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      if (table === "jobs" && patch) {
        if (controls.holdJobSave) await controls.holdJobSave;
        if (controls.failJobSave) return { data: null, error: { message: "save failed" } };
      }
      const found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
      if (remove) {
        if (table === "jobs" && controls.deleteJob === "records") {
          return { data: null, error: { message: "job_has_records" } };
        }
        if (table === "jobs" && controls.deleteJob === "nothing") return { data: [], error: null };
        tables[table] = rowsOf(table).filter((row) => !found.includes(row));
        return { data: found.map((row) => ({ id: row.id })), error: null };
      }
      if (patch && !found.length && table.endsWith("_staff")) found.push({});
      if (patch) for (const row of found) Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
      if (single) return { data: found[0] ? { ...found[0] } : null, error: null };
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    builder.maybeSingle = async () => ((single = true), execute());
    builder.single = builder.maybeSingle;
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      execute().then(resolve, reject);
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "user-review", email: "office@review.test", user_metadata: {} } } },
        error: null,
      }),
    },
    rpc: async (name: string, args: Row) => {
      if (name === "create_invoice") {
        const invoice = { ...(args.p_invoice as Row), organization_id: ORG, number: 101, version: 1 };
        rowsOf("invoices").push(invoice);
        return { data: { invoice, created: true }, error: null };
      }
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
  };
  return { tables, controls, client };
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));
async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

after(() => {
  void browser.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("visit status updates in a signed-in shop", () => {
  let shop: ReturnType<typeof createShop>;
  let root: { unmount: () => void } | null = null;

  async function open(path = "/schedule") {
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData(path);
  }

  async function deleteFromJobPage() {
    await open("/jobs/job-1");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const mounted = createRoot(host);
    root = mounted;
    mounted.render(React.createElement(JobDetail, { jobId: "job-1" }));
    const button = (text: string) =>
      [...host.querySelectorAll("button")].find((row) => row.textContent?.includes(text));
    await until(() => Boolean(host.querySelector(".visit-more-btn")), "job page did not open");
    (host.querySelector(".visit-more-btn") as HTMLButtonElement).click();
    await until(() => Boolean(button("Delete job")), "no Delete job");
    button("Delete job")!.click();
    await pause();
    await workspaceWritesSettled();
    await pause();
    return host;
  }

  beforeEach(() => {
    installBrowser();
    ORG = `org-remote-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    clearNotifySentLog();
    sentWhile = [];
    shop = createShop();
    scope.fetch = async (url: unknown) => {
      let body: Record<string, unknown> = { pastDue: false, readOnly: false };
      if (String(url).startsWith("/api/notify/")) {
        sentWhile.push(shop.tables.jobs[0].status);
        body = { ok: true, provider: "resend" };
      }
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    };
  });

  afterEach(async () => {
    root?.unmount();
    root = null;
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    browser.localStorage.clear();
    browser.sessionStorage.clear();
    document.body.innerHTML = "";
  });

  it("c) sends on my way only after the status has saved", async () => {
    await open();
    let release = () => {};
    shop.controls.holdJobSave = new Promise((resolve) => (release = resolve));
    let done = false;
    markEnRoute("job-1", () => (done = true));
    await pause();
    release();
    await until(() => done, "on my way did not finish");
    assert.deepEqual(sentWhile, ["en_route"]);
  });

  it("c) does not send on my way when the status fails to save", async () => {
    await open();
    shop.controls.failJobSave = true;
    let result: { ok: boolean } | null | undefined;
    markEnRoute("job-1", (next) => (result = next));
    await until(() => result !== undefined, "on my way did not finish");
    assert.deepEqual(sentWhile, []);
    assert.equal(result?.ok, false);
  });

  it("e) keeps a job the database refuses to delete and says why", async () => {
    shop.controls.deleteJob = "records";
    const host = await deleteFromJobPage();
    assert.ok(getJob("job-1"));
    assert.match(getWorkspaceState().saveNotice ?? "", /cancel it instead/);
    assert.ok(host.querySelector(".visit-more-btn"));
    assert.deepEqual(scope.__jobsflowTestNavPushes, []);
  });

  it("e) keeps a job on screen when the server deletes nothing", async () => {
    shop.controls.deleteJob = "nothing";
    const host = await deleteFromJobPage();
    assert.ok(getJob("job-1"));
    assert.match(getWorkspaceState().saveNotice ?? "", /wasn't deleted/);
    assert.ok(host.querySelector(".visit-more-btn"));
    assert.deepEqual(scope.__jobsflowTestNavPushes, []);
  });

  it("f) bills the fixed price when the change order isn't loaded yet", async () => {
    Object.assign(shop.tables.jobs[0], {
      status: "done",
      price_cents: 35500,
      price_book_lines: [
        {
          id: "pbl-co-co-1-s1", priceBookItemId: "", name: "Extra vent", description: "", quantity: 1,
          unitCents: 5000, itemType: "labor", changeOrderId: "co-1",
        },
      ],
    });
    shop.tables.quotes = [
      {
        id: "co-1", organization_id: ORG, kind: "change_order", job_id: "job-1", customer_id: "cus-1",
        status: "accepted", change_order_number: 1, tax_rate_bps: 1000, number: 2000,
        services: [{ id: "s1", name: "Extra vent", description: "", quantity: 1, unitCents: 5000, itemType: "labor" }],
      },
    ];
    await open();
    assert.equal(getWorkspaceState().quotes.length, 0);
    const result = await createOrOpenInvoiceForJob("job-1");
    assert.ok(result.ok);
    const amounts = result.invoice.lineItems.filter((line) => !line.heading).map((line) => line.unitCents);
    assert.deepEqual(amounts.sort((a, b) => a - b), [5000, 30000]);
  });
});
