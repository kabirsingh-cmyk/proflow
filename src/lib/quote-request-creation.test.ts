import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyAssessment, getAssessment } from "./assessments.ts";
import { confirmAssessmentQuoteProposal } from "./backoffice/assessment-quote.ts";
import { ensureBackofficeHydrated, ensurePendingProposal } from "./backoffice/store.ts";
import { emptyCustomer, emptySite } from "./customers.ts";
import { getFlowEventLog } from "./flow/log.ts";
import {
  createPartsRequest,
  draftQuoteForRequest,
  getPartsRequestsSnapshot,
  getPartsRequestsSyncError,
  markRequestFulfilledOnReturn,
} from "./parts-requests.ts";
import { createDraftQuote, emptyQuote } from "./quotes.ts";
import { emptyRequest } from "./requests.ts";
import { todayIsoDate } from "./schedule.ts";
import { quoteToRow, requestToRow, siteToRow } from "./workspace/mappers.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceSetCustomerUnpaidCents,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
let ORG = "";
let shopCount = 0;
const browser = (globalThis as unknown as { window: Window & { happyDOM: { close: () => Promise<void> } } }).window;
const scope = globalThis as typeof globalThis & Record<string, unknown>;
const roots: Array<{ unmount: () => void }> = [];

function installBrowser() {
  for (const key of ["Event", "CustomEvent", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "Node"] as const) {
    scope[key] = browser[key];
  }
  scope.self = browser;
  scope.requestAnimationFrame = (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.__jobsflowTestNavPushes = [];
  scope.__jobsflowTestNav = { pathname: "/", search: "" };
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
    [...host.querySelectorAll("button")].find((row) => row.textContent?.includes(text));
  return { host, button };
}

async function type(field: Element | null | undefined, value: string) {
  assert.ok(field, "field missing");
  const proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await pause();
}

function fieldLabelled(host: Element, label: string) {
  return [...host.querySelectorAll("label.field")]
    .find((row) => row.querySelector(".field-label")?.textContent === label)
    ?.querySelector("input, textarea");
}

function unmountAll() {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
}

after(() => {
  void browser.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

const site = () => ({ ...emptySite({ isPrimary: true }), id: "site-1", name: "Main office", line1: "1 Main St" });

function quoteRow(id: string, number: number): Row {
  return { ...quoteToRow(emptyQuote({ id, number, customerId: "cus-1", siteId: "site-1" }), ORG), version: 1 };
}

function createShop() {
  const tables: Record<string, Row[]> = {
    customers: [
      { id: "cus-1", organization_id: ORG, company_name: "Chen HVAC", customer_type: "commercial", email: "li@chen.test", version: 1 },
    ],
    sites: [{ ...siteToRow(site(), "cus-1", ORG, 0), version: 1 }],
    jobs: [
      {
        id: "job-1", organization_id: ORG, kind: "job", title: "No cooling", customer_id: "cus-1", site_id: "site-1",
        date: todayIsoDate(), status: "scheduled", price_book_lines: [], charges: [], price_cents: 30000,
        billing_type: "flat_rate", version: 1,
      },
    ],
    job_staff: [{ job_id: "job-1", organization_id: ORG, version: 1 }],
    requests: [
      { ...requestToRow(emptyRequest({ id: "req-1", customerId: "cus-1", siteId: "site-1", title: "Cooler alarm" }), ORG), version: 1 },
    ],
    quotes: [quoteRow("quo-old", 1040), quoteRow("quo-top", 1045)],
  };
  const controls = {
    otherTabInserts: 0,
    failQuoteInserts: false,
    failPartsWrites: 0,
    holdParts: null as Promise<void> | null,
    holdCustomer: null as Promise<void> | null,
    partsWrites: [] as Array<{ method: string; table: string; url: string; rows: Row[] }>,
  };
  const rowsOf = (table: string) => (tables[table.replace(/_no_prices$/, "")] ??= []);
  const duplicate = (name: string) => ({
    data: null,
    error: { code: "23505", message: `duplicate key value violates unique constraint "${name}"` },
  });

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let insert = false;
    let patch: Row | null = null;
    let order: { column: string; ascending: boolean } | null = null;
    let limit = Infinity;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["select", "gte", "lte", "or", "neq", "is", "not", "range", "like"]) builder[name] = chain;
    builder.order = (column: string, opts?: { ascending?: boolean }) => {
      order = { column, ascending: opts?.ascending ?? true };
      return builder;
    };
    builder.limit = (count: number) => ((limit = count), builder);
    if (table === "quotes") {
      builder.or = (expression: string) => {
        const options = expression.split(",").map((part) => part.split(".eq."));
        filters.push((row) => options.some(([column, value]) => row[column] === value));
        return builder;
      };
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
    builder.insert = (payload: Row | Row[]) => ((write = payload), (insert = true), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = async () => {
      if (write) {
        for (const row of [write].flat()) {
          const rows = rowsOf(table);
          if (insert && table === "quotes") {
            if (controls.failQuoteInserts) return { data: null, error: { code: "XX000", message: "save failed" } };
            if (controls.otherTabInserts > 0) {
              controls.otherTabInserts -= 1;
              rows.push({ ...row, id: `quo-other-${rows.length}`, version: 1 });
            }
            if (rows.some((item) => item.id === row.id)) return duplicate("quotes_pkey");
            if (rows.some((item) => item.number === row.number)) return duplicate("quotes_organization_id_number_key");
            rowsOf("quote_staff").push({ quote_id: row.id, organization_id: ORG, version: 1 });
          }
          rows.push({ version: 1, ...row });
        }
        return { data: null, error: null };
      }
      if (table === "organization_members") return { data: { organization_id: ORG, role: "owner" }, error: null };
      if (table.startsWith("organizations")) {
        return {
          data: {
            id: ORG, name: "Review Shop", slug: "review-shop",
            settings: { businessName: "Review Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      let found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
      if (patch) {
        if (table === "customers" && controls.holdCustomer) {
          await controls.holdCustomer;
          return { data: null, error: { code: "XX000", message: "save failed" } };
        }
        if (table === "quotes" && patch.number != null) {
          const number = patch.number;
          if (rowsOf(table).some((row) => row.number === number && !found.includes(row))) {
            return duplicate("quotes_organization_id_number_key");
          }
        }
        for (const row of found) Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
      } else if (order) {
        const { column, ascending } = order;
        found = [...found].sort((a, b) => {
          const [x, y] = [a[column] as number | string, b[column] as number | string];
          return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
        });
      }
      found = found.slice(0, limit);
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
  return { tables, controls, client };
}

describe("saving new quotes in a signed-in shop", () => {
  let shop: ReturnType<typeof createShop>;

  async function open(path: string) {
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData(path);
  }

  function assertSaved(id: unknown, number: number) {
    const saved = shop.tables.quotes.find((row) => row.id === id);
    assert.ok(saved, "the new quote was not saved");
    assert.equal(saved.number, number);
    const numbers = shop.tables.quotes.map((row) => row.number);
    assert.equal(new Set(numbers).size, numbers.length);
    const shown = getWorkspaceState().quotes.find((row) => row.id === id);
    assert.equal(shown?.number, number, "the screen does not show the saved number");
    assert.equal(getWorkspaceState().saveNotice, null);
    assert.equal(getWorkspaceState().error, null);
    return saved;
  }

  beforeEach(() => {
    installBrowser();
    ORG = `org-quotes-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    shop = createShop();
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      if (!url.includes("/rest/v1/")) return json({ pastDue: false, readOnly: false });
      const table = new URL(url).pathname.split("/rest/v1/")[1];
      const { controls } = shop;
      if (table.startsWith("parts_") && (init?.method === "POST" || init?.method === "PATCH")) {
        const sent = [JSON.parse(String(init.body)) as Row | Row[]].flat();
        controls.partsWrites.push({ method: init.method, table, url, rows: sent });
        if (controls.holdParts) await controls.holdParts;
        if (controls.failPartsWrites > 0) {
          controls.failPartsWrites -= 1;
          return new Response(JSON.stringify({ code: "XX000", message: "save failed" }), {
            status: 400,
            headers: { "content-type": "application/json" },
          });
        }
        const rows = (shop.tables[table] ??= []);
        if (init.method === "PATCH") {
          const params = new URL(url).searchParams;
          for (const row of rows) {
            const matches = ["id", "request_id", "organization_id"].every(
              (column) => !params.has(column) || params.get(column) === `eq.${row[column]}`,
            );
            if (matches) Object.assign(row, sent[0]);
          }
          return new Response(null, { status: 204 });
        }
        // A write without the quote link is slow, so a later write could overtake it.
        if (table === "parts_requests" && sent.some((row) => row.quote_id === null)) await pause();
        for (const row of sent) {
          const stored = rows.find((item) => item.id === row.id);
          if (stored) Object.assign(stored, row);
          else rows.push(row);
        }
        return new Response(null, { status: 201 });
      }
      if (table === "backoffice_proposals") {
        const rows = (shop.tables[table] ??= []);
        const accept = new Headers(init?.headers).get("accept") ?? "";
        const reply = (found: Row[]) => json(accept.includes("vnd.pgrst.object") ? found[0] : found);
        if (init?.method === "POST") {
          const row = JSON.parse(String(init.body)) as Row;
          rows.push(row);
          return reply([row]);
        }
        if (init?.method === "PATCH") {
          const id = new URL(url).searchParams.get("id");
          const found = rows.filter((row) => id === `eq.${row.id}`);
          for (const row of found) Object.assign(row, JSON.parse(String(init.body)));
          return reply(found);
        }
        return reply(rows);
      }
      return json(shop.tables[table] ?? []);
    };
  });

  afterEach(async () => {
    unmountAll();
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    browser.localStorage.clear();
    browser.sessionStorage.clear();
  });

  it("saves a quote made from a request under the next free number", async () => {
    await open("/quotes/new");
    assert.equal(getWorkspaceState().quotes.length, 0);
    scope.__jobsflowTestNav = { pathname: "/quotes/new", search: "requestId=req-1" };
    const React = await import("react");
    const { QuoteWizard } = await import("../components/quotes/QuoteWizard.tsx");
    const view = await render(React.createElement(QuoteWizard));
    await until(() => Boolean(view.button("Use this property")), "quote wizard did not open");
    view.button("Use this property")!.click();
    await pause();
    await workspaceWritesSettled();
    const request = shop.tables.requests[0];
    assert.equal(request.lifecycle, "converted");
    const saved = assertSaved(request.quote_id, 1046);
    assert.equal(saved.title, "Cooler alarm");
  });

  it("gives quotes made in two tabs at once their own numbers", async () => {
    await open("/quotes");
    assert.equal(getWorkspaceState().quotes.length, 2);
    shop.controls.otherTabInserts = 2;
    const quote = createDraftQuote({ customerId: "cus-1", siteId: "site-1" });
    assert.equal(quote.number, 1046);
    await workspaceWritesSettled();
    assertSaved(quote.id, 1048);
    assert.equal(shop.tables.quotes.length, 5);
  });

  it("saves a parts quote made from a job page under the next free number", async () => {
    await open("/jobs/job-1");
    assert.equal(getWorkspaceState().quotes.length, 0);
    const React = await import("react");
    const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
    const view = await render(React.createElement(JobDetail, { jobId: "job-1" }));
    await until(() => Boolean(view.button("Submit parts request")), "parts form did not open");
    await type(fieldLabelled(view.host, "Diagnose / problem notes"), "Bad capacitor");
    await type(fieldLabelled(view.host, "Unmatched free text"), "Capacitor");
    view.button("Add line")!.click();
    await pause();
    view.button("Submit parts request")!.click();
    const requestWrites = () => shop.controls.partsWrites.filter((write) => write.table === "parts_requests");
    await until(() => requestWrites().length >= 2, "parts request was not saved");
    await pause();
    await pause();
    await workspaceWritesSettled();
    const request = getPartsRequestsSnapshot().requests.find((row) => row.jobId === "job-1");
    const quoteId = request?.quoteId;
    assert.ok(quoteId);
    const stored = shop.tables.parts_requests.find((row) => row.id === request.id);
    assert.equal(stored?.quote_id, quoteId, "the saved parts request does not point at its quote");
    assertSaved(quoteId, 1046);
    assert.equal(shop.tables.jobs[0].parts_quote_id, quoteId);
  });

  it("keeps later parts request changes after earlier ones", async () => {
    await open("/jobs/job-1");
    const writes = shop.controls.partsWrites;
    const lines = [{ freeTextName: "Capacitor", qty: 1 }];

    shop.controls.failPartsWrites = 1;
    const made = createPartsRequest({ jobId: "job-1", problemNotes: "Bad capacitor", lines });
    assert.ok(made.ok);
    await until(() => writes.length >= 2, "a later parts save did not run");
    await until(() => Boolean(shop.tables.parts_requests?.length), "a later parts save was not stored");
    assert.equal(getPartsRequestsSyncError(), null);

    let release = () => {};
    shop.controls.holdParts = new Promise((resolve) => (release = () => resolve()));
    const before = writes.length;
    assert.ok(draftQuoteForRequest(made.request.id).ok);
    assert.ok(draftQuoteForRequest(made.request.id).ok);
    assert.ok(markRequestFulfilledOnReturn("job-1").ok);
    setWorkspaceStateForTests({ orgId: "org-elsewhere", membershipRole: "tech" });
    shop.controls.holdParts = null;
    release();
    await until(
      () => writes.slice(before).some((write) => write.method === "PATCH" && write.table === "parts_request_lines"),
      "the finished parts request was not saved",
    );
    await pause();
    const sent = writes.slice(before).filter((write) => write.table === "parts_requests");
    assert.deepEqual(sent.map((write) => write.method), ["POST", "POST", "PATCH"]);
    for (const write of sent.slice(0, 2)) {
      assert.equal(write.rows[0].organization_id, ORG);
      assert.equal(write.rows[0].quote_id, made.request.quoteId);
    }
    assert.match(sent[2].url, new RegExp(`organization_id=eq\\.${ORG}`));
    assert.equal(shop.tables.parts_requests[0].status, "fulfilled_on_return");
    setWorkspaceStateForTests({ orgId: ORG, membershipRole: "owner" });
  });

  it("names a new quote by its saved number in activity", async () => {
    await open("/jobs/job-1");
    const quote = createDraftQuote({ customerId: "cus-1", siteId: "site-1" });
    assert.equal(quote.number, 1040);
    const created = () => getFlowEventLog().find((event) => event.kind === "quote.created" && event.entityId === quote.id);
    await until(() => Boolean(created()), "no quote activity");
    assertSaved(quote.id, 1046);
    assert.equal(created()!.summary, "Created Q-1046");
    assert.equal(created()!.payload.number, 1046);
  });

  it("names an assessment quote by its saved number", async () => {
    await open("/jobs/job-1");
    const proposalId = await assessmentProposal();
    const result = await confirmAssessmentQuoteProposal(proposalId);
    assert.ok(result.ok, result.ok ? "" : result.reason);
    const quoteId = getAssessment("asm-1")?.quoteId;
    await workspaceWritesSettled();
    assertSaved(quoteId, 1046);
    assert.match(result.message, /Q-1046/);
    const confirmed = getFlowEventLog().find(
      (event) => event.kind === "backoffice.proposal.confirmed" && event.entityId === proposalId,
    );
    assert.match(confirmed?.summary ?? "", /Q-1046/);
  });

  it("still reports a new quote when its save fails", async () => {
    await open("/jobs/job-1");
    shop.controls.failQuoteInserts = true;
    const quote = createDraftQuote({ customerId: "cus-1", siteId: "site-1" });
    const created = () => getFlowEventLog().find((event) => event.kind === "quote.created" && event.entityId === quote.id);
    await until(() => Boolean(created()), "no quote activity");
    assert.equal(created()!.payload.number, quote.number);

    const proposalId = await assessmentProposal();
    let release = () => {};
    shop.controls.holdCustomer = new Promise((resolve) => (release = () => resolve()));
    const side = workspaceSetCustomerUnpaidCents("cus-1", 500).catch(() => undefined);
    const confirming = confirmAssessmentQuoteProposal(proposalId);
    await until(() => Boolean(getAssessment("asm-1")?.quoteId), "assessment quote was not made");
    await pause();
    release();
    await side;
    shop.controls.holdCustomer = null;
    const result = await confirming;
    assert.ok(result.ok, result.ok ? "" : result.reason);
    const shown = getWorkspaceState().quotes.find((row) => row.id === getAssessment("asm-1")?.quoteId);
    assert.match(result.message, new RegExp(`Q-${shown?.number}`));
  });
});

async function assessmentProposal() {
  const assessment = emptyAssessment({ id: "asm-1", customerId: "cus-1", siteId: "site-1", status: "completed" });
  setWorkspaceStateForTests({ assessments: [assessment] });
  await ensureBackofficeHydrated();
  const created = await ensurePendingProposal({
    skill: "quote",
    type: "quote.from_assessment_propose",
    fingerprint: `assessment:${Math.random()}`,
    payload: {
      assessmentId: assessment.id,
      customerId: "cus-1",
      customerName: "Chen HVAC",
      siteId: "site-1",
      assessmentUpdatedAtAtPropose: assessment.updatedAt,
      contentRevision: "1",
      adds: [
        {
          name: "Repair", description: "", quantity: 1, unitCentsSnapshot: 10000,
          priceBookItemId: null, itemType: "labor", needsPricing: false, source: "labor_suggest",
        },
      ],
    },
    reason: "Follow-up",
  });
  assert.ok(created);
  return created.proposal.id;
}

describe("creating a record once", () => {
  beforeEach(() => {
    installBrowser();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    scope.fetch = async () =>
      new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    resetWorkspaceSessionForTests();
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      jobs: [],
      quotes: [],
      requests: [],
      customers: [{ ...emptyCustomer(), id: "cus-1", companyName: "Chen HVAC", sites: [site()] }],
    });
  });

  afterEach(async () => {
    unmountAll();
    await pause();
    resetWorkspaceSessionForTests();
    browser.localStorage.clear();
  });

  async function doubleClick(button: HTMLButtonElement) {
    button.click();
    button.click();
    await pause();
    button.click();
    await pause();
  }

  it("saves one request after a double click", async () => {
    const React = await import("react");
    const { NewRequestPage } = await import("../components/requests/NewRequestPage.tsx");
    const view = await render(React.createElement(NewRequestPage));
    view.button("Save request")!.click();
    await pause();
    assert.match(view.host.textContent ?? "", /Enter a request title/);
    await type(fieldLabelled(view.host, "Request title"), "Cooler alarm");
    await doubleClick(view.button("Save request")!);
    assert.equal(getWorkspaceState().requests.length, 1);
    assert.equal((scope.__jobsflowTestNavPushes as string[]).length, 1);
  });

  it("opens one quote after a double click", async () => {
    const React = await import("react");
    const { QuoteWizard } = await import("../components/quotes/QuoteWizard.tsx");
    const view = await render(React.createElement(QuoteWizard));
    view.button("Chen HVAC")!.click();
    await pause();
    await doubleClick(view.host.querySelector<HTMLButtonElement>(".site-pick")!);
    assert.equal(getWorkspaceState().quotes.length, 1);
    assert.equal((scope.__jobsflowTestNavPushes as string[]).length, 1);
  });

  it("creates one job after a double click", async () => {
    const React = await import("react");
    const { JobWizard } = await import("../components/schedule/JobWizard.tsx");
    const view = await render(React.createElement(JobWizard));
    view.button("Chen HVAC")!.click();
    await pause();
    view.button("Continue")!.click();
    await pause();
    await type(fieldLabelled(view.host, "Title"), "Filter change");
    while (view.button("Continue")) {
      view.button("Continue")!.click();
      await pause();
      assert.equal(view.host.querySelector(".form-error"), null);
    }
    await doubleClick(view.button("Create job")!);
    assert.equal(getWorkspaceState().jobs.length, 1);
    assert.equal((scope.__jobsflowTestNavPushes as string[]).length, 1);
  });

  it("reports new quotes in the local demo", async () => {
    const quote = createDraftQuote({ customerId: "cus-1", siteId: "site-1" });
    const created = () => getFlowEventLog().find((event) => event.kind === "quote.created" && event.entityId === quote.id);
    await until(() => Boolean(created()), "no quote activity");
    assert.equal(created()!.payload.number, quote.number);
    const result = await confirmAssessmentQuoteProposal(await assessmentProposal());
    assert.ok(result.ok, result.ok ? "" : result.reason);
    assert.match(result.message, new RegExp(`Q-${quote.number + 1}`));
  });
});
