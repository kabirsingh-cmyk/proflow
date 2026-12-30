import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer, emptySite } from "./customers.ts";
import {
  createOrOpenInvoiceForJob,
  invoiceTotalCents,
} from "./invoices.ts";
import { deliverQuoteSend } from "./quote-send.ts";
import {
  convertQuoteToJob,
  emptyQuote,
  emptyService,
  getQuotesSnapshot,
  quoteTotalCents,
  upsertQuote,
} from "./quotes.ts";
import {
  closeVisitPartsNeeded,
  emptyJob,
  getJob,
  todayIsoDate,
  upsertJob,
} from "./schedule.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { createPartsRequest, getPartsRequestsSnapshot } from "./parts-requests.ts";
import { quoteToRow, siteToRow } from "./workspace/mappers.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

let ORG = "";
let shopCount = 0;
const browser = (
  globalThis as unknown as {
    window: Window & { happyDOM: { close: () => Promise<void> } };
  }
).window;
const scope = globalThis as typeof globalThis & Record<string, unknown>;
const roots: Array<{ unmount: () => void }> = [];

function installBrowser() {
  for (const key of [
    "Event",
    "CustomEvent",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "Node",
  ] as const) {
    scope[key] = browser[key];
  }
  scope.self = browser;
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  browser.alert = () => undefined;
  browser.confirm = () => true;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

async function render(element: unknown) {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(element as never);
  await pause();
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((row) =>
      row.textContent?.includes(text),
    );
  return { host, button };
}

const site = () => ({
  ...emptySite({ isPrimary: true }),
  id: "site-1",
  name: "Main office",
  line1: "1 Main St",
});

function createShop() {
  const quote = emptyQuote({
    id: "quo-1",
    number: 1101,
    customerId: "cus-1",
    siteId: "site-1",
    status: "accepted",
    title: "Condenser",
    taxRateBps: 0,
    services: [
      emptyService({
        id: "svc-1",
        name: "Condenser",
        quantity: 1,
        unitCents: 100000,
      }),
    ],
  });
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: ORG,
        company_name: "Chen HVAC",
        customer_type: "commercial",
        email: "li@chen.test",
        first_name: "Li",
        version: 1,
      },
    ],
    sites: [{ ...siteToRow(site(), "cus-1", ORG, 0), version: 1 }],
    quotes: [{ ...quoteToRow(quote, ORG), version: 1 }],
    quote_staff: [
      {
        quote_id: "quo-1",
        organization_id: ORG,
        private_notes: "",
        activity: [],
        version: 1,
      },
    ],
    jobs: [],
    job_staff: [],
  };
  const controls = {
    holdQuoteSave: null as Promise<void> | null,
    emailedTotals: [] as number[],
    emailCalls: 0,
    emailOk: true,
  };
  const rowsOf = (table: string) => (tables[table.replace(/_no_prices$/, "")] ??= []);
  const duplicate = (name: string) => ({
    data: null,
    error: {
      code: "23505",
      message: `duplicate key value violates unique constraint "${name}"`,
    },
  });

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let insert = false;
    let patch: Row | null = null;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["select", "gte", "lte", "or", "neq", "is", "not", "range", "like", "order", "limit"]) {
      builder[name] = chain;
    }
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) =>
        column === "version"
          ? String(row.version ?? 1) === String(value)
          : String(row[column] ?? "") === String(value),
      );
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = (payload: Row | Row[]) => ((write = payload), (insert = true), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = async () => {
      if (write) {
        for (const row of [write].flat()) {
          const rows = rowsOf(table);
          if (insert && (table === "jobs" || table === "quotes") && rows.some((item) => item.id === row.id)) {
            return duplicate(`${table}_pkey`);
          }
          rows.push({ version: 1, ...row });
          if (insert && table === "jobs") {
            rowsOf("job_staff").push({
              job_id: row.id,
              organization_id: ORG,
              internal_notes: "",
              version: 1,
            });
          }
        }
        return { data: null, error: null };
      }
      if (table === "organization_members") {
        return { data: { organization_id: ORG, role: "owner" }, error: null };
      }
      if (table.startsWith("organizations")) {
        return {
          data: {
            id: ORG,
            name: "Review Shop",
            slug: "review-shop",
            settings: { businessName: "Review Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
      if (patch) {
        if (table === "quotes" && controls.holdQuoteSave) await controls.holdQuoteSave;
        for (const row of found) Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
      }
      if (single) return { data: found[0] ? { ...found[0] } : null, error: null };
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    builder.maybeSingle = async () => ((single = true), execute());
    builder.single = builder.maybeSingle;
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => execute().then(resolve, reject);
    return builder;
  }

  const client = {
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
  };
  return { tables, controls, client, quote };
}

after(() => {
  void browser.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("sending and converting quotes", () => {
  let shop: ReturnType<typeof createShop>;

  beforeEach(() => {
    installBrowser();
    ORG = `org-send-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    shop = createShop();
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (url.includes("/api/notify/email")) {
        shop.controls.emailCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}")) as { entityId?: string };
        const saved = shop.tables.quotes.find((row) => row.id === body.entityId);
        const services = Array.isArray(saved?.services) ? saved.services : [];
        const subtotal = services.reduce((sum, line) => {
          const row = line as { quantity?: number; unitCents?: number };
          return sum + Number(row.quantity ?? 0) * Number(row.unitCents ?? 0);
        }, 0);
        const tax = Math.round((subtotal * Number(saved?.tax_rate_bps ?? 0)) / 10000);
        shop.controls.emailedTotals.push(subtotal + tax);
        if (!shop.controls.emailOk) {
          return json({ ok: false, provider: "resend", reason: "send failed" }, 502);
        }
        return json({ ok: true, provider: "resend" });
      }
      if (!url.includes("/rest/v1/")) return json({ pastDue: false, readOnly: false });
      return json([]);
    };
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) root.unmount();
    document.body.innerHTML = "";
    await workspaceWritesSettled().catch(() => undefined);
    resetWorkspace();
    setWorkspaceClientForTests(null);
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    browser.localStorage.clear();
    browser.sessionStorage.clear();
  });

  async function open(path: string) {
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData(path);
  }

  it("two devices converting gives one job and keeps changes already made", async () => {
    await open("/quotes/quo-1");
    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-1");
    assert.ok(quote);
    const first = convertQuoteToJob(quote);
    await workspaceWritesSettled();
    const saved = getJob(first.job.id);
    assert.ok(saved);
    upsertJob({ ...saved, internalNotes: "Gate code changed" });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.job_staff.find((row) => row.job_id === first.job.id)?.internal_notes,
      "Gate code changed",
    );

    // Second device still has the quote from before the first conversion saved.
    const stale = {
      ...quote,
      convertedJobId: null,
      version: quote.version,
    };
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/quotes/quo-1");
    setWorkspaceStateForTests({ jobs: [], quotes: [stale] });
    const second = convertQuoteToJob(stale);
    await workspaceWritesSettled();

    const jobIds = new Set(shop.tables.jobs.map((row) => row.id));
    assert.equal(jobIds.size, 1);
    assert.equal(second.job.id, first.job.id);
    assert.equal(
      shop.tables.job_staff.find((row) => row.job_id === first.job.id)?.internal_notes,
      "Gate code changed",
    );
  });

  it("a 0% tax quote for $1,000 converted at the default gives a $1,000 invoice after 3 hours on site", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    resetWorkspaceSessionForTests();
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      jobs: [],
      invoices: [],
      quotes: [],
      customers: [
        {
          ...emptyCustomer(),
          id: "cus-1",
          companyName: "Chen HVAC",
          laborRateCents: 15000,
          sites: [site()],
        },
      ],
      settings: { ...DEFAULT_SETTINGS, laborRateCents: 15000 },
    });
    const quote = emptyQuote({
      id: "quo-tax",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "Quoted work",
      taxRateBps: 0,
      services: [
        emptyService({
          id: "svc-tax",
          name: "Quoted work",
          quantity: 1,
          unitCents: 100000,
        }),
      ],
    });
    upsertQuote(quote);
    assert.equal(quoteTotalCents(quote), 100000);
    const { job } = convertQuoteToJob(quote);
    upsertJob({ ...getJob(job.id)!, onSiteAccumulatedMs: 3 * 3_600_000, status: "done" });
    const result = await createOrOpenInvoiceForJob(job.id);
    assert.equal(result.ok, true);
    assert.equal(invoiceTotalCents(result.invoice), 100000);
  });

  it("a price change followed at once by Send emails the new price", async () => {
    await open("/quotes/quo-1");
    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-1");
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(quote && customer);
    let release: () => void = () => undefined;
    shop.controls.holdQuoteSave = new Promise((resolve) => {
      release = resolve;
    });
    upsertQuote({
      ...quote,
      services: quote.services.map((service) => ({ ...service, unitCents: 125000 })),
    });
    const sending = deliverQuoteSend({
      quote: getQuotesSnapshot().quotes.find((row) => row.id === "quo-1")!,
      customer,
      channel: "email",
    });
    await pause();
    release();
    const result = await sending;
    await workspaceWritesSettled();
    assert.equal(result.ok, true);
    assert.deepEqual(shop.controls.emailedTotals, [125000]);
  });

  it("the parts button calls the email route, and a failed send leaves the quote a draft", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    resetWorkspaceSessionForTests();
    const jobId = "job-parts";
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      jobs: [],
      invoices: [],
      quotes: [],
      customers: [
        {
          ...emptyCustomer(),
          id: "cus-1",
          companyName: "Chen HVAC",
          email: "li@chen.test",
          sites: [site()],
        },
      ],
      settings: { ...DEFAULT_SETTINGS, proflowSendsCustomerMessages: true },
    });
    upsertJob(
      emptyJob({
        id: jobId,
        title: "No cooling",
        customerId: "cus-1",
        siteId: "site-1",
        date: todayIsoDate(),
        status: "paused",
      }),
    );
    const made = createPartsRequest({
      jobId,
      problemNotes: "Bad capacitor",
      lines: [{ itemId: null, freeTextName: "Capacitor", qty: 1 }],
    });
    assert.ok(made.ok && made.request?.quoteId);
    const quote = getQuotesSnapshot().quotes.find((row) => row.id === made.request!.quoteId);
    assert.ok(quote);
    upsertQuote({
      ...quote,
      status: "draft",
      services: [
        emptyService({ id: "svc-parts", name: "Capacitor", quantity: 1, unitCents: 8000 }),
      ],
    });
    closeVisitPartsNeeded(jobId);
    shop.controls.emailOk = false;

    const React = await import("react");
    const { PartsRequestPanel } = await import("../components/parts/PartsRequestPanel.tsx");
    const messages: string[] = [];
    const view = await render(
      React.createElement(PartsRequestPanel, {
        job: getJob(jobId)!,
        actorRole: "office",
        onFlash: (message: string) => messages.push(message),
      }),
    );
    await until(() => Boolean(view.button("Send quote")), "send quote button missing");
    view.button("Send quote")!.click();
    await until(() => shop.controls.emailCalls > 0 || messages.length > 0, "send did not finish");
    await pause();
    assert.equal(shop.controls.emailCalls, 1);
    assert.equal(
      getQuotesSnapshot().quotes.find((row) => row.id === quote.id)?.status,
      "draft",
    );
    assert.ok(messages.some((message) => /fail|could not|couldn't/i.test(message)));
    assert.equal(getPartsRequestsSnapshot().requests.length > 0, true);
  });
});
