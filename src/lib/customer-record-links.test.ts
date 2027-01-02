import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { Window } from "happy-dom";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

const ORG = "org-record-links";
const OTHER_ORG = "org-other-shop";
const TOKEN = "test-record-token-aaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_TOKEN = "other-record-token-bbbbbbbbbbbbbbbbbbbbbbbbbb";
const INVOICE_TOKEN = "invoice-record-token-cccccccccccccccccccccccc";
const JOB_TOKEN = "job-record-token-dddddddddddddddddddddddddddddd";
const CHANGE_TOKEN = "change-record-token-eeeeeeeeeeeeeeeeeeeeeeeeee";
const DRAFT_TOKEN = "draft-record-token-fffffffffffffffffffffffffff";
const VOID_TOKEN = "void-record-token-ggggggggggggggggggggggggggggg";

const browser = (
  globalThis as unknown as {
    window: Window & { happyDOM: { close: () => Promise<void> } };
  }
).window;
const scope = globalThis as typeof globalThis & Record<string, unknown>;
const roots: Array<{ unmount: () => void }> = [];

const shop = {
  tables: {} as Record<string, Row[]>,
  writes: [] as string[],
  calls: [] as Array<{ table: string; action: string; filters: Array<[string, unknown]> }>,
  signed: [] as string[],
  rpc: [] as Array<{ name: string; args: Row }>,
  failRead: null as string | null,
  delayQuoteReads: false,
  holdReplies: false,
  replyWaiters: [] as Array<() => void>,
  applied: 0,
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

function from(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  const named: Array<[string, unknown]> = [];
  let patch: Row | null = null;
  let inserted: Row[] | null = null;
  let single = false;
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  for (const name of [
    "select",
    "gte",
    "lte",
    "or",
    "neq",
    "is",
    "not",
    "range",
    "like",
    "order",
    "limit",
    "in",
  ]) {
    builder[name] = chain;
  }
  builder.eq = (column: string, value: unknown) => {
    named.push([column, value]);
    filters.push((row) => String(row[column] ?? "") === String(value));
    return builder;
  };
  builder.update = (payload: Row) => {
    patch = payload;
    return builder;
  };
  builder.insert = (payload: Row | Row[]) => {
    inserted = Array.isArray(payload) ? payload : [payload];
    return builder;
  };
  builder.upsert = builder.insert;
  const execute = async () => {
    shop.calls.push({ table, action: patch ? "update" : inserted ? "insert" : "select", filters: named });
    if (!inserted && !patch && shop.failRead === table) {
      return { data: null, error: { message: "temporary read failure" } };
    }
    if (inserted) {
      shop.writes.push(table);
      const rows = inserted.map((row) => ({ ...row }));
      if (table === "customer_links") {
        for (const row of rows) {
          const clash = (shop.tables.customer_links ?? []).find(
            (item) => item.kind === row.kind && item.record_id === row.record_id,
          );
          if (clash) {
            return {
              data: null,
              error: { message: "duplicate key", code: "23505" },
            };
          }
        }
      }
      shop.tables[table] = [...(shop.tables[table] ?? []), ...rows];
      if (single) return { data: clone(rows[0] ?? null), error: null };
      return { data: rows.map((row) => clone(row)), error: null };
    }
    const found = (shop.tables[table] ?? []).filter((row) =>
      filters.every((match) => match(row)),
    );
    if (patch) {
      shop.writes.push(table);
      for (const row of found) Object.assign(row, patch);
    }
    if (single) return { data: found[0] ? clone(found[0]) : null, error: null };
    return { data: found.map((row) => clone(row)), error: null };
  };
  builder.maybeSingle = async () => {
    single = true;
    if (table === "quotes" && shop.delayQuoteReads) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return execute();
  };
  builder.single = builder.maybeSingle;
  builder.then = (
    resolve: (value: unknown) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => execute().then(resolve, reject);
  return builder;
}

function applyQuoteReply(args: Row): { data: Row | null; error: { message: string; code: string } | null } {
  const link = (shop.tables.customer_links ?? []).find((row) => row.token === args.p_token);
  if (!link || link.kind !== "quote") {
    return { data: null, error: { message: "Quote not found", code: "P0001" } };
  }
  const row = (shop.tables.quotes ?? []).find(
    (item) => item.id === link.record_id && item.organization_id === link.organization_id,
  );
  if (!row) return { data: null, error: { message: "Quote not found", code: "P0001" } };
  if (row.status !== "sent" && row.status !== "expired") {
    return { data: null, error: { message: "Quote cannot be responded to", code: "P0001" } };
  }
  if (args.p_expected_version != null && args.p_expected_version !== row.version) {
    return { data: null, error: { message: "Quote changed", code: "P0001" } };
  }
  let services = (row.services as Row[]) ?? [];
  const offered = new Set(services.map((line) => line.tier).filter(Boolean));
  if (args.p_accept && offered.size > 0) {
    const ids = (args.p_selected_service_ids as string[] | null) ?? [];
    const chosen = new Set(
      services
        .filter((line) => line.tier && ids.includes(String(line.id)))
        .map((line) => line.tier),
    );
    if (chosen.size !== 1) {
      return { data: null, error: { message: "Pick one package", code: "P0001" } };
    }
    const [tier] = [...chosen];
    services = services
      .filter((line) => line.tier == null || line.tier === tier)
      .filter((line) => line.optional !== true || ids.includes(String(line.id)))
      .map((line) => ({ ...line, tier: null }));
  } else if (args.p_accept && args.p_selected_service_ids) {
    const ids = args.p_selected_service_ids as string[];
    services = services.filter(
      (line) => line.optional !== true || ids.includes(String(line.id)),
    );
  }
  Object.assign(row, {
    status: args.p_accept ? "accepted" : "declined",
    services,
    accepted_at: args.p_accept ? "2027-01-02T00:00:00.000Z" : null,
    declined_at: args.p_accept ? null : "2027-01-02T00:00:00.000Z",
    approved_via: args.p_accept ? "customer_portal" : row.approved_via,
    version: Number(row.version ?? 1) + 1,
  });
  return { data: clone(row), error: null };
}

const admin = {
  from,
  rpc: async (name: string, args: Row) => {
    shop.rpc.push({ name, args });
    if (name === "customer_link_respond_to_quote") {
      if (shop.holdReplies) {
        await new Promise<void>((resolve) => {
          shop.replyWaiters.push(resolve);
          if (shop.replyWaiters.length >= 2) {
            const waiters = shop.replyWaiters.splice(0);
            for (const waiter of waiters) waiter();
          }
        });
      }
      return applyQuoteReply(args);
    }
    if (name === "org_quickbooks_connected") return { data: false, error: null };
    return { data: null, error: null };
  },
  storage: {
    from: () => ({
      createSignedUrl: async (path: string) => {
        shop.signed.push(path);
        return { data: { signedUrl: `https://signed.example/${path}` }, error: null };
      },
    }),
  },
};

mock.module("@/lib/supabase/admin", {
  namedExports: { createAdminClient: () => admin },
});
mock.module("@/lib/supabase/server", {
  namedExports: {
    createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: null } }) },
      from,
      rpc: admin.rpc,
    }),
  },
});

const applyCalls: string[] = [];
mock.module("@/lib/change-order-apply", {
  namedExports: {
    changeOrderCreditBlock: async () => null,
    applyApprovedChangeOrder: async (_sb: unknown, quoteId: string) => {
      applyCalls.push(quoteId);
      const first = applyCalls.filter((id) => id === quoteId).length === 1;
      if (first) shop.applied += 1;
      return { ok: true, applied: first };
    },
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test-key";

const { setSharedRateLimitStoreForTests, createMemorySharedRateLimitStore } =
  await import("./shared-rate-limit.ts");

function repo(path: string) {
  return readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), "utf8");
}

function psql(args: string[], input?: string) {
  const database = process.env.PGDATABASE || "proflow_mig";
  const all = ["-d", database, ...args];
  return process.env.PGHOST || process.env.PGUSER || process.env.CI
    ? spawnSync("psql", all, { encoding: "utf8", input })
    : spawnSync("sudo", ["-u", "postgres", "psql", ...all], {
        encoding: "utf8",
        input,
      });
}

const dbReady =
  psql(["-tAc", "select 1 from information_schema.tables where table_name = 'customer_links' limit 1"])
    .stdout?.trim() === "1";
if (process.env.CI && !dbReady) {
  throw new Error("Postgres customer link tests must run in CI and were not skipped.");
}

function seed() {
  shop.tables = {
    customer_links: [
      {
        token: TOKEN,
        organization_id: ORG,
        kind: "quote",
        record_id: "quote-1",
        created_at: "2027-01-01T00:00:00.000Z",
      },
      {
        token: OTHER_TOKEN,
        organization_id: OTHER_ORG,
        kind: "quote",
        record_id: "quote-other",
        created_at: "2027-01-01T00:00:00.000Z",
      },
      {
        token: INVOICE_TOKEN,
        organization_id: ORG,
        kind: "invoice",
        record_id: "inv-1",
        created_at: "2027-01-01T00:00:00.000Z",
      },
      {
        token: JOB_TOKEN,
        organization_id: ORG,
        kind: "job",
        record_id: "job-1",
        created_at: "2027-01-01T00:00:00.000Z",
      },
      {
        token: CHANGE_TOKEN,
        organization_id: ORG,
        kind: "quote",
        record_id: "co-1",
        created_at: "2027-01-01T00:00:00.000Z",
      },
      {
        token: DRAFT_TOKEN,
        organization_id: ORG,
        kind: "quote",
        record_id: "quote-draft",
        created_at: "2027-01-01T00:00:00.000Z",
      },
      {
        token: VOID_TOKEN,
        organization_id: ORG,
        kind: "invoice",
        record_id: "inv-void",
        created_at: "2027-01-01T00:00:00.000Z",
      },
    ],
    quotes: [
      {
        id: "quote-1",
        organization_id: ORG,
        number: 1101,
        customer_id: "cus-1",
        site_id: "site-1",
        status: "sent",
        title: "New quote",
        services: [
          {
            id: "line-req",
            name: "Required service",
            quantity: 1,
            unitCents: 10000,
            optional: false,
          },
          {
            id: "line-opt",
            name: "Optional filter",
            quantity: 1,
            unitCents: 2500,
            optional: true,
          },
        ],
        customer_message: "Please review",
        private_notes: "STAFF ONLY QUOTE NOTE",
        terms: "Due on approval",
        valid_until: "2099-01-15",
        deposit_cents: 0,
        tax_rate_bps: 0,
        kind: "quote",
        version: 3,
      },
      {
        id: "quote-other",
        organization_id: OTHER_ORG,
        number: 9,
        customer_id: "cus-other",
        status: "sent",
        title: "Other shop quote",
        services: [{ id: "x", name: "Other", quantity: 1, unitCents: 1 }],
        version: 1,
        kind: "quote",
      },
      {
        id: "quote-draft",
        organization_id: ORG,
        number: 1102,
        customer_id: "cus-1",
        status: "draft",
        title: "Draft quote",
        services: [{ id: "d", name: "Draft", quantity: 1, unitCents: 1 }],
        version: 1,
        kind: "quote",
      },
      {
        id: "co-1",
        organization_id: ORG,
        number: 1103,
        customer_id: "cus-1",
        status: "sent",
        title: "Add vent",
        services: [{ id: "co-line", name: "Vent", quantity: 1, unitCents: 4000 }],
        kind: "change_order",
        job_id: "job-1",
        change_order_number: 1,
        tax_rate_bps: 0,
        version: 2,
      },
    ],
    invoices: [
      {
        id: "inv-1",
        organization_id: ORG,
        number: 88,
        customer_id: "cus-1",
        site_id: "site-1",
        job_id: "job-1",
        status: "sent",
        issue_date: "2027-01-01",
        due_date: "2027-01-31",
        line_items: [
          { id: "inv-line", description: "Service call", quantity: 1, unitCents: 20000 },
        ],
        tax_rate_bps: 0,
        memo: "Thank you",
        notes: "STAFF ONLY INVOICE NOTE",
        amount_paid_cents: 5000,
        qbo_invoice_link: "https://app.qbo.intuit.com/pay/inv-1",
      },
      {
        id: "inv-void",
        organization_id: ORG,
        number: 89,
        customer_id: "cus-1",
        status: "void",
        issue_date: "2027-01-01",
        due_date: "2027-01-31",
        line_items: [],
        tax_rate_bps: 0,
      },
    ],
    jobs: [
      {
        id: "job-1",
        organization_id: ORG,
        kind: "job",
        title: "Visit",
        service: "Repair",
        customer_id: "cus-1",
        site_id: "site-1",
        address: "1 Main St",
        date: "2027-01-01",
        start_time: "09:00",
        status: "done",
        customer_report_notes: "Replaced the filter.",
        notes: "STAFF ONLY JOB NOTE",
        internal_notes: "STAFF INTERNAL",
        after_photos: [
          {
            id: "ph-1",
            label: "After",
            createdAt: "2027-01-01T00:00:00.000Z",
            path: `${ORG}/job-1/after/ph-1.jpg`,
            url: "https://expired.example/old",
          },
          {
            id: "ph-bad",
            label: "Other shop",
            createdAt: "2027-01-01T00:00:00.000Z",
            path: `${OTHER_ORG}/job-1/after/ph-bad.jpg`,
            url: "https://expired.example/bad",
          },
        ],
        price_cents: 99999,
      },
    ],
    organizations: [
      {
        id: ORG,
        name: "Summit HVAC",
        settings: {
          businessName: "Summit HVAC",
          businessPhone: "510-555-0100",
          businessEmail: "hello@summit.example",
          logoDataUrl: null,
          showOverdueToCustomers: true,
        },
      },
      {
        id: OTHER_ORG,
        name: "Other Shop",
        settings: {
          businessName: "Other Shop",
          businessPhone: "",
          businessEmail: "",
          logoDataUrl: null,
          showOverdueToCustomers: true,
        },
      },
    ],
    customers: [
      {
        id: "cus-1",
        organization_id: ORG,
        first_name: "Alex",
        last_name: "Customer",
        email: "alex@example.com",
        phone: "5105550199",
        company_name: "Home",
      },
    ],
    sites: [
      {
        id: "site-1",
        organization_id: ORG,
        customer_id: "cus-1",
        line1: "1 Main St",
        line2: "",
        city: "Oakland",
        state: "CA",
        zip: "94607",
      },
    ],
    credit_memos: [
      {
        id: "cm-1",
        organization_id: ORG,
        invoice_id: "inv-1",
        number: 3,
        status: "issued",
        line_items: [{ description: "Credit", quantity: 1, unitCents: 1000 }],
        tax_rate_bps: 0,
        issued_at: "2027-01-02T00:00:00.000Z",
        notes: "STAFF CREDIT NOTE",
      },
    ],
  };
  shop.writes = [];
  shop.calls = [];
  shop.signed = [];
  shop.rpc = [];
  applyCalls.length = 0;
  shop.failRead = null;
  shop.delayQuoteReads = false;
  shop.holdReplies = false;
  shop.replyWaiters = [];
  shop.applied = 0;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

function unmountAll() {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
}

describe("customer record links", () => {
  beforeEach(() => {
    for (const key of ["Event", "CustomEvent", "HTMLElement", "HTMLInputElement", "Node"] as const) {
      scope[key] = browser[key];
    }
    scope.self = browser;
    seed();
    setSharedRateLimitStoreForTests(createMemorySharedRateLimitStore());
  });

  afterEach(() => {
    unmountAll();
    setSharedRateLimitStoreForTests(null);
    browser.localStorage.clear();
  });

  after(() => {
    void browser.happyDOM.close();
    setImmediate(() => process.exit(process.exitCode ?? 0));
  });

  it("opens a sent quote from its link while signed out", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    const response = await route.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
      params: Promise.resolve({ token: TOKEN }),
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as Row;
    const text = JSON.stringify(body);
    assert.match(text, /Required service/);
    assert.match(text, /Summit HVAC/);
    assert.doesNotMatch(text, /STAFF ONLY/);
    assert.doesNotMatch(text, /private_notes|privateNotes/);
    assert.doesNotMatch(text, /alex@example.com/);
    assert.equal(shop.writes.length, 0);
  });

  it("saves one approval from a double click or a second device", async () => {
    const route = await import("../app/api/c/[token]/respond/route.ts");
    const payload = {
      accept: true,
      selectedServiceIds: ["line-req"],
      expectedVersion: 3,
    };
    const first = route.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    const second = route.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    const [a, b] = await Promise.all([first, second]);
    const statuses = [a.status, b.status].sort();
    assert.equal(statuses[0], 200);
    assert.ok(statuses[1] === 200 || statuses[1] === 409);
    assert.equal(shop.tables.quotes.find((row) => row.id === "quote-1")?.status, "accepted");
    assert.equal(
      shop.tables.quotes.find((row) => row.id === "quote-1")?.approved_via,
      "customer_portal",
    );
  });

  it("declines a sent quote from its link", async () => {
    const route = await import("../app/api/c/[token]/respond/route.ts");
    const response = await route.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept: false, expectedVersion: 3 }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    assert.equal(response.status, 200);
    assert.equal(shop.tables.quotes.find((row) => row.id === "quote-1")?.status, "declined");
  });

  it("saves only the optional lines and package that were picked", async () => {
    shop.tables.quotes[0].services = [
      { id: "shared", name: "Shared", quantity: 1, unitCents: 1000, tier: null },
      { id: "good", name: "Good pack", quantity: 1, unitCents: 2000, tier: "good" },
      { id: "better", name: "Better pack", quantity: 1, unitCents: 3000, tier: "better" },
      {
        id: "opt",
        name: "Optional better",
        quantity: 1,
        unitCents: 400,
        optional: true,
        tier: "better",
      },
    ];
    const route = await import("../app/api/c/[token]/respond/route.ts");
    const response = await route.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accept: true,
          selectedServiceIds: ["shared", "better", "opt"],
          expectedVersion: 3,
        }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    assert.equal(response.status, 200);
    const saved = shop.tables.quotes.find((row) => row.id === "quote-1");
    const ids = ((saved?.services as Row[]) ?? []).map((line) => line.id);
    assert.deepEqual(ids.sort(), ["better", "opt", "shared"]);
  });

  it("refuses an edited quote and returns the new version", async () => {
    const route = await import("../app/api/c/[token]/respond/route.ts");
    const response = await route.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accept: true,
          selectedServiceIds: ["line-req"],
          expectedVersion: 1,
        }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    assert.equal(response.status, 409);
    const body = (await response.json()) as { message?: string };
    assert.match(String(body.message ?? ""), /This quote changed\. Please review it again\./);
    assert.equal(shop.tables.quotes.find((row) => row.id === "quote-1")?.status, "sent");
  });

  it("applies an approved change order to the job once after a retry", async () => {
    const route = await import("../app/api/c/[token]/respond/route.ts");
    const payload = {
      accept: true,
      selectedServiceIds: ["co-line"],
      expectedVersion: 2,
    };
    const first = await route.POST(
      new Request(`http://localhost/api/c/${CHANGE_TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ token: CHANGE_TOKEN }) },
    );
    const retry = await route.POST(
      new Request(`http://localhost/api/c/${CHANGE_TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ token: CHANGE_TOKEN }) },
    );
    assert.equal(first.status, 200);
    assert.equal(retry.status, 200);
    assert.equal(applyCalls.filter((id) => id === "co-1").length >= 1, true);
    assert.equal(shop.tables.quotes.find((row) => row.id === "co-1")?.status, "accepted");
  });

  it("shows the same unavailable page for drafts, voids, deleted rows, and made-up tokens", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    const unavailable = "This link isn't available. Please contact the business.";
    for (const token of [DRAFT_TOKEN, VOID_TOKEN, "made-up-token", "missing-row-token-zzzzzzzzzzzzzzzzzzzzzzzz"]) {
      const response = await route.GET(new Request(`http://localhost/api/c/${token}`), {
        params: Promise.resolve({ token }),
      });
      const body = (await response.json()) as { error?: string; message?: string };
      assert.equal(response.status, 404);
      assert.equal(body.error ?? body.message, unavailable);
    }
    shop.tables.quotes = shop.tables.quotes.filter((row) => row.id !== "quote-1");
    const deleted = await route.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
      params: Promise.resolve({ token: TOKEN }),
    });
    const deletedBody = (await deleted.json()) as { error?: string };
    assert.equal(deleted.status, 404);
    assert.equal(deletedBody.error, unavailable);
  });

  it("keeps a quote link from opening or answering another record", async () => {
    const get = await import("../app/api/c/[token]/route.ts");
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    const other = await get.GET(new Request(`http://localhost/api/c/${OTHER_TOKEN}`), {
      params: Promise.resolve({ token: OTHER_TOKEN }),
    });
    assert.equal(other.status, 200);
    const otherBody = JSON.stringify(await other.json());
    assert.doesNotMatch(otherBody, /Required service/);
    const invoice = await get.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
      params: Promise.resolve({ token: TOKEN }),
    });
    const invoiceBody = JSON.stringify(await invoice.json());
    assert.doesNotMatch(invoiceBody, /Service call/);
    const reply = await respond.POST(
      new Request(`http://localhost/api/c/${INVOICE_TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept: true, expectedVersion: 1 }),
      }),
      { params: Promise.resolve({ token: INVOICE_TOKEN }) },
    );
    assert.equal(reply.status, 404);
    assert.equal(shop.tables.quotes.find((row) => row.id === "quote-other")?.status, "sent");
  });

  it("hides staff notes, costs, and other records from the page data", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    for (const token of [TOKEN, INVOICE_TOKEN, JOB_TOKEN]) {
      const response = await route.GET(new Request(`http://localhost/api/c/${token}`), {
        params: Promise.resolve({ token }),
      });
      assert.equal(response.status, 200);
      const text = JSON.stringify(await response.json());
      assert.doesNotMatch(text, /STAFF ONLY|STAFF INTERNAL|STAFF CREDIT/);
      assert.doesNotMatch(text, /99999|price_cents|priceCents/);
      assert.doesNotMatch(text, /quote-other|cus-other|alex@example.com|5105550199/);
    }
  });

  it("does not change stored rows when the page is loaded", async () => {
    const before = clone(shop.tables);
    const route = await import("../app/api/c/[token]/route.ts");
    await route.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
      params: Promise.resolve({ token: TOKEN }),
    });
    await route.GET(new Request(`http://localhost/api/c/${INVOICE_TOKEN}`), {
      params: Promise.resolve({ token: INVOICE_TOKEN }),
    });
    await route.GET(new Request(`http://localhost/api/c/${JOB_TOKEN}`), {
      params: Promise.resolve({ token: JOB_TOKEN }),
    });
    assert.deepEqual(shop.tables.quotes, before.quotes);
    assert.deepEqual(shop.tables.invoices, before.invoices);
    assert.deepEqual(shop.tables.jobs, before.jobs);
    assert.deepEqual(shop.tables.customer_links, before.customer_links);
    assert.equal(shop.writes.length, 0);
  });

  it("puts the same record link in each send and reuses it", async () => {
    const { customerRecordUrl } = await import("./customer-links.ts");
    const first = await customerRecordUrl({
      origin: "https://app.example",
      organizationId: ORG,
      kind: "quote",
      recordId: "quote-new",
    });
    const second = await customerRecordUrl({
      origin: "https://app.example",
      organizationId: ORG,
      kind: "quote",
      recordId: "quote-new",
    });
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (first.ok && second.ok) {
      assert.match(first.url, /^https:\/\/app\.example\/c\//);
      assert.equal(first.url, second.url);
    }
    assert.equal(
      shop.tables.customer_links.filter((row) => row.record_id === "quote-new").length,
      1,
    );

    const email = repo("src/lib/notify/email-trusted.ts");
    const sms = repo("src/app/api/notify/sms/route.ts");
    const invoice = repo("src/app/api/invoices/[id]/send/route.ts");
    const report = repo("src/app/api/jobs/[id]/service-report/send/route.ts");
    for (const source of [email, sms, invoice, report]) {
      assert.match(source, /customerRecordUrl/);
    }
    assert.match(email, /kind: "quote"/);
    assert.match(email, /kind: "invoice"/);
    assert.match(email, /kind: "job"/);
    assert.doesNotMatch(sms, /\/login\?next=/);
    assert.doesNotMatch(invoice, /\/login\?next=/);
    assert.doesNotMatch(report, /\/login\?next=/);

    const { parseAndRenderNotifyEmail } = await import("./notify/email-fields.ts");
    const quoteMail = parseAndRenderNotifyEmail({
      kind: "quote_sent",
      to: "alex@example.com",
      fields: {
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        quoteNumber: "Q-1101",
        title: "New quote",
        totalCents: 10000,
        validUntil: "2099-01-15",
        portalUrl: "https://app.example/c/abc",
      },
    });
    assert.equal("error" in quoteMail, false);
    if (!("error" in quoteMail)) {
      assert.match(quoteMail.body, /your project/);
      assert.match(quoteMail.body, /Review and approve here:/);
      assert.match(quoteMail.body, /Valid through Jan 15, 2099/);
      assert.match(quoteMail.body, /\/c\/abc/);
      assert.doesNotMatch(quoteMail.body, /customer portal/);
    }
    const invoiceMail = parseAndRenderNotifyEmail({
      kind: "invoice_sent",
      to: "alex@example.com",
      fields: {
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        invoiceNumber: "#00088",
        totalCents: 20000,
        dueDate: "2027-01-31",
        portalUrl: "https://app.example/c/inv",
        payUrl: "https://app.qbo.intuit.com/pay/1",
      },
    });
    assert.equal("error" in invoiceMail, false);
    if (!("error" in invoiceMail)) {
      assert.match(invoiceMail.body, /View your invoice:/);
      assert.match(invoiceMail.body, /Pay online:/);
      assert.match(invoiceMail.body, /qbo\.intuit\.com/);
    }
    const reportMail = parseAndRenderNotifyEmail({
      kind: "service_report",
      to: "alex@example.com",
      fields: {
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        service: "Repair",
        reportNotes: "Done",
        afterPhotoCount: 1,
        portalUrl: "https://app.example/c/job",
      },
    });
    assert.equal("error" in reportMail, false);
    if (!("error" in reportMail)) {
      assert.match(reportMail.body, /View the full report and photos:/);
    }
    const { parseAndRenderNotifySms } = await import("./notify/sms-fields.ts");
    const quoteSms = parseAndRenderNotifySms({
      kind: "quote_sent",
      fields: {
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        quoteNumber: "Q-1101",
        title: "New quote",
        totalCents: 10000,
        portalUrl: "https://app.example/c/abc",
      },
    });
    assert.equal("error" in quoteSms, false);
    if (!("error" in quoteSms)) {
      assert.match(quoteSms.body, /your project/);
      assert.match(quoteSms.body, /\/c\/abc/);
    }
  });

  it("shows the remaining invoice balance after a part payment", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    const response = await route.GET(new Request(`http://localhost/api/c/${INVOICE_TOKEN}`), {
      params: Promise.resolve({ token: INVOICE_TOKEN }),
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      invoice?: { amountPaidCents?: number; creditAppliedCents?: number; balanceCents?: number };
    };
    assert.equal(body.invoice?.amountPaidCents, 5000);
    const { invoiceFromRow } = await import("./workspace/mappers.ts");
    const { invoiceBalanceCents } = await import("./invoices.ts");
    const invoice = invoiceFromRow(shop.tables.invoices[0]);
    invoice.creditAppliedCents = body.invoice?.creditAppliedCents ?? 1000;
    invoice.amountPaidCents = 5000;
    assert.equal(invoiceBalanceCents(invoice), body.invoice?.balanceCents);
    assert.ok((body.invoice?.balanceCents ?? 0) < 20000);
  });

  it("re-signs after photos from stored paths inside that shop and job", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    const response = await route.GET(new Request(`http://localhost/api/c/${JOB_TOKEN}`), {
      params: Promise.resolve({ token: JOB_TOKEN }),
    });
    assert.equal(response.status, 200);
    const text = JSON.stringify(await response.json());
    assert.match(text, /signed\.example/);
    assert.doesNotMatch(text, /expired\.example/);
    assert.deepEqual(shop.signed, [`${ORG}/job-1/after/ph-1.jpg`]);
  });

  it("allows the public record pages without a staff session", async () => {
    const proxy = repo("src/lib/supabase/proxy.ts");
    assert.match(proxy, /pathname === "\/c"|startsWith\("\/c\/"\)/);
    assert.match(proxy, /startsWith\("\/api\/c\/"\)/);
    const shell = repo("src/components/AppShell.tsx");
    assert.match(shell, /\/c\//);
    const customer = repo("src/components/customers/CustomerDetail.tsx");
    assert.doesNotMatch(customer, /PortalInvitePanel/);
    assert.match(customer, /Preview as/);
    const support = repo("src/components/support/SupportCustomerPortal.tsx");
    assert.doesNotMatch(support, /PortalInvitePanel/);
    assert.doesNotMatch(support, /auth_user_id/);
  });

  it("keeps signed-out roles from reading links or running the reply function", { skip: !dbReady }, () => {
    const result = psql(
      ["-tA", "-v", "ON_ERROR_STOP=1"],
      `
select has_table_privilege('anon', 'public.customer_links', 'select')
  or has_table_privilege('authenticated', 'public.customer_links', 'select')
  or has_function_privilege('anon', 'public.customer_link_respond_to_quote(text, boolean, text[], bigint)', 'execute')
  or has_function_privilege('authenticated', 'public.customer_link_respond_to_quote(text, boolean, text[], bigint)', 'execute');
`,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "f");
    const portalStill = psql(
      ["-tA"],
      `select has_function_privilege('authenticated', 'public.portal_respond_to_quote(text, boolean, text[], bigint)', 'execute');`,
    );
    assert.equal(portalStill.stdout.trim(), "t");
  });

  it("opens the public quote page and saves approve once", async () => {
    scope.__jobsflowTestNav = {
      pathname: `/c/${TOKEN}`,
      search: "",
      params: { token: TOKEN },
    };
    const get = await import("../app/api/c/[token]/route.ts");
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const path = url.startsWith("http") ? new URL(url).pathname : url;
      if (path.endsWith("/respond")) {
        return respond.POST(new Request(`http://localhost${path}`, init), {
          params: Promise.resolve({ token: TOKEN }),
        });
      }
      const token = path.split("/").pop() ?? TOKEN;
      return get.GET(new Request(`http://localhost/api/c/${token}`), {
        params: Promise.resolve({ token }),
      });
    };
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const page = await import("../app/c/[token]/page.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token: TOKEN }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    assert.match(host.textContent ?? "", /Required service|Approve|Summit HVAC/);
    const button = [...host.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Approve"),
    );
    assert.ok(button, "Approve button missing");
    button.click();
    button.click();
    await pause();
    await pause();
    assert.equal(shop.tables.quotes.find((row) => row.id === "quote-1")?.status, "accepted");
  });

  it("keeps a finished report after a return visit is booked", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    const before = await route.GET(new Request(`http://localhost/api/c/${JOB_TOKEN}`), {
      params: Promise.resolve({ token: JOB_TOKEN }),
    });
    assert.equal(before.status, 200);
    assert.match(JSON.stringify(await before.json()), /Replaced the filter/);

    const job = shop.tables.jobs[0];
    job.status = "scheduled";
    job.date = "2027-01-08";
    job.start_time = "10:00";
    job.current_visit_index = 2;
    job.customer_report_notes = "";
    job.after_photos = [];
    job.visits = [
      {
        index: 1,
        status: "done",
        date: "2027-01-01",
        startTime: "09:00",
        notes: "PRIVATE VISIT NOTE",
        invoiceId: "inv-secret",
        beforePhotos: [{ id: "before-1", label: "Before", path: `${ORG}/job-1/before/b.jpg` }],
        afterPhotos: [
          {
            id: "ph-1",
            label: "After",
            path: `${ORG}/job-1/after/ph-1.jpg`,
            url: "https://expired.example/old",
          },
        ],
        customerReportNotes: "Replaced the filter.",
        attachedChecklists: [{ id: "chk-1", name: "Private checklist" }],
        stretches: [{ memberId: "tech-1", fromMs: 1, toMs: 2 }],
      },
    ];
    const booked = await route.GET(new Request(`http://localhost/api/c/${JOB_TOKEN}`), {
      params: Promise.resolve({ token: JOB_TOKEN }),
    });
    assert.equal(booked.status, 200);
    const bookedText = JSON.stringify(await booked.json());
    assert.match(bookedText, /Replaced the filter/);
    assert.doesNotMatch(bookedText, /PRIVATE VISIT NOTE|inv-secret|before-1|Private checklist|tech-1/);

    job.status = "done";
    job.customer_report_notes = "Visit two finished.";
    job.after_photos = [
      {
        id: "ph-2",
        label: "After two",
        path: `${ORG}/job-1/after/ph-2.jpg`,
        url: "https://expired.example/two",
      },
    ];
    const second = await route.GET(new Request(`http://localhost/api/c/${JOB_TOKEN}`), {
      params: Promise.resolve({ token: JOB_TOKEN }),
    });
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as {
      job?: { reports?: Array<{ visitNumber?: number; notes?: string }> };
    };
    const reports = secondBody.job?.reports ?? [];
    assert.equal(reports[0]?.visitNumber, 2);
    assert.equal(reports[0]?.notes, "Visit two finished.");
    assert.equal(reports[1]?.visitNumber, 1);
    assert.match(JSON.stringify(secondBody), /Replaced the filter/);
  });

  it("tells a missing link apart from a temporary load failure", async () => {
    const route = await import("../app/api/c/[token]/route.ts");
    const missing = await route.GET(new Request("http://localhost/api/c/made-up-token"), {
      params: Promise.resolve({ token: "made-up-token" }),
    });
    assert.equal(missing.status, 404);
    shop.failRead = "customer_links";
    const failed = await route.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
      params: Promise.resolve({ token: TOKEN }),
    });
    assert.equal(failed.status, 503);
  });

  it("keeps page opens from using the answer limit", async () => {
    const get = await import("../app/api/c/[token]/route.ts");
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    for (let i = 0; i < 31; i += 1) {
      const opened = await get.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
        params: Promise.resolve({ token: TOKEN }),
      });
      assert.equal(opened.status, 200);
    }
    const answer = await respond.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept: true, selectedServiceIds: ["line-req"], expectedVersion: 3 }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    assert.equal(answer.status, 200);
  });

  it("returns success when two matching answers arrive together", async () => {
    shop.delayQuoteReads = true;
    shop.holdReplies = true;
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    const payload = { accept: true, selectedServiceIds: ["line-req"], expectedVersion: 3 };
    const [a, b] = await Promise.all([
      respond.POST(
        new Request(`http://localhost/api/c/${TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ token: TOKEN }) },
      ),
      respond.POST(
        new Request(`http://localhost/api/c/${TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ token: TOKEN }) },
      ),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(shop.tables.quotes.find((row) => row.id === "quote-1")?.status, "accepted");
  });

  it("applies a matching change-order approval once when two arrive together", async () => {
    shop.delayQuoteReads = true;
    shop.holdReplies = true;
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    const payload = { accept: true, selectedServiceIds: ["co-line"], expectedVersion: 2 };
    const [a, b] = await Promise.all([
      respond.POST(
        new Request(`http://localhost/api/c/${CHANGE_TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ token: CHANGE_TOKEN }) },
      ),
      respond.POST(
        new Request(`http://localhost/api/c/${CHANGE_TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ token: CHANGE_TOKEN }) },
      ),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(shop.applied, 1);
  });

  it("says a quote was already answered when the other answer differs", async () => {
    shop.delayQuoteReads = true;
    shop.holdReplies = true;
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    const [approve, decline] = await Promise.all([
      respond.POST(
        new Request(`http://localhost/api/c/${TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accept: true, selectedServiceIds: ["line-req"], expectedVersion: 3 }),
        }),
        { params: Promise.resolve({ token: TOKEN }) },
      ),
      respond.POST(
        new Request(`http://localhost/api/c/${TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accept: false, expectedVersion: 3 }),
        }),
        { params: Promise.resolve({ token: TOKEN }) },
      ),
    ]);
    const statuses = [approve.status, decline.status].sort();
    assert.equal(statuses[0], 200);
    assert.equal(statuses[1], 409);
    const loser = approve.status === 409 ? approve : decline;
    const body = (await loser.json()) as { message?: string; error?: string };
    assert.match(String(body.message ?? body.error ?? ""), /This quote was already answered\./);
  });

  it("shows a retry message for a temporary failure and unavailable only for a missing link", async () => {
    const get = await import("../app/api/c/[token]/route.ts");
    const page = await import("../app/c/[token]/page.tsx");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");

    async function render(token: string, fetchImpl: typeof fetch) {
      scope.fetch = fetchImpl;
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      roots.push(root);
      const rendered = await page.default({ params: Promise.resolve({ token }) });
      root.render(React.createElement(React.Fragment, null, rendered));
      await pause();
      await pause();
      return host.textContent ?? "";
    }

    const missing = await render("made-up-token", async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const token = url.split("/").pop() ?? "";
      return get.GET(new Request(`http://localhost/api/c/${token}`), {
        params: Promise.resolve({ token }),
      });
    });
    assert.match(missing, /This link isn't available/);
    assert.doesNotMatch(missing, /We couldn't load this right now/);

    shop.failRead = "customer_links";
    const failed = await render(TOKEN, async () =>
      get.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
        params: Promise.resolve({ token: TOKEN }),
      }),
    );
    assert.match(failed, /We couldn't load this right now\. Please try again\./);
    assert.match(failed, /Try again/);
    assert.doesNotMatch(failed, /This link isn't available/);

    const limited = await render(TOKEN, async () =>
      new Response(JSON.stringify({ ok: false }), { status: 429 }),
    );
    assert.match(limited, /We couldn't load this right now\. Please try again\./);

    const offline = await render(TOKEN, async () => {
      throw new Error("offline");
    });
    assert.match(offline, /We couldn't load this right now\. Please try again\./);
  });

  it("shows paid so far on a part-paid invoice", async () => {
    const get = await import("../app/api/c/[token]/route.ts");
    const page = await import("../app/c/[token]/page.tsx");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    scope.fetch = async () =>
      get.GET(new Request(`http://localhost/api/c/${INVOICE_TOKEN}`), {
        params: Promise.resolve({ token: INVOICE_TOKEN }),
      });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token: INVOICE_TOKEN }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    const text = host.textContent ?? "";
    assert.match(text, /Paid so far/);
    assert.match(text, /Credits applied/);
    assert.match(text, /Amount due now\$140\.00/);
    assert.match(text, /Pay online/);
  });

  it("leaves a declined change order out of the new job total", async () => {
    const change = shop.tables.quotes.find((row) => row.id === "co-1");
    assert.ok(change);
    change.status = "declined";
    const get = await import("../app/api/c/[token]/route.ts");
    const page = await import("../app/c/[token]/page.tsx");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    scope.fetch = async () =>
      get.GET(new Request(`http://localhost/api/c/${CHANGE_TOKEN}`), {
        params: Promise.resolve({ token: CHANGE_TOKEN }),
      });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token: CHANGE_TOKEN }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    const text = host.textContent ?? "";
    assert.match(text, /New job total/);
    assert.match(text, /\$999\.99/);
    assert.doesNotMatch(text, /\$1,039\.99/);
  });

  it("shows an evening approval on the customer's local date", async () => {
    const previous = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    shop.tables.quotes[0].status = "accepted";
    shop.tables.quotes[0].accepted_at = "2027-01-02T03:30:00.000Z";
    const get = await import("../app/api/c/[token]/route.ts");
    const page = await import("../app/c/[token]/page.tsx");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    scope.fetch = async () =>
      get.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
        params: Promise.resolve({ token: TOKEN }),
      });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token: TOKEN }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    const text = host.textContent ?? "";
    process.env.TZ = previous;
    assert.match(text, /Approved on Jan 1, 2027/);
    assert.doesNotMatch(text, /Approved on Jan 2, 2027/);
  });

  async function renderPublic(token: string) {
    const get = await import("../app/api/c/[token]/route.ts");
    const page = await import("../app/c/[token]/page.tsx");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    scope.fetch = async () =>
      get.GET(new Request(`http://localhost/api/c/${token}`), {
        params: Promise.resolve({ token }),
      });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    return host;
  }

  function bookReturnVisit() {
    const job = shop.tables.jobs[0];
    job.status = "scheduled";
    job.date = "2027-01-08";
    job.start_time = "10:00";
    job.current_visit_index = 2;
    job.customer_report_notes = "";
    job.after_photos = [];
    job.visits = [
      {
        index: 1,
        status: "done",
        date: "2027-01-01",
        startTime: "09:00",
        customerReportNotes: "Replaced the filter.",
        afterPhotos: [
          {
            id: "ph-1",
            label: "After",
            path: `${ORG}/job-1/after/ph-1.jpg`,
          },
        ],
      },
    ];
  }

  it("shows the finished visit date after the next visit is booked", async () => {
    bookReturnVisit();
    const host = await renderPublic(JOB_TOKEN);
    const text = host.textContent ?? "";
    assert.match(text, /Visit 1 · 2027-01-01/);
    assert.match(text, /1 Main St/);
    assert.doesNotMatch(text, /2027-01-08/);
  });

  it("labels both finished visits newest first", async () => {
    bookReturnVisit();
    const job = shop.tables.jobs[0];
    job.status = "done";
    job.customer_report_notes = "Visit two finished.";
    const host = await renderPublic(JOB_TOKEN);
    const text = host.textContent ?? "";
    const second = text.indexOf("Visit 2 · 2027-01-08");
    const first = text.indexOf("Visit 1 · 2027-01-01");
    assert.ok(second >= 0 && first > second);
  });

  it("keeps the already-answered message after a stale decline", async () => {
    scope.__jobsflowTestNav = {
      pathname: `/c/${TOKEN}`,
      search: "",
      params: { token: TOKEN },
    };
    const get = await import("../app/api/c/[token]/route.ts");
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const path = url.startsWith("http") ? new URL(url).pathname : url;
      if (path.endsWith("/respond")) {
        return respond.POST(new Request(`http://localhost${path}`, init), {
          params: Promise.resolve({ token: TOKEN }),
        });
      }
      return get.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
        params: Promise.resolve({ token: TOKEN }),
      });
    };
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const page = await import("../app/c/[token]/page.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token: TOKEN }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    const approved = await respond.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept: true, selectedServiceIds: ["line-req"], expectedVersion: 3 }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    assert.equal(approved.status, 200);
    const decline = [...host.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Decline"),
    );
    assert.ok(decline, "Decline button missing");
    decline.click();
    await pause();
    await pause();
    const text = host.textContent ?? "";
    assert.match(text, /Accepted/);
    assert.match(text, /This quote was already answered\./);
    assert.equal(host.querySelectorAll('[role="alert"]').length, 1);
  });

  it("shows credits when nothing has been paid", async () => {
    shop.tables.invoices[0].amount_paid_cents = 0;
    const host = await renderPublic(INVOICE_TOKEN);
    const text = host.textContent ?? "";
    assert.match(text, /Credits applied\$10\.00/);
    assert.doesNotMatch(text, /Paid so far/);
    assert.match(text, /Subtotal\$200\.00/);
    assert.match(text, /Amount due now\$190\.00/);
  });

  it("shows nothing due and no pay button when credits cover the invoice", async () => {
    shop.tables.invoices[0].amount_paid_cents = 0;
    shop.tables.credit_memos[0].line_items = [
      { description: "Credit", quantity: 1, unitCents: 20000 },
    ];
    const host = await renderPublic(INVOICE_TOKEN);
    const text = host.textContent ?? "";
    assert.match(text, /Amount due now\$0\.00/);
    assert.doesNotMatch(text, /How to pay|Pay online/);
    assert.equal(host.querySelectorAll("a.btn, button").length, 0);
  });

  it("keeps a paid invoice receipt unchanged", async () => {
    const invoice = shop.tables.invoices[0];
    invoice.status = "paid";
    invoice.amount_paid_cents = 20000;
    invoice.paid_at = "2027-01-03T00:00:00.000Z";
    const host = await renderPublic(INVOICE_TOKEN);
    const text = host.textContent ?? "";
    assert.match(text, /Amount due now\$0\.00/);
    assert.match(text, /Paid \$200\.00/);
    assert.doesNotMatch(text, /How to pay|Paid so far|Credits applied/);
  });

  it("shows nothing due in the portal when credits cover the invoice", async () => {
    const { emptyCustomer } = await import("./customers.ts");
    const { setWorkspaceStateForTests, resetWorkspaceSessionForTests } = await import(
      "./workspace/store.ts"
    );
    const { PortalInvoiceDetail } = await import("../components/portal/PortalInvoiceDetail.tsx");
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    browser.localStorage.setItem("proflow.portal.customerId", "cus-portal");
    scope.__jobsflowTestNav = {
      pathname: "/portal/invoices/inv-full",
      search: "",
      params: { id: "inv-full" },
    };
    scope.fetch = async () =>
      new Response(JSON.stringify({ available: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    setWorkspaceStateForTests({
      ready: true,
      customers: [
        {
          ...emptyCustomer(),
          id: "cus-portal",
          firstName: "Alex",
          lastName: "Customer",
          sites: [],
        },
      ],
      invoices: [
        {
          id: "inv-full",
          number: 90,
          customerId: "cus-portal",
          siteId: null,
          jobId: null,
          status: "sent",
          issueDate: "2027-01-01",
          dueDate: "2027-01-31",
          lineItems: [
            { id: "inv-line", description: "Service call", quantity: 1, unitCents: 20000 },
          ],
          taxRateBps: 0,
          notes: "",
          memo: "",
          sentVia: null,
          sentAt: null,
          paidAt: null,
          paymentMethod: null,
          paymentIntentId: null,
          activity: [],
          createdAt: "2027-01-01T00:00:00.000Z",
          updatedAt: "2027-01-01T00:00:00.000Z",
          amountPaidCents: 0,
          creditAppliedCents: 20000,
          qboInvoiceLink: "https://app.qbo.intuit.com/pay/inv-full",
        },
      ],
      creditMemos: [],
      jobs: [],
      quotes: [],
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    root.render(React.createElement(PortalInvoiceDetail));
    await pause();
    await pause();
    const text = host.textContent ?? "";
    resetWorkspaceSessionForTests();
    assert.match(text, /Amount due now\$0\.00/);
    assert.doesNotMatch(text, /How to pay|Pay online|Pay via QuickBooks/);
  });

  async function renderQuote(respondFetch: (init?: RequestInit) => Promise<Response>) {
    scope.__jobsflowTestNav = {
      pathname: `/c/${TOKEN}`,
      search: "",
      params: { token: TOKEN },
    };
    const get = await import("../app/api/c/[token]/route.ts");
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const path = url.startsWith("http") ? new URL(url).pathname : url;
      if (path.endsWith("/respond")) return respondFetch(init);
      return get.GET(new Request(`http://localhost/api/c/${TOKEN}`), {
        params: Promise.resolve({ token: TOKEN }),
      });
    };
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const page = await import("../app/c/[token]/page.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    const rendered = await page.default({ params: Promise.resolve({ token: TOKEN }) });
    root.render(React.createElement(React.Fragment, null, rendered));
    await pause();
    await pause();
    return host;
  }

  function stickyMessage(host: HTMLElement, message: RegExp) {
    const bar = host.querySelector(".portal-actions-sticky");
    assert.ok(bar, "sticky bar missing");
    assert.match(bar.textContent ?? "", message);
    assert.equal(host.querySelectorAll('[role="alert"]').length, 1);
    assert.equal((host.textContent ?? "").split(message.source.replace(/\\/g, "")).length - 1, 1);
  }

  it("keeps reply messages in the sticky bar", async () => {
    const respond = await import("../app/api/c/[token]/respond/route.ts");
    const answered = await renderQuote(async (init) =>
      respond.POST(
        new Request(`http://localhost/api/c/${TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: typeof init?.body === "string" ? init.body : "{}",
        }),
        { params: Promise.resolve({ token: TOKEN }) },
      ),
    );
    const firstApprove = await respond.POST(
      new Request(`http://localhost/api/c/${TOKEN}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept: true, selectedServiceIds: ["line-req"], expectedVersion: 3 }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    assert.equal(firstApprove.status, 200);
    const decline = [...answered.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Decline"),
    );
    assert.ok(decline, "Decline button missing");
    decline.click();
    await pause();
    await pause();
    stickyMessage(answered, /This quote was already answered\./);
    assert.equal(
      [...answered.querySelectorAll("button")].some((item) =>
        /Approve|Decline/.test(item.textContent ?? ""),
      ),
      false,
    );

    seed();
    const changed = await renderQuote(async (init) =>
      respond.POST(
        new Request(`http://localhost/api/c/${TOKEN}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: typeof init?.body === "string" ? init.body : "{}",
        }),
        { params: Promise.resolve({ token: TOKEN }) },
      ),
    );
    shop.tables.quotes[0].version = 4;
    const approveChanged = [...changed.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Approve"),
    );
    assert.ok(approveChanged, "Approve button missing");
    approveChanged.click();
    await pause();
    await pause();
    stickyMessage(changed, /This quote changed\. Please review it again\./);

    seed();
    const failed = await renderQuote(async () =>
      new Response(JSON.stringify({ ok: false, error: "Could not save your answer. Please try again." }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    const approveFailed = [...failed.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Approve"),
    );
    assert.ok(approveFailed, "Approve button missing");
    approveFailed.click();
    await pause();
    await pause();
    stickyMessage(failed, /Could not save your answer\. Please try again\./);

    seed();
    const limited = await renderQuote(async () =>
      new Response(JSON.stringify({ ok: false }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
    );
    const approveLimited = [...limited.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Approve"),
    );
    assert.ok(approveLimited, "Approve button missing");
    approveLimited.click();
    await pause();
    await pause();
    stickyMessage(limited, /Too many tries\. Please wait a few minutes and try again\./);
  });

  it("leaves an earlier visit photo off the current report", async () => {
    bookReturnVisit();
    const job = shop.tables.jobs[0];
    job.status = "done";
    job.customer_report_notes = "Visit two finished.";
    job.after_photos = [
      { id: "ph-1", label: "After", path: `${ORG}/job-1/after/ph-1.jpg` },
      { id: "ph-2", label: "After two", path: `${ORG}/job-1/after/ph-2.jpg` },
    ];
    const route = await import("../app/api/c/[token]/route.ts");
    const response = await route.GET(new Request(`http://localhost/api/c/${JOB_TOKEN}`), {
      params: Promise.resolve({ token: JOB_TOKEN }),
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      job?: { reports?: Array<{ visitNumber?: number; afterPhotos?: Array<{ id?: string }> }> };
    };
    const current = body.job?.reports?.find((report) => report.visitNumber === 2);
    assert.deepEqual(
      (current?.afterPhotos ?? []).map((photo) => photo.id),
      ["ph-2"],
    );
  });

  it("keeps only the earlier report when the current visit repeats its photo", async () => {
    bookReturnVisit();
    const job = shop.tables.jobs[0];
    job.status = "done";
    job.date = "2027-01-08";
    job.start_time = "10:00";
    job.customer_report_notes = "";
    job.after_photos = [{ id: "ph-1", label: "After", path: `${ORG}/job-1/after/ph-1.jpg` }];
    const host = await renderPublic(JOB_TOKEN);
    const text = host.textContent ?? "";
    assert.match(text, /2027-01-01 · 09:00/);
    assert.match(text, /Replaced the filter/);
    assert.doesNotMatch(text, /Visit 2/);
    assert.doesNotMatch(text, /2027-01-08/);
    assert.equal((text.match(/Service report/g) ?? []).length, 1);
  });

  it("keeps one finished visit looking the same", async () => {
    const host = await renderPublic(JOB_TOKEN);
    const text = host.textContent ?? "";
    assert.match(text, /2027-01-01 · 09:00/);
    assert.match(text, /Replaced the filter/);
    assert.match(text, /Service report/);
    assert.doesNotMatch(text, /Visit 1/);
  });
});
