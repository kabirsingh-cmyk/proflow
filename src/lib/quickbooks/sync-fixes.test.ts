import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer } from "../customers.ts";
import { emptyInvoice, sendInvoiceBatch, type Invoice } from "../invoices.ts";
import { deliverInvoiceSend } from "../invoice-send.ts";
import {
  resetWorkspace,
  setWorkspaceStateForTests,
} from "../workspace/store.ts";
import { qbQuery } from "./api.ts";
import { invoiceMarker } from "./invoice-body.ts";
import { sealJson } from "./crypto.ts";
import { importQuickBooksForOrg } from "./server-import.ts";
import { pushInvoiceToQuickBooks, pushPendingInvoices } from "./push.ts";
import { runQuickBooksSync } from "./run-sync.ts";
import type { QuickBooksTokenBundle } from "./types.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;

const ORG = "11111111-1111-1111-1111-111111111111";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function matches(row: Row, filters: Array<(row: Row) => boolean>) {
  return filters.every((match) => match(row));
}

function createMemoryShop() {
  const tables: Record<string, Row[]> = {
    customers: [],
    customer_staff: [],
    sites: [],
    site_staff: [],
    customer_notes: [],
    invoices: [],
    invoice_staff: [],
    quickbooks_connections: [],
  };
  const rpcCalls: Array<{ name: string; args: Row }> = [];

  function rowsOf(table: string) {
    return (tables[table] ??= []);
  }

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let write: Row[] | null = null;
    let patch: Row | null = null;
    let single = false;
    let wantSelect = false;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = () => ((wantSelect = true), builder);
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") === String(value));
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    builder.not = (column: string, op: string, value: unknown) => {
      if (op === "is" && value === null) {
        filters.push((row) => row[column] != null);
      }
      return builder;
    };
    builder.is = (column: string, value: unknown) => {
      filters.push((row) => (value === null ? row[column] == null : row[column] === value));
      return builder;
    };
    builder.or = (expression: string) => {
      filters.push((row) => {
        if (expression.includes("qbo_push_state.eq.pending")) {
          return (
            row.qbo_push_state === "pending" ||
            (row.qbo_push_state === "pushing" &&
              String(row.qbo_push_started_at ?? "") < expression.split("qbo_push_started_at.lt.")[1]!)
          );
        }
        return (
          row.qbo_push_state == null ||
          row.qbo_push_state !== "pushing" ||
          (typeof row.qbo_push_started_at === "string" &&
            row.qbo_push_started_at < (expression.split("qbo_push_started_at.lt.")[1] ?? ""))
        );
      });
      return builder;
    };
    builder.limit = chain;
    builder.insert = (payload: Row | Row[]) => {
      write = Array.isArray(payload) ? payload : [payload];
      return builder;
    };
    builder.update = (payload: Row) => ((patch = payload), builder);
    builder.upsert = (payload: Row | Row[]) => {
      write = Array.isArray(payload) ? payload : [payload];
      return builder;
    };
    const execute = () => {
      if (write) {
        for (const row of write) {
          const key = table.endsWith("_staff")
            ? table === "customer_staff"
              ? "customer_id"
              : table === "site_staff"
                ? "site_id"
                : "invoice_id"
            : table === "quickbooks_connections"
              ? "organization_id"
              : "id";
          if (rowsOf(table).some((old) => String(old[key]) === String(row[key]))) {
            return { data: null, error: { message: `${table} duplicate`, code: "23505" } };
          }
          rowsOf(table).push({ ...row });
          if (table === "customers") {
            rowsOf("customer_staff").push({
              customer_id: row.id,
              organization_id: row.organization_id,
            });
          }
          if (table === "sites") {
            rowsOf("site_staff").push({
              site_id: row.id,
              organization_id: row.organization_id,
              access_notes: "",
              note: "",
            });
          }
          if (table === "invoices") {
            rowsOf("invoice_staff").push({
              invoice_id: row.id,
              organization_id: row.organization_id,
              notes: "",
              activity: [],
              qbo_push_error: null,
            });
          }
        }
        return { data: wantSelect ? write : null, error: null };
      }
      const found = rowsOf(table).filter((row) => matches(row, filters));
      if (patch) {
        for (const row of found) Object.assign(row, patch);
        if (table === "invoices" && patch.qbo_push_error === undefined) {
          // staff error is saved separately
        }
      }
      const data = found.map((row) => ({ ...row }));
      if (single) return { data: data[0] ?? null, error: null };
      return { data, error: null };
    };
    builder.maybeSingle = async () => ((single = true), execute());
    builder.single = builder.maybeSingle;
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  const client = {
    from,
    rpc: async (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      return {
        data: { added: 0, changed: 0, removed: 0, skipped: 0, linked: 0 },
        error: null,
      };
    },
  };
  return { tables, rpcCalls, client: client as unknown as SupabaseClient };
}

function pulledCustomer() {
  const customer = emptyCustomer();
  customer.id = "qb-cus-7";
  customer.companyName = "North Shop";
  customer.firstName = "Pat";
  customer.lastName = "Lee";
  customer.email = "pat@north.test";
  customer.fromImport = true;
  customer.sites = [
    {
      ...customer.sites[0],
      id: "qb-site-7",
      name: "Primary",
      line1: "10 Main St",
      city: "Oakland",
      state: "CA",
      zip: "94607",
      country: "US",
      isPrimary: true,
      isBilling: true,
      note: "QuickBooks Customer 7",
    },
  ];
  if (!customer.sites[0]) {
    customer.sites = [
      {
        id: "qb-site-7",
        name: "Primary",
        kind: "commercial",
        line1: "10 Main St",
        line2: "",
        city: "Oakland",
        state: "CA",
        zip: "94607",
        country: "US",
        isPrimary: true,
        isBilling: true,
        lockedGate: false,
        dogOnSite: false,
        accessNotes: "",
        note: "QuickBooks Customer 7",
        lat: null,
        lng: null,
        placeId: null,
      },
    ];
  } else {
    customer.sites[0] = {
      ...customer.sites[0],
      id: "qb-site-7",
      name: "Primary",
      line1: "10 Main St",
      city: "Oakland",
      state: "CA",
      zip: "94607",
      note: "QuickBooks Customer 7",
    };
  }
  customer.notes = [
    {
      id: "qb-note-7",
      body: "Synced from QuickBooks Online.",
      createdAt: "2026-12-01T00:00:00.000Z",
      scope: "customer",
      siteId: null,
    },
  ];
  return customer;
}

function pulledInvoice(partial: Partial<Invoice> & { id: string }): Invoice {
  return emptyInvoice({
    customerId: "qb-cus-7",
    siteId: "qb-site-7",
    number: 12,
    status: "sent",
    taxRateBps: 0,
    lineItems: [{ id: "line-1", description: "Work", quantity: 1, unitCents: 10000 }],
    notes: "",
    ...partial,
  });
}

const liveBundle: QuickBooksTokenBundle = {
  mode: "live",
  realmId: "realm-1",
  accessToken: "access",
  refreshToken: "refresh",
  accessTokenExpiresAt: Date.now() + 60 * 60 * 1000,
  refreshTokenExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
  companyName: "Test Co",
  environment: "sandbox",
  connectedAt: "2026-12-01T00:00:00.000Z",
};

function seedPushShop(shop: ReturnType<typeof createMemoryShop>, invoiceId: string) {
  process.env.QUICKBOOKS_COOKIE_SECRET = "test-quickbooks-cookie-secret";
  shop.tables.quickbooks_connections.push({
    organization_id: ORG,
    sealed_tokens: sealJson(liveBundle),
    last_sync_at: null,
    last_sync_customers: 0,
    last_sync_invoices: 0,
  });
  shop.tables.customers.push({
    id: "cus-1",
    organization_id: ORG,
    company_name: "North Shop",
    customer_type: "commercial",
    first_name: "Pat",
    last_name: "Lee",
    phone: "",
    email: "pat@north.test",
    qbo_customer_id: "9",
  });
  shop.tables.sites.push({
    id: "site-1",
    organization_id: ORG,
    customer_id: "cus-1",
    name: "Primary",
    kind: "commercial",
    line1: "10 Main St",
    line2: "",
    city: "Oakland",
    state: "CA",
    zip: "94607",
    country: "US",
    is_primary: true,
    is_billing: true,
  });
  shop.tables.invoices.push({
    id: invoiceId,
    organization_id: ORG,
    number: 21,
    customer_id: "cus-1",
    site_id: "site-1",
    status: "sent",
    issue_date: "2026-12-20",
    due_date: "2026-12-27",
    line_items: [{ id: "line-1", description: "Work", quantity: 1, unitCents: 10000 }],
    tax_rate_bps: 0,
    memo: "",
    qbo_invoice_id: null,
    qbo_sync_token: null,
    qbo_push_state: "pending",
    qbo_push_started_at: null,
  });
  shop.tables.invoice_staff.push({
    invoice_id: invoiceId,
    organization_id: ORG,
    notes: "",
    activity: [],
    qbo_push_error: null,
  });
}

type QbWorld = {
  invoices: Array<{ Id: string; SyncToken: string; TotalAmt: number; Balance: number; PrivateNote: string }>;
  fail?: { when: "read" | "create"; kind: "none" | "503" | "429" | "400" };
};

function installQuickBooks(world: QbWorld) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const query = url.searchParams.get("query") ?? "";
    const path = url.pathname;
    const failHere =
      world.fail &&
      ((world.fail.when === "read" && (path.endsWith("/query") || path.endsWith("/preferences"))) ||
        (world.fail.when === "create" && init?.method === "POST" && path.endsWith("/invoice")));
    if (failHere && world.fail) {
      if (world.fail.kind === "none") throw new TypeError("fetch failed");
      return jsonResponse(Number(world.fail.kind), { Fault: { Error: [{ Message: "busy" }] } });
    }
    if (path.endsWith("/preferences")) {
      return jsonResponse(200, {
        Preferences: { SalesFormsPrefs: { CustomTxnNumbers: false }, TaxPrefs: { UsingSalesTax: false } },
      });
    }
    if (path.endsWith("/query")) {
      if (query.includes("from Item")) {
        return jsonResponse(200, {
          QueryResponse: { Item: [{ Id: "1", Name: "Services", Type: "Service" }] },
        });
      }
      if (query.includes("from Invoice")) {
        return jsonResponse(200, { QueryResponse: { Invoice: world.invoices } });
      }
      if (query.includes("from Customer")) {
        return jsonResponse(200, { QueryResponse: { Customer: [{ Id: "9" }] } });
      }
      return jsonResponse(200, { QueryResponse: {} });
    }
    if (init?.method === "POST" && path.endsWith("/invoice")) {
      const body = JSON.parse(String(init.body ?? "{}")) as { PrivateNote?: string; Id?: string };
      if (body.Id) {
        const existing = world.invoices.find((row) => row.Id === body.Id);
        return jsonResponse(200, { Invoice: existing ?? { Id: body.Id, SyncToken: "1", TotalAmt: 100, Balance: 100 } });
      }
      const created = {
        Id: String(world.invoices.length + 1),
        SyncToken: "0",
        TotalAmt: 100,
        Balance: 100,
        PrivateNote: body.PrivateNote ?? "",
      };
      world.invoices.push(created);
      return jsonResponse(200, { Invoice: created });
    }
    if (path.includes("/invoice/")) {
      const id = decodeURIComponent(path.split("/invoice/")[1] ?? "");
      const found = world.invoices.find((row) => row.Id === id) ?? {
        Id: id,
        SyncToken: "0",
        TotalAmt: 100,
        Balance: 100,
        PrivateNote: "",
      };
      return jsonResponse(200, { Invoice: found });
    }
    return jsonResponse(200, {});
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

describe("QuickBooks sync fixes", () => {
  let restoreFetch: (() => void) | null = null;

  beforeEach(() => {
    process.env.QUICKBOOKS_COOKIE_SECRET = "test-quickbooks-cookie-secret";
  });

  afterEach(() => {
    restoreFetch?.();
    restoreFetch = null;
    resetWorkspace();
  });

  it("imports a new customer with an address the first time and leaves one site_staff row", async () => {
    const shop = createMemoryShop();
    const customer = pulledCustomer();
    const result = await importQuickBooksForOrg(
      shop.client,
      ORG,
      {
        customers: [customer],
        invoices: [],
        payments: [],
        paymentsComplete: true,
      },
      null,
    );
    assert.equal(result.customersAdded, 1);
    assert.equal(shop.tables.customers.length, 1);
    assert.equal(shop.tables.sites.length, 1);
    assert.equal(shop.tables.site_staff.length, 1);
    assert.equal(shop.tables.site_staff[0]?.note, "QuickBooks Customer 7");
  });

  it("skips a pulled invoice that names an unlinked JobsFlow invoice, and imports one linked to another QuickBooks id", async () => {
    const shop = createMemoryShop();
    shop.tables.customers.push({
      id: "qb-cus-7",
      organization_id: ORG,
      company_name: "North Shop",
      customer_type: "commercial",
      first_name: "Pat",
      last_name: "Lee",
      phone: "",
      email: "pat@north.test",
      archived: false,
    });
    shop.tables.invoices.push({
      id: "inv-open",
      organization_id: ORG,
      number: 8,
      customer_id: "cus-local",
      status: "sent",
      qbo_invoice_id: null,
    });
    shop.tables.invoices.push({
      id: "inv-linked",
      organization_id: ORG,
      number: 9,
      customer_id: "cus-local",
      status: "sent",
      qbo_invoice_id: "99",
    });

    const result = await importQuickBooksForOrg(
      shop.client,
      ORG,
      {
        customers: [pulledCustomer()],
        invoices: [
          pulledInvoice({
            id: "qb-inv-70",
            notes: `${invoiceMarker("inv-open")}\nOffice note`,
          }),
          pulledInvoice({
            id: "qb-inv-71",
            number: 13,
            notes: invoiceMarker("inv-linked"),
          }),
        ],
        payments: [],
        paymentsComplete: true,
      },
      null,
    );

    assert.equal(
      shop.tables.invoices.some((row) => row.id === "qb-inv-70"),
      false,
    );
    assert.equal(
      shop.tables.invoices.some((row) => row.id === "qb-inv-71"),
      true,
    );
    assert.ok(result.invoicesSkipped >= 1);
  });

  it("leaves an invoice out of p_invoice_ids when the QuickBooks id matches but the note does not name it", async () => {
    const shop = createMemoryShop();
    shop.tables.invoices.push({
      id: "inv-named",
      organization_id: ORG,
      qbo_invoice_id: "55",
      customer_id: "cus-1",
      status: "sent",
    });
    shop.tables.invoices.push({
      id: "inv-unnamed",
      organization_id: ORG,
      qbo_invoice_id: "56",
      customer_id: "cus-1",
      status: "sent",
    });
    shop.tables.customers.push({
      id: "qb-cus-7",
      organization_id: ORG,
      company_name: "North Shop",
      first_name: "Pat",
      last_name: "Lee",
      archived: false,
    });

    shop.tables.customers.push({
      id: "qb-cus-7",
      organization_id: ORG,
      company_name: "North Shop",
      first_name: "Pat",
      last_name: "Lee",
      archived: false,
    });

    await importQuickBooksForOrg(
      shop.client,
      ORG,
      {
        customers: [pulledCustomer()],
        invoices: [
          pulledInvoice({ id: "qb-inv-55", notes: invoiceMarker("inv-named") }),
          pulledInvoice({ id: "qb-inv-56", notes: "QuickBooks only" }),
        ],
        payments: [],
        paymentsComplete: true,
        pulledAt: "2026-12-28T20:00:00.000Z",
      } as never,
      null,
    );

    const call = shop.rpcCalls.find((row) => row.name === "quickbooks_sync_payments");
    assert.ok(call);
    assert.deepEqual(call.args.p_invoice_ids, ["inv-named"]);
    assert.equal(call.args.p_pulled_at, "2026-12-28T20:00:00.000Z");
  });

  it("takes p_pulled_at just before the pull starts", async () => {
    const shop = createMemoryShop();
    process.env.QUICKBOOKS_COOKIE_SECRET = "test-quickbooks-cookie-secret";
    shop.tables.quickbooks_connections.push({
      organization_id: ORG,
      sealed_tokens: sealJson(liveBundle),
      last_sync_at: null,
      last_sync_customers: 0,
      last_sync_invoices: 0,
    });
    let pullStarted = 0;
    restoreFetch = installQuickBooks({ invoices: [] });
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!pullStarted) pullStarted = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 20));
      return inner(input, init);
    }) as typeof fetch;

    const before = Date.now();
    await runQuickBooksSync({
      kind: "org",
      orgId: ORG,
      userId: null,
      sb: shop.client,
      idKey: "",
    });
    const call = shop.rpcCalls.find((row) => row.name === "quickbooks_sync_payments");
    assert.ok(call);
    const pulledAt = Date.parse(String(call.args.p_pulled_at));
    assert.ok(pulledAt >= before);
    assert.ok(pulledAt <= pullStarted);
  });

  for (const kind of ["none", "503", "429"] as const) {
    for (const when of ["read", "create"] as const) {
      it(`leaves the invoice pending after ${kind === "none" ? "no answer" : kind} while ${when === "read" ? "reading from" : "creating in"} QuickBooks, then the next sync sends it once`, async () => {
        const shop = createMemoryShop();
        seedPushShop(shop, "inv-retry");
        const world: QbWorld = { invoices: [], fail: { when, kind } };
        restoreFetch = installQuickBooks(world);

        const first = await pushInvoiceToQuickBooks(shop.client, ORG, "inv-retry");
        assert.equal(first.outcome, "pending");
        assert.equal(shop.tables.invoices[0]?.qbo_push_state, "pending");
        assert.equal(
          shop.tables.invoice_staff[0]?.qbo_push_error,
          "Couldn't reach QuickBooks — will try again at the next sync",
        );

        world.fail = undefined;
        const next = await pushPendingInvoices(shop.client, ORG);
        assert.equal(next.pushed, 1);
        assert.equal(shop.tables.invoices[0]?.qbo_push_state, "synced");
        assert.equal(world.invoices.length, 1);
      });
    }
  }

  it("leaves a 400 failed and does not try again on the next sync", async () => {
    const shop = createMemoryShop();
    seedPushShop(shop, "inv-bad");
    const world: QbWorld = { invoices: [], fail: { when: "create", kind: "400" } };
    restoreFetch = installQuickBooks(world);

    const first = await pushInvoiceToQuickBooks(shop.client, ORG, "inv-bad");
    assert.equal(first.outcome, "failed");
    assert.equal(shop.tables.invoices[0]?.qbo_push_state, "failed");

    world.fail = undefined;
    let creates = 0;
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (init?.method === "POST" && url.pathname.endsWith("/invoice")) creates += 1;
      return inner(input, init);
    }) as typeof fetch;

    const next = await pushPendingInvoices(shop.client, ORG);
    assert.equal(next.pushed, 0);
    assert.equal(creates, 0);
    assert.equal(shop.tables.invoices[0]?.qbo_push_state, "failed");
  });

  it("throws QuickBooksApiError with the status for a 429 or 5xx query", async () => {
    restoreFetch = () => undefined;
    globalThis.fetch = (async () => jsonResponse(503, {})) as typeof fetch;
    await assert.rejects(
      () => qbQuery(liveBundle, "select * from Item"),
      (err: unknown) =>
        err instanceof Error &&
        err.name !== "QuickBooksAuthError" &&
        "status" in err &&
        (err as { status: number }).status === 503,
    );
  });

  it("shows a pending invoice push error instead of Sending to QuickBooks", () => {
    const source = readFileSync(
      new URL("../../components/invoices/InvoiceDetail.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /qboPushState === "pending" &&\s*currentInvoice\.qboPushError\s*\? currentInvoice\.qboPushError/,
    );
  });

  it("returns the QuickBooks result from a send and shows a failed batch push as sent", async () => {
    const browserWindow = new Window({ url: "http://localhost/invoices" });
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.window = browserWindow;
    scope.document = browserWindow.document;
    scope.Event = browserWindow.Event;
    scope.CustomEvent = browserWindow.CustomEvent;
    scope.localStorage = browserWindow.localStorage;
    scope.sessionStorage = browserWindow.sessionStorage;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

    const customer = emptyCustomer();
    customer.id = "cus-1";
    customer.email = "pat@north.test";
    customer.deliveryPreference = "email";
    const invoice = emptyInvoice({
      id: "inv-batch",
      number: 30,
      customerId: customer.id,
      status: "draft",
      jobId: null,
      taxRateBps: 0,
      lineItems: [{ id: "line-1", description: "Work", quantity: 1, unitCents: 10000 }],
    });
    setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      invoices: [invoice],
      customers: [customer],
    });

    globalThis.fetch = (async () =>
      jsonResponse(200, {
        ok: true,
        deferred: false,
        message: "Invoice emailed",
        invoice: { ...invoice, status: "sent" },
        quickbooks: {
          outcome: "failed",
          message: "Couldn't reach QuickBooks — will try again at the next sync",
        },
      })) as typeof fetch;

    const sent = await deliverInvoiceSend({
      invoice,
      customer,
      channel: "email",
    });
    assert.equal(sent.ok, true);
    assert.equal(
      (sent as { quickbooks?: { outcome?: string } }).quickbooks?.outcome,
      "failed",
    );

    setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      invoices: [invoice],
      customers: [customer],
    });
    const batch = await sendInvoiceBatch([invoice.id], [customer]);
    assert.equal(batch.sent.length, 1);
    assert.equal(batch.sent[0]?.invoiceId, invoice.id);
    assert.match(
      String((batch.sent[0] as { quickbooksMessage?: string }).quickbooksMessage ?? ""),
      /Couldn't reach QuickBooks/,
    );

    const batchPage = readFileSync(
      new URL("../../components/invoices/BatchInvoicesPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(batchPage, /Not in QuickBooks yet: /);
    const list = readFileSync(
      new URL("../../components/invoices/InvoicesList.tsx", import.meta.url),
      "utf8",
    );
    assert.match(list, /not in QuickBooks yet/);
  });
});
