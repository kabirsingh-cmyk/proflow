import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer, emptySite } from "./customers.ts";
import {
  billableLaborHours,
  createOrOpenInvoiceForJob,
  emptyInvoice,
  formatMoney,
  getInvoicesSnapshot,
  invoiceTotalCents,
  moneyInputValue,
  upsertInvoice,
} from "./invoices.ts";
import {
  convertQuoteToJob,
  emptyQuote,
  emptyService,
  getQuotesSnapshot,
  upsertQuote,
} from "./quotes.ts";
import {
  emptyJob,
  getJob,
  todayIsoDate,
  upsertJob,
} from "./schedule.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { emptyMember, upsertMember } from "./team.ts";
import {
  computeJobCosting,
  correctFinishedVisitHours,
  ensureTimesheetsHydrated,
  getTimesheetsSnapshot,
  setTimesheetRemoteForTests,
  syncTimesheetFromJob,
} from "./timesheets.ts";
import {
  invoiceStaffToRow,
  invoiceTableRow,
  jobStaffToRow,
  jobToRow,
  quoteToRow,
  siteToRow,
} from "./workspace/mappers.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  retryFailedSaves,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

const USER = "user-office";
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
    "FocusEvent",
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
  scope.__jobsflowTestNavPushes = [];
  scope.__jobsflowTestNav = { pathname: "/", search: "" };
  browser.alert = () => undefined;
  browser.confirm = () => true;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 120; tries += 1) {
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
  return { host, root, button };
}

function unmountAll() {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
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
        labor_rate_cents: 15000,
        version: 1,
      },
    ],
    sites: [{ ...siteToRow(site(), "cus-1", ORG, 0), version: 1 }],
    quotes: [{ ...quoteToRow(quote, ORG), version: 1, status: "accepted" }],
    quote_staff: [
      {
        quote_id: "quo-1",
        organization_id: ORG,
        private_notes: "",
        activity: [],
        custom_field_values: {},
        version: 1,
      },
    ],
    quote_office_approvals: [],
    jobs: [],
    job_staff: [],
    invoices: [],
    invoice_staff: [],
    timesheet_entries: [],
    team_members: [
      {
        id: "mem-1",
        organization_id: ORG,
        full_name: "Alex Tech",
        title: "Tech",
        email: "alex@shop.test",
        phone: "",
        status: "active",
        role_id: "crew_standard",
        pay_type: "hourly",
        pay_rate_cents: 4000,
        auth_user_id: "user-tech",
        version: 1,
      },
    ],
  };
  const controls = {
    failJobInsert: false,
    failJobRead: false,
    failJobSave: false,
    membershipRole: "owner",
    quoteReads: 0,
  };
  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);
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
    let selected = false;
    const builder: Record<string, unknown> = {};
    for (const name of [
      "select",
      "gte",
      "lte",
      "neq",
      "is",
      "not",
      "range",
      "like",
      "order",
      "limit",
    ]) {
      builder[name] = () => {
        if (name === "select") selected = true;
        return builder;
      };
    }
    builder.or = (expression: string) => {
      const clauses = expression.split(",").map((part) => {
        const [column, op, ...rest] = part.split(".");
        return { column, op, value: rest.join(".") };
      });
      filters.push((row) =>
        clauses.some(
          (clause) =>
            clause.op === "eq" && String(row[clause.column] ?? "") === clause.value,
        ),
      );
      return builder;
    };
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
    builder.insert = (payload: Row | Row[]) =>
      ((write = payload), (insert = true), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = async () => {
      if (table.replace(/_no_prices$/, "") === "quotes" && !write && !patch) {
        controls.quoteReads += 1;
      }
      if (controls.failJobRead && table.replace(/_no_prices$/, "") === "jobs" && !write && !patch) {
        return { data: null, error: { message: "job read failed" } };
      }
      if (controls.failJobSave && table.replace(/_no_prices$/, "") === "jobs" && patch) {
        controls.failJobSave = false;
        return { data: null, error: { message: "job save failed" } };
      }
      if (write) {
        if (insert && table === "jobs" && controls.failJobInsert) {
          controls.failJobInsert = false;
          return { data: null, error: { message: "insert failed" } };
        }
        const written: Row[] = [];
        for (const row of [write].flat()) {
          const rows = rowsOf(table);
          if (
            insert &&
            (table === "jobs" || table === "quotes") &&
            rows.some((item) => item.id === row.id)
          ) {
            return duplicate(`${table}_pkey`);
          }
          const stored = { version: 1, ...row };
          const index =
            table === "quote_staff"
              ? rows.findIndex((item) => item.quote_id === row.quote_id)
              : table === "job_staff"
                ? rows.findIndex((item) => item.job_id === row.job_id)
                : rows.findIndex((item) => item.id === row.id);
          if (index >= 0 && !insert) rows[index] = { ...rows[index], ...stored };
          else rows.push(stored);
          written.push(stored);
          if (insert && table === "jobs") {
            rowsOf("job_staff").push({
              job_id: row.id,
              organization_id: ORG,
              internal_notes: "",
              visit_notes: "",
              diagnose_notes: "",
              access_notes: "",
              activity: [],
              custom_field_values: {},
              visit_slot_notes: {},
              version: 1,
            });
          }
          if (insert && table === "quotes") {
            rowsOf("quote_staff").push({
              quote_id: row.id,
              organization_id: ORG,
              private_notes: "",
              activity: [],
              custom_field_values: {},
              version: 1,
            });
          }
        }
        if (single) return { data: written[0] ? { ...written[0] } : null, error: null };
        return { data: selected ? written.map((row) => ({ ...row })) : null, error: null };
      }
      if (table === "organization_members") {
        const row = { organization_id: ORG, role: controls.membershipRole, user_id: USER };
        return { data: single ? row : [row], error: null };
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
        for (const row of found) {
          Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
        }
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
            user: { id: USER, email: "office@review.test", user_metadata: {} },
          },
        },
        error: null,
      }),
      getUser: async () => ({
        data: { user: { id: USER, email: "office@review.test" } },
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

const shopBox = { current: createShop() };
let shop = shopBox.current;

mock.module("@/lib/supabase/server", {
  namedExports: { createClient: async () => shopBox.current.client },
});
mock.module("@/lib/change-order-apply", {
  namedExports: {
    changeOrderCreditBlock: async () => null,
    applyApprovedChangeOrder: async () => ({ ok: true, applied: true, message: "applied" }),
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

const changeOrderRoute = await import("../app/api/jobs/[id]/change-orders/route.ts");
const approveRoute = await import("../app/api/quotes/[id]/approve-on-behalf/route.ts");

after(() => {
  void browser.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

function notice() {
  return getWorkspaceState().saveNotice ?? "";
}

describe("quote warnings, hours, and deposits", () => {
  beforeEach(() => {
    installBrowser();
    ORG = `org-hours-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    shopBox.current = createShop();
    shop = shopBox.current;
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const absolute = url.startsWith("http") ? url : `http://localhost${url}`;
      if (url.includes("/change-orders")) {
        const id = decodeURIComponent(url.split("/api/jobs/")[1]?.split("/")[0] ?? "");
        return changeOrderRoute.POST(new Request(absolute, init), {
          params: Promise.resolve({ id }),
        });
      }
      if (url.includes("/approve-on-behalf")) {
        const id = decodeURIComponent(url.split("/api/quotes/")[1]?.split("/")[0] ?? "");
        return approveRoute.POST(new Request(absolute, init), {
          params: Promise.resolve({ id }),
        });
      }
      if (!url.includes("/rest/v1/")) {
        return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
  });

  afterEach(async () => {
    unmountAll();
    await workspaceWritesSettled().catch(() => undefined);
    resetWorkspace();
    setWorkspaceClientForTests(null);
    setTimesheetRemoteForTests(null);
    browser.localStorage.clear();
    browser.sessionStorage.clear();
  });

  async function open(path: string) {
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData(path);
  }

  it("keeps a server-saved quote without a stale notice", async () => {
    shop.tables.jobs.push({
      ...jobToRow(
        emptyJob({
          id: "job-1",
          title: "Condenser",
          customerId: "cus-1",
          siteId: "site-1",
          status: "done",
        }),
        ORG,
      ),
      version: 1,
    });
    shop.tables.job_staff.push({
      job_id: "job-1",
      organization_id: ORG,
      internal_notes: "",
      visit_notes: "",
      diagnose_notes: "",
      access_notes: "",
      activity: [],
      custom_field_values: {},
      visit_slot_notes: {},
      version: 1,
    });
    shop.tables.quotes[0]!.converted_job_id = "job-1";
    await open("/jobs/job-1");
    await loadScreenData("/quotes");

    const React = await import("react");
    const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
    const jobView = await render(React.createElement(JobDetail, { jobId: "job-1" }));
    await until(() => Boolean(jobView.button("Change order")), "change order button missing");
    jobView.button("Change order")!.click();
    await until(
      () => shop.tables.quotes.some((row) => row.kind === "change_order"),
      "change order was not created",
    );
    await workspaceWritesSettled();
    assert.equal(notice().includes("changed by someone else"), false);

    const changeOrder = getWorkspaceState().quotes.find((row) => row.kind === "change_order");
    assert.ok(changeOrder);
    unmountAll();
    const { QuoteDetail } = await import("../components/quotes/QuoteDetail.tsx");
    const quoteView = await render(
      React.createElement(QuoteDetail, { quoteId: changeOrder.id }),
    );
    await until(
      () => Boolean(quoteView.host.querySelector("input, textarea")),
      "change order page missing",
    );
    const title = quoteView.host.querySelector(".quote-title-row input") as HTMLInputElement | null;
    assert.ok(title, "change order title missing");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      title,
      "Edited change order",
    );
    title.dispatchEvent(new Event("input", { bubbles: true }));
    title.dispatchEvent(new Event("change", { bubbles: true }));
    title.blur();
    title.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await workspaceWritesSettled();
    await until(
      () =>
        shop.tables.quotes.find((row) => row.id === changeOrder.id)?.title ===
        "Edited change order",
      "change order edit did not save",
    );
    assert.equal(notice().includes("changed by someone else"), false);

    async function approve(quoteId: string) {
      unmountAll();
      const view = await render(React.createElement(QuoteDetail, { quoteId }));
      await until(() => Boolean(view.button("Approve for customer")), "approve missing");
      view.button("Approve for customer")!.click();
      await until(
        () =>
          Boolean(
            view.host.querySelector(".quote-approve-agree input") ||
              document.querySelector(".quote-approve-agree input"),
          ),
        `approve agreement missing ${view.host.textContent?.includes("Approve for customer")}`,
      );
      const phone = [...view.host.querySelectorAll("button")].find(
        (row) => row.textContent?.trim() === "Phone",
      );
      phone?.click();
      await pause();
      const agreed = view.host.querySelector(
        ".quote-approve-agree input",
      ) as HTMLInputElement | null;
      assert.ok(agreed, "approve agreement missing");
      agreed.click();
      await pause();
      const dialogApprove = [...view.host.querySelectorAll("button")].find(
        (row) => row.textContent?.trim() === "Approve",
      );
      assert.ok(dialogApprove, "approve confirm missing");
      dialogApprove.click();
      await until(
        () => shop.tables.quotes.find((row) => row.id === quoteId)?.status === "accepted",
        "quote was not approved",
      );
      await workspaceWritesSettled();
      assert.equal(notice().includes("changed by someone else"), false);
    }

    const ordinary = emptyQuote({
      id: "quo-ordinary",
      number: 1201,
      customerId: "cus-1",
      siteId: "site-1",
      status: "sent",
      title: "Ordinary",
      services: [emptyService({ id: "svc-o", name: "Work", quantity: 1, unitCents: 10000 })],
    });
    shop.tables.quotes.push({ ...quoteToRow(ordinary, ORG), version: 1, status: "sent" });
    shop.tables.quote_staff.push({
      quote_id: ordinary.id,
      organization_id: ORG,
      private_notes: "Office note",
      activity: ordinary.activity,
      custom_field_values: {},
      version: 1,
    });
    await loadScreenData("/quotes/quo-ordinary");
    await approve("quo-ordinary");

    const parts = emptyQuote({
      id: "quo-parts",
      number: 1202,
      customerId: "cus-1",
      siteId: "site-1",
      status: "sent",
      title: "Parts",
      services: [emptyService({ id: "svc-p", name: "Capacitor", quantity: 1, unitCents: 8000 })],
    });
    shop.tables.quotes.push({ ...quoteToRow(parts, ORG), version: 1, status: "sent" });
    shop.tables.quote_staff.push({
      quote_id: parts.id,
      organization_id: ORG,
      private_notes: "",
      activity: parts.activity,
      custom_field_values: {},
      version: 1,
    });
    shop.tables.jobs[0]!.parts_quote_id = parts.id;
    await loadScreenData("/quotes/quo-parts");
    await approve("quo-parts");

    const changeOrderRow = shop.tables.quotes.find((row) => row.id === changeOrder.id)!;
    changeOrderRow.status = "sent";
    changeOrderRow.services = [
      emptyService({
        id: "svc-co",
        name: "Added work",
        quantity: 1,
        unitCents: 5000,
      }),
    ];
    await loadScreenData(`/quotes/${changeOrder.id}`);
    await approve(changeOrder.id);

    const live = getWorkspaceState().quotes.find((row) => row.id === "quo-ordinary")!;
    const saved = shop.tables.quotes.find((row) => row.id === "quo-ordinary")!;
    saved.title = "Someone else";
    saved.version = Number(saved.version ?? 1) + 1;
    upsertQuote({ ...live, title: "My title" });
    await workspaceWritesSettled();
    assert.match(notice(), /changed by someone else/);
    assert.equal(saved.title, "Someone else");
  });

  it("keeps a quote convertible after a job save fails", async () => {
    await open("/quotes/quo-1");
    shop.controls.failJobInsert = true;
    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-1");
    assert.ok(quote);
    convertQuoteToJob(quote);
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs.length, 0);
    assert.equal(shop.tables.quotes[0]!.converted_job_id ?? null, null);

    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/quotes/quo-1");
    const React = await import("react");
    const { QuoteDetail } = await import("../components/quotes/QuoteDetail.tsx");
    let view = await render(React.createElement(QuoteDetail, { quoteId: "quo-1" }));
    await until(() => Boolean(view.button("Convert to job")), "convert missing after failed job");
    view.button("Convert to job")!.click();
    await workspaceWritesSettled();
    await until(() => shop.tables.jobs.length === 1, "convert after reload did not save a job");
    assert.equal(shop.tables.quotes[0]!.converted_job_id, shop.tables.jobs[0]!.id);

    await workspaceWritesSettled();
    resetWorkspace();
    shopBox.current = createShop();
    shop = shopBox.current;
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/quotes/quo-1");
    shop.controls.failJobInsert = true;
    convertQuoteToJob(getWorkspaceState().quotes.find((row) => row.id === "quo-1")!);
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs.length, 0);
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs.length, 1);
    assert.equal(shop.tables.quotes[0]!.converted_job_id, shop.tables.jobs[0]!.id);

    await workspaceWritesSettled();
    resetWorkspace();
    shopBox.current = createShop();
    shop = shopBox.current;
    await open("/quotes/quo-1");
    unmountAll();
    view = await render(React.createElement(QuoteDetail, { quoteId: "quo-1" }));
    await until(() => Boolean(view.button("Convert to job")), "convert missing");
    view.button("Convert to job")!.click();
    view.button("Convert to job")?.click();
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs.length, 1);

    const stale = {
      ...getWorkspaceState().quotes.find((row) => row.id === "quo-1")!,
      convertedJobId: null,
    };
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/quotes/quo-1");
    setWorkspaceStateForTests({ jobs: [], quotes: [stale] });
    convertQuoteToJob(stale);
    await workspaceWritesSettled();
    assert.equal(new Set(shop.tables.jobs.map((row) => row.id)).size, 1);

    shop.tables.quotes[0]!.converted_job_id = "job_from_quo-1";
    shop.tables.jobs = [];
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/quotes/quo-1");
    unmountAll();
    view = await render(React.createElement(QuoteDetail, { quoteId: "quo-1" }));
    await until(() => Boolean(view.button("Convert to job")), "stranded quote cannot convert");

    shop.controls.failJobRead = true;
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/quotes/quo-1");
    unmountAll();
    view = await render(React.createElement(QuoteDetail, { quoteId: "quo-1" }));
    await pause();
    assert.equal(Boolean(view.button("Convert to job")), false);
  });

  it("lets office correct finished visit hours", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    resetWorkspace();
    setWorkspaceClientForTests(null);
    resetWorkspaceSessionForTests();
    const today = todayIsoDate();
    const fourteen = 14 * 3_600_000;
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
      members: [
        emptyMember({
          id: "mem-1",
          fullName: "Alex Tech",
          payType: "hourly",
          payRateCents: 4000,
        }),
        emptyMember({
          id: "mem-2",
          fullName: "Blair Tech",
          payType: "hourly",
          payRateCents: 4000,
        }),
      ],
      settings: { ...DEFAULT_SETTINGS, laborRateCents: 15000 },
    });
    upsertMember(
      emptyMember({
        id: "mem-1",
        fullName: "Alex Tech",
        payType: "hourly",
        payRateCents: 4000,
      }),
    );
    upsertMember(
      emptyMember({
        id: "mem-2",
        fullName: "Blair Tech",
        payType: "hourly",
        payRateCents: 4000,
      }),
    );
    upsertJob(
      emptyJob({
        id: "job-hours",
        title: "Hours visit",
        customerId: "cus-1",
        siteId: "site-1",
        assigneeId: "mem-1",
        billingType: "time_and_materials",
        status: "done",
        date: today,
        startedAt: `${today}T15:00:00.000Z`,
        completedAt: `${today}T29:00:00.000Z`,
        onSiteAccumulatedMs: fourteen,
        visits: [
          {
            index: 1,
            kind: "diagnose",
            status: "done",
            date: today,
            startTime: "09:00",
            durationMinutes: 60,
            completedAt: `${today}T29:00:00.000Z`,
            outcome: null,
            notes: "",
            invoiceId: null,
            stretches: [
              {
                id: "stretch-1",
                memberId: "mem-1",
                fromMs: 0,
                toMs: fourteen,
              },
            ],
          },
        ],
      }),
    );
    await ensureTimesheetsHydrated();
    await syncTimesheetFromJob("job-hours");
    const savedHours = getTimesheetsSnapshot().entries.map((entry) => ({ ...entry }));
    const React = await import("react");
    const { TimesheetsPage } = await import("../components/timesheets/TimesheetsPage.tsx");
    let view = await render(React.createElement(TimesheetsPage));
    if (!getTimesheetsSnapshot().entries.length && savedHours.length) {
      window.localStorage.setItem(
        "proflow.timesheets.v1",
        JSON.stringify({ entries: savedHours, updatedAt: new Date().toISOString() }),
      );
      window.dispatchEvent(new Event("proflow-timesheets-change"));
    }
    await until(
      () => Boolean(view.host.textContent?.includes("Alex Tech")),
      "timesheets page missing",
    );
    const person = [...view.host.querySelectorAll("button")].find((row) =>
      row.textContent?.includes("Alex Tech"),
    );
    person?.click();
    await pause();
    const hoursField = view.host.querySelector(
      'input[aria-label="Hours"], input[name="hours"]',
    ) as HTMLInputElement | null;
    assert.ok(hoursField, "hours control missing");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      hoursField,
      "2",
    );
    hoursField.dispatchEvent(new Event("input", { bubbles: true }));
    hoursField.dispatchEvent(new Event("change", { bubbles: true }));
    hoursField.blur();
    const saveHours = view.button("Save hours") ?? view.button("Save");
    saveHours?.click();
    await until(
      () =>
        getTimesheetsSnapshot().entries.some(
          (entry) => entry.jobId === "job-hours" && entry.hours === 2,
        ),
      "hours were not corrected",
    );
    assert.equal(billableLaborHours(getJob("job-hours")!), 2);
    assert.equal(computeJobCosting("job-hours").hours, 2);
    const billed = await createOrOpenInvoiceForJob("job-hours");
    assert.equal(billed.ok, true);
    const labor = billed.invoice.lineItems.find((line) =>
      /labor|hours|on-site/i.test(line.description),
    );
    assert.equal(labor?.quantity, 2);

    const correctedJob = getJob("job-hours")!;
    resetWorkspaceSessionForTests();
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      jobs: [correctedJob],
      invoices: [],
      customers: [
        {
          ...emptyCustomer(),
          id: "cus-1",
          companyName: "Chen HVAC",
          laborRateCents: 15000,
          sites: [site()],
        },
      ],
      members: [
        emptyMember({
          id: "mem-1",
          fullName: "Alex Tech",
          payType: "hourly",
          payRateCents: 4000,
        }),
      ],
    });
    await ensureTimesheetsHydrated();
    await syncTimesheetFromJob("job-hours");
    assert.equal(
      getTimesheetsSnapshot().entries.find((entry) => entry.jobId === "job-hours")?.hours,
      2,
    );
    assert.equal(getJob("job-hours")?.onSiteAccumulatedMs, 2 * 3_600_000);

    const two = 14 * 3_600_000;
    upsertJob({
      ...getJob("job-hours")!,
      id: "job-two",
      title: "Two techs",
      onSiteAccumulatedMs: two * 2,
      visits: [
        {
          index: 1,
          kind: "diagnose",
          status: "done",
          date: today,
          startTime: "09:00",
          durationMinutes: 60,
          completedAt: `${today}T29:00:00.000Z`,
          outcome: null,
          notes: "",
          invoiceId: null,
          stretches: [
            { id: "stretch-a", memberId: "mem-1", fromMs: 0, toMs: two },
            { id: "stretch-b", memberId: "mem-2", fromMs: two, toMs: two * 2 },
          ],
        },
      ],
    });
    await syncTimesheetFromJob("job-two");
    unmountAll();
    view = await render(React.createElement(TimesheetsPage));
    await until(
      () => Boolean(view.host.textContent?.includes("Alex Tech")),
      "timesheets missing for two techs",
    );
    [...view.host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Alex Tech"))
      ?.click();
    await pause();
    const twoTechRow = [...view.host.querySelectorAll("tr.timesheets-visit-row")].find(
      (row) => row.textContent?.includes("Two techs"),
    );
    assert.ok(twoTechRow, "two tech row missing");
    const alexHours = twoTechRow.querySelector(
      'input[aria-label="Hours"], input[name="hours"]',
    ) as HTMLInputElement | null;
    assert.ok(alexHours, "hours control missing for two techs");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      alexHours,
      "2",
    );
    alexHours.dispatchEvent(new Event("input", { bubbles: true }));
    alexHours.dispatchEvent(new Event("change", { bubbles: true }));
    [...twoTechRow.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Save hours")
      ?.click();
    await until(
      () =>
        getTimesheetsSnapshot().entries.some(
          (entry) =>
            entry.jobId === "job-two" && entry.memberId === "mem-1" && entry.hours === 2,
        ),
      "first tech hours were not corrected",
    );
    assert.equal(
      getTimesheetsSnapshot().entries.find(
        (entry) => entry.jobId === "job-two" && entry.memberId === "mem-2",
      )?.hours,
      14,
    );

    const locked = getTimesheetsSnapshot().entries.find(
      (entry) => entry.jobId === "job-hours",
    );
    assert.ok(locked);
    window.localStorage.setItem(
      "proflow.timesheets.v1",
      JSON.stringify({
        entries: getTimesheetsSnapshot().entries.map((entry) =>
          entry.id === locked.id ? { ...entry, status: "locked" } : entry,
        ),
        updatedAt: new Date().toISOString(),
      }),
    );
    unmountAll();
    view = await render(React.createElement(TimesheetsPage));
    await until(
      () => Boolean(view.host.textContent?.includes("Alex Tech")),
      "timesheets missing for locked row",
    );
    [...view.host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Alex Tech"))
      ?.click();
    await pause();
    const lockedRow = [...view.host.querySelectorAll("tr.timesheets-visit-row")].find(
      (row) => row.textContent?.includes("Hours visit"),
    );
    assert.ok(lockedRow, "locked row missing");
    assert.equal(
      lockedRow.querySelector('input[aria-label="Hours"], input[name="hours"]') ?? null,
      null,
    );

    setWorkspaceStateForTests({ membershipRole: "tech" });
    unmountAll();
    view = await render(React.createElement(TimesheetsPage));
    await pause();
    assert.equal(
      view.host.querySelector('input[aria-label="Hours"], input[name="hours"]'),
      null,
    );
    assert.equal(view.host.textContent?.includes("$"), false);
    const policy = readFileSync(
      new URL(
        "../../supabase/migrations/20270124010000_tech_no_prices.sql",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(
      policy,
      /create policy timesheet_entries_update[\s\S]*?current_user_is_office_or_above/,
    );
  });

  it("shows a requested deposit on the job invoice", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    resetWorkspace();
    setWorkspaceClientForTests(null);
    resetWorkspaceSessionForTests();
    const quote = emptyQuote({
      id: "quo-dep",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "Deposit job",
      depositCents: 10000,
      taxRateBps: 0,
      convertedJobId: "job-dep",
      services: [
        emptyService({
          id: "svc-dep",
          name: "Work",
          quantity: 1,
          unitCents: 39405,
        }),
      ],
    });
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      quotes: [quote],
      invoices: [],
      jobs: [],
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
    upsertQuote(quote);
    upsertJob(
      emptyJob({
        id: "job-dep",
        title: "Deposit job",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "flat_rate",
        priceCents: 39405,
        status: "done",
      }),
    );
    const made = await createOrOpenInvoiceForJob("job-dep");
    assert.equal(made.ok, true);
    assert.equal(invoiceTotalCents(made.invoice), 39405);

    const React = await import("react");
    const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
    let jobView = await render(React.createElement(JobDetail, { jobId: "job-dep" }));
    await until(
      () => Boolean(jobView.host.textContent?.includes("Deposit job")),
      "job page missing",
    );
    assert.match(jobView.host.textContent ?? "", /Deposit requested \$100\.00/);
    const invoiceAction = [...jobView.host.querySelectorAll("button, a")].find((row) =>
      /Create|Open|invoice/i.test(row.textContent ?? ""),
    );
    assert.ok(invoiceAction, "invoice action missing next to the deposit");

    const { InvoiceDetail } = await import("../components/invoices/InvoiceDetail.tsx");
    let invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: made.invoice.id }),
    );
    await until(
      () => Boolean(invoiceView.button("Record payment")),
      "invoice page missing",
    );
    assert.match(invoiceView.host.textContent ?? "", /Deposit requested \$100\.00/);
    invoiceView.button("Record payment")!.click();
    await pause();
    const amount = [...invoiceView.host.querySelectorAll("input")].find(
      (row) => (row as HTMLInputElement).value === moneyInputValue(10000) ||
        (row as HTMLInputElement).value === "100.00",
    ) as HTMLInputElement | undefined;
    assert.ok(amount, "payment did not start at the deposit");
    assert.equal(amount.value, "100.00");

    const currentInvoice = getInvoicesSnapshot().invoices.find(
      (row) => row.id === made.invoice.id,
    );
    assert.ok(currentInvoice);
    upsertInvoice({ ...currentInvoice, amountPaidCents: 10000, status: "sent" });
    unmountAll();
    invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: made.invoice.id }),
    );
    await until(
      () => Boolean(invoiceView.button("Record payment")),
      "invoice page missing after deposit",
    );
    invoiceView.button("Record payment")!.click();
    await pause();
    const rest = [...invoiceView.host.querySelectorAll("input")].find(
      (row) => (row as HTMLInputElement).value === "294.05",
    );
    assert.ok(rest, "payment did not start at the remaining balance");

    const plain = emptyQuote({
      id: "quo-plain",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "No deposit",
      depositCents: 0,
      taxRateBps: 0,
      convertedJobId: "job-plain",
      services: [
        emptyService({
          id: "svc-plain",
          name: "Work",
          quantity: 1,
          unitCents: 39405,
        }),
      ],
    });
    upsertQuote(plain);
    upsertJob(
      emptyJob({
        id: "job-plain",
        title: "No deposit",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "flat_rate",
        priceCents: 39405,
        status: "done",
      }),
    );
    const plainInvoice = await createOrOpenInvoiceForJob("job-plain");
    unmountAll();
    invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: plainInvoice.invoice.id }),
    );
    await until(
      () => Boolean(invoiceView.button("Record payment")),
      "plain invoice missing",
    );
    assert.equal((invoiceView.host.textContent ?? "").includes("Deposit requested"), false);
    invoiceView.button("Record payment")!.click();
    await pause();
    const full = [...invoiceView.host.querySelectorAll("input")].find(
      (row) => (row as HTMLInputElement).value === "394.05",
    );
    assert.ok(full, "invoice with no deposit did not start at the full balance");

    setWorkspaceStateForTests({ membershipRole: "tech" });
    unmountAll();
    jobView = await render(React.createElement(JobDetail, { jobId: "job-dep" }));
    await until(
      () => Boolean(jobView.host.textContent?.includes("Deposit job")),
      "tech job page missing",
    );
    assert.equal((jobView.host.textContent ?? "").includes("Deposit requested"), false);
    assert.equal((jobView.host.textContent ?? "").includes("$"), false);
    assert.equal(formatMoney(10000), "$100.00");
    assert.equal(getQuotesSnapshot().quotes.some((row) => row.id === "quo-dep"), true);
  });

  it("loads a requested deposit for the first invoice", async () => {
    const quote = emptyQuote({
      id: "quo-dep",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "Deposit job",
      depositCents: 10000,
      taxRateBps: 0,
      convertedJobId: "job-dep",
      services: [
        emptyService({
          id: "svc-dep",
          name: "Work",
          quantity: 1,
          unitCents: 39405,
        }),
      ],
    });
    shop.tables.quotes.push({ ...quoteToRow(quote, ORG), version: 1, status: "accepted" });
    shop.tables.quote_staff.push({
      quote_id: "quo-dep",
      organization_id: ORG,
      private_notes: "",
      activity: [],
      custom_field_values: {},
      version: 1,
    });
    const job = emptyJob({
      id: "job-dep",
      title: "Deposit job",
      customerId: "cus-1",
      siteId: "site-1",
      billingType: "flat_rate",
      priceCents: 39405,
      status: "done",
      invoiceId: "inv-dep",
      visits: [
        {
          index: 1,
          kind: "diagnose",
          status: "done",
          date: todayIsoDate(),
          startTime: "09:00",
          durationMinutes: 60,
          completedAt: new Date().toISOString(),
          outcome: null,
          notes: "",
          invoiceId: "inv-dep",
          stretches: [],
        },
      ],
    });
    shop.tables.jobs.push({ ...jobToRow(job, ORG), version: 1 });
    shop.tables.job_staff.push({ ...jobStaffToRow(job, ORG), version: 1 });
    const first = emptyInvoice({
      id: "inv-dep",
      number: 1201,
      customerId: "cus-1",
      siteId: "site-1",
      jobId: "job-dep",
      status: "sent",
      taxRateBps: 0,
      taxCents: 0,
      lineItems: [
        {
          id: "line-dep",
          description: "Work",
          quantity: 1,
          unitCents: 39405,
          priceBookItemId: null,
        },
      ],
    });
    const later = emptyInvoice({
      id: "inv-later",
      number: 1202,
      customerId: "cus-1",
      siteId: "site-1",
      jobId: "job-dep",
      status: "sent",
      taxRateBps: 0,
      taxCents: 0,
      lineItems: [
        {
          id: "line-later",
          description: "Part",
          quantity: 1,
          unitCents: 5000,
          priceBookItemId: null,
        },
      ],
    });
    shop.tables.invoices.push(
      { ...invoiceTableRow(first, ORG), amount_paid_cents: 0, version: 1 },
      { ...invoiceTableRow(later, ORG), amount_paid_cents: 0, version: 1 },
    );
    shop.tables.invoice_staff.push(
      { ...invoiceStaffToRow(first, ORG), version: 1 },
      { ...invoiceStaffToRow(later, ORG), version: 1 },
    );

    await open("/invoices/inv-dep");
    assert.equal(
      getWorkspaceState().quotes.some((row) => row.id === "quo-dep"),
      false,
    );
    const React = await import("react");
    const { InvoiceDetail } = await import("../components/invoices/InvoiceDetail.tsx");
    let invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: "inv-dep" }),
    );
    await until(
      () => Boolean(invoiceView.host.textContent?.includes("Deposit requested $100.00")),
      "invoice page did not load the requested deposit",
    );
    invoiceView.button("Record payment")!.click();
    await pause();
    const amount = [...invoiceView.host.querySelectorAll("input")].find(
      (row) => (row as HTMLInputElement).value === "100.00",
    ) as HTMLInputElement | undefined;
    assert.ok(amount, "payment did not start at the deposit");

    shop.tables.invoices.find((row) => row.id === "inv-dep")!.amount_paid_cents = 10000;
    unmountAll();
    resetWorkspace();
    await open("/invoices/inv-dep");
    invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: "inv-dep" }),
    );
    await until(
      () => Boolean(invoiceView.button("Record payment")),
      "invoice page missing after deposit",
    );
    invoiceView.button("Record payment")!.click();
    await pause();
    const rest = [...invoiceView.host.querySelectorAll("input")].find(
      (row) => (row as HTMLInputElement).value === "294.05",
    );
    assert.ok(rest, "payment did not start at the remaining balance");

    unmountAll();
    resetWorkspace();
    await open("/invoices/inv-later");
    invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: "inv-later" }),
    );
    await until(
      () => Boolean(invoiceView.button("Record payment")),
      "later invoice missing",
    );
    assert.equal((invoiceView.host.textContent ?? "").includes("Deposit requested"), false);
    invoiceView.button("Record payment")!.click();
    await pause();
    const full = [...invoiceView.host.querySelectorAll("input")].find(
      (row) => (row as HTMLInputElement).value === "50.00",
    );
    assert.ok(full, "later invoice did not start at its full balance");

    unmountAll();
    resetWorkspace();
    shop.controls.membershipRole = "tech";
    await open("/invoices/inv-dep");
    const readsBefore = shop.controls.quoteReads;
    setWorkspaceStateForTests({ membershipRole: "tech" });
    invoiceView = await render(
      React.createElement(InvoiceDetail, { invoiceId: "inv-dep" }),
    );
    await until(
      () => Boolean(invoiceView.host.textContent?.includes("Invoice") || invoiceView.host.textContent),
      "tech invoice page missing",
    );
    await pause();
    await pause();
    assert.equal(shop.controls.quoteReads, readsBefore);
    assert.equal((invoiceView.host.textContent ?? "").includes("Deposit requested"), false);
  });

  it("keeps corrected hours together when a save fails", async () => {
    const today = todayIsoDate();
    const fourteen = 14 * 3_600_000;
    const job = emptyJob({
      id: "job-hours",
      title: "Hours visit",
      customerId: "cus-1",
      siteId: "site-1",
      assigneeId: "mem-1",
      billingType: "time_and_materials",
      status: "done",
      date: today,
      startedAt: `${today}T15:00:00.000Z`,
      completedAt: `${today}T29:00:00.000Z`,
      onSiteAccumulatedMs: fourteen,
      visits: [
        {
          index: 1,
          kind: "diagnose",
          status: "done",
          date: today,
          startTime: "09:00",
          durationMinutes: 60,
          completedAt: `${today}T29:00:00.000Z`,
          outcome: null,
          notes: "",
          invoiceId: null,
          stretches: [
            {
              id: "stretch-1",
              memberId: "mem-1",
              fromMs: 0,
              toMs: fourteen,
            },
          ],
        },
      ],
    });
    shop.tables.jobs.push({ ...jobToRow(job, ORG), version: 1 });
    shop.tables.job_staff.push({ ...jobStaffToRow(job, ORG), version: 1 });

    const failTimesheet = { current: false };
    const rows: Row[] = [];
    shop.tables.timesheet_entries = rows;
    setTimesheetRemoteForTests({
      async loadAll() {
        return rows.map((row) => ({
          id: String(row.id),
          memberId: (row.member_id as string | null) ?? null,
          jobId: (row.job_id as string | null) ?? null,
          visitIndex: (row.visit_index as number | null) ?? null,
          workDate: String(row.work_date ?? today),
          startedAt: (row.started_at as string | null) ?? null,
          endedAt: (row.ended_at as string | null) ?? null,
          durationMs: Number(row.duration_ms ?? 0),
          hours: Number(row.hours ?? 0),
          source: "visit" as const,
          status: "draft" as const,
          notes: String(row.notes ?? ""),
          costRateCents: null,
          billRateCents: null,
          createdAt: String(row.created_at ?? new Date().toISOString()),
          updatedAt: String(row.updated_at ?? new Date().toISOString()),
        }));
      },
      async loadVisit(jobId, visitIndex) {
        return (await this.loadAll(ORG)).filter(
          (entry) => entry.jobId === jobId && (entry.visitIndex || 1) === visitIndex,
        );
      },
      async saveDraft(entry) {
        if (failTimesheet.current) {
          failTimesheet.current = false;
          throw new Error("hours could not be saved");
        }
        const saved = {
          id: entry.id,
          member_id: entry.memberId,
          job_id: entry.jobId,
          visit_index: entry.visitIndex,
          work_date: entry.workDate,
          started_at: entry.startedAt,
          ended_at: entry.endedAt,
          duration_ms: entry.durationMs,
          hours: entry.hours,
          notes: entry.notes,
          created_at: entry.createdAt,
          updated_at: entry.updatedAt,
        };
        const index = rows.findIndex((row) => row.id === entry.id);
        if (index >= 0) rows[index] = saved;
        else rows.push(saved);
      },
      async setStatus() {},
      async reopen() {},
      async remove(id) {
        shop.tables.timesheet_entries = rows.filter((row) => row.id !== id);
      },
    });

    const hoursOnServer = () => {
      const jobRow = shop.tables.jobs.find((row) => row.id === "job-hours");
      const sheet = rows.find((row) => row.job_id === "job-hours");
      return {
        job: Number(jobRow?.on_site_accumulated_ms ?? 0) / 3_600_000,
        sheet: Number(sheet?.hours ?? 0),
      };
    };

    await open("/timesheets");
    await ensureTimesheetsHydrated();
    await syncTimesheetFromJob("job-hours");
    await workspaceWritesSettled();
    const entry = getTimesheetsSnapshot().entries.find((row) => row.jobId === "job-hours");
    assert.ok(entry, "timesheet row missing");
    assert.deepEqual(hoursOnServer(), { job: 14, sheet: 14 });

    shop.controls.failJobSave = true;
    const failedJob = await correctFinishedVisitHours(entry.id, 2);
    await workspaceWritesSettled();
    assert.equal(failedJob.ok, false);
    assert.match(failedJob.ok ? "" : failedJob.reason, /save/i);
    assert.deepEqual(hoursOnServer(), { job: 14, sheet: 14 });

    unmountAll();
    resetWorkspace();
    browser.localStorage.clear();
    await open("/timesheets");
    await ensureTimesheetsHydrated();
    const reloaded = getTimesheetsSnapshot().entries.find((row) => row.jobId === "job-hours");
    assert.ok(reloaded, "timesheet row missing after reload");
    const retried = await correctFinishedVisitHours(reloaded.id, 2);
    await workspaceWritesSettled();
    assert.equal(retried.ok, true);
    assert.deepEqual(hoursOnServer(), { job: 2, sheet: 2 });

    const two = shop.tables.jobs.find((row) => row.id === "job-hours")!;
    two.on_site_accumulated_ms = fourteen;
    const visits = two.visits as Array<{ stretches?: Array<{ toMs?: number }> }>;
    if (visits[0]?.stretches?.[0]) visits[0].stretches[0].toMs = fourteen;
    const sheet = rows.find((row) => row.job_id === "job-hours");
    if (sheet) {
      sheet.hours = 14;
      sheet.duration_ms = fourteen;
    }
    unmountAll();
    resetWorkspace();
    browser.localStorage.clear();
    await open("/timesheets");
    await ensureTimesheetsHydrated();
    const again = getTimesheetsSnapshot().entries.find((row) => row.jobId === "job-hours");
    assert.ok(again, "timesheet row missing before timesheet failure");
    failTimesheet.current = true;
    const failedSheet = await correctFinishedVisitHours(again.id, 2);
    await workspaceWritesSettled();
    assert.equal(failedSheet.ok, false);
    assert.deepEqual(hoursOnServer(), { job: 14, sheet: 14 });
  });
});
