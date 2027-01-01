import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptySite } from "./customers.ts";
import { ensureInventoryHydrated, saveItem } from "./inventory.ts";
import { savePart } from "./item-catalog.ts";
import {
  archivePriceBookItem,
  ensurePriceBookHydrated,
  invalidatePriceBookHydration,
  PRICE_BOOK_CHANGE_EVENT,
  PRICE_BOOK_STORAGE_KEY,
  reloadPriceBook,
} from "./price-book.ts";
import { emptyQuote, emptyService, getQuotesSnapshot } from "./quotes.ts";
import { quoteToRow, siteToRow } from "./workspace/mappers.ts";
import {
  ensureWorkspace,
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
const today = new Date().toISOString().slice(0, 10);

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/price-book" }) as Window & {
    happyDOM: { close: () => Promise<void> };
  };
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.__jobsflowTestNav = { pathname: "/price-book", search: "" };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  browserWindow.confirm = () => true;
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

function createShop() {
  const site = { ...emptySite({ isPrimary: true }), id: "site-1", name: "Main office", line1: "1 Main St" };
  const quote = emptyQuote({
    id: "quo-1",
    number: 1040,
    customerId: "cus-1",
    siteId: "site-1",
    status: "draft",
    title: "Tune-up",
    services: [
      emptyService({
        id: "svc-old",
        name: "Tune-up",
        quantity: 1,
        unitCents: 9900,
        priceBookItemId: "tune",
        itemType: "labor",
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
        first_name: "Li",
        last_name: "Chen",
        labor_rate_cents: 10000,
      },
    ],
    sites: [{ ...siteToRow(site, "cus-1", ORG, 0), version: 1 }],
    quotes: [{ ...quoteToRow(quote, ORG), version: 1 }],
    quote_staff: [
      {
        quote_id: "quo-1",
        organization_id: ORG,
        private_notes: "",
        activity: quote.activity,
        custom_field_values: {},
        version: 1,
      },
    ],
    jobs: [
      {
        id: "job-1",
        organization_id: ORG,
        kind: "job",
        title: "No cooling",
        customer_id: "cus-1",
        site_id: "site-1",
        date: today,
        status: "scheduled",
        price_book_lines: [],
        charges: [],
        price_cents: 9500,
        billing_type: "flat_rate",
      },
    ],
    inventory_locations: [
      { id: "wh", organization_id: ORG, location_type: "warehouse", name: "Warehouse", active: true },
    ],
    inventory_items: [
      {
        id: "cap",
        organization_id: ORG,
        sku: "CAP-45",
        name: "Capacitor",
        cost_cents: 1400,
        last_cost_cents: 1400,
        active: true,
      },
    ],
    inventory_balances: [{ organization_id: ORG, location_id: "wh", item_id: "cap", qty: 2 }],
    price_book_items: [
      {
        id: "pbi-inv-cap",
        organization_id: ORG,
        name: "Capacitor",
        description: "",
        category: "HVAC",
        unit_cents: 3800,
        item_type: "material",
        inventory_item_id: "cap",
        archived: false,
        updated_at: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "tune",
        organization_id: ORG,
        name: "Tune-up",
        description: "Seasonal tune-up",
        category: "Service calls",
        unit_cents: 9900,
        item_type: "labor",
        sku: "TU-1",
        archived: false,
        updated_at: "2026-12-01T00:00:00.000Z",
      },
    ],
    backoffice_proposals: [],
  };
  const failing = new Set<string>();
  const login = { role: "owner" };
  let holdBook: Promise<void> | null = null;
  let releaseBook: (() => void) | null = null;
  let bookReadsWaiting = 0;
  let failBookReads = false;
  const rowsOf = (table: string) => (tables[table.replace(/_no_prices$/, "")] ??= []);

  function put(table: string, payload: Row | Row[]) {
    const incoming = Array.isArray(payload) ? payload : [payload];
    for (const row of incoming) {
      const found = rowsOf(table).find((old) =>
        row.id ? old.id === row.id : old.item_id === row.item_id && old.location_id === row.location_id,
      );
      if (found) Object.assign(found, row);
      else rowsOf(table).push({ ...row });
    }
    return incoming;
  }

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let patch: Row | null = null;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["select", "gte", "lte", "or", "order", "limit", "neq", "is", "not", "range"]) {
      builder[name] = chain;
    }
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") === String(value));
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = async () => {
      if (failing.has(table.replace(/_no_prices$/, ""))) {
        return { data: null, error: { message: `${table} failed` } };
      }
      if (
        failBookReads &&
        !patch &&
        (table === "price_book_items" || table === "price_book_items_no_prices")
      ) {
        return { data: null, error: { message: `${table} failed` } };
      }
      if (write) {
        const saved = put(table, write);
        if (single) return { data: { ...saved[0] }, error: null };
        return { data: saved.map((row) => ({ ...row })), error: null };
      }
      if (table === "organization_members") {
        return { data: { organization_id: ORG, role: login.role }, error: null };
      }
      if (table === "organizations" || table === "organizations_no_prices") {
        return {
          data: {
            id: ORG,
            name: "Review Shop",
            slug: "review-shop",
            settings: { businessName: "Review Shop" },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      if (
        holdBook &&
        !patch &&
        (table === "price_book_items" || table === "price_book_items_no_prices")
      ) {
        bookReadsWaiting += 1;
        await holdBook;
      }
      const found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
      if (patch) for (const row of found) Object.assign(row, patch);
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

  return {
    tables,
    failing,
    login,
    client,
    holdBookReads() {
      holdBook = new Promise((resolve) => {
        releaseBook = () => resolve();
      });
    },
    releaseBookReads() {
      releaseBook?.();
      holdBook = null;
      releaseBook = null;
      bookReadsWaiting = 0;
    },
    bookReadsWaiting() {
      return bookReadsWaiting;
    },
    failBookReads() {
      failBookReads = true;
    },
  };
}

type Shop = ReturnType<typeof createShop>;

async function until(done: () => boolean, message: string, tries = 150) {
  for (let i = 0; i < tries; i += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function setInput(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    field.tagName === "TEXTAREA"
      ? browserWindow!.HTMLTextAreaElement.prototype
      : browserWindow!.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function labelled(host: Element, label: string) {
  return [...host.querySelectorAll("label")]
    .find((row) => row.textContent?.includes(label))
    ?.querySelector("input, textarea") as HTMLInputElement | HTMLTextAreaElement | undefined;
}

describe("price book edits", () => {
  const env = { ...process.env };
  let shop: Shop;

  beforeEach(async () => {
    installBrowser();
    ORG = `org-book-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    invalidatePriceBookHydration();
    shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      if (!url.includes("/rest/v1/")) return json({ pastDue: false, readOnly: false });
      const table = new URL(url).pathname.split("/rest/v1/")[1];
      const accept = new Headers(init?.headers).get("accept") ?? "";
      const reply = (found: Row[]) => json(accept.includes("vnd.pgrst.object") ? found[0] ?? null : found);
      const rows = (shop.tables[table] ??= []);
      if (init?.method === "POST") {
        const sent = [JSON.parse(String(init.body)) as Row | Row[]].flat();
        rows.push(...sent);
        return reply(sent);
      }
      if (init?.method === "PATCH") {
        const id = new URL(url).searchParams.get("id");
        const found = rows.filter((row) => !id || id === `eq.${row.id}`);
        for (const row of found) Object.assign(row, JSON.parse(String(init.body)));
        return reply(found);
      }
      return reply(rows);
    };
    await ensureWorkspace({ force: true });
    await loadScreenData("/price-book");
    await Promise.all([ensurePriceBookHydrated(), ensureInventoryHydrated()]);
  });

  afterEach(async () => {
    shop.releaseBookReads();
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });

  const saved = (id: string) => shop.tables.price_book_items.find((row) => row.id === id)!;

  it("keeps a price change and a later description change from an older page", async () => {
    const [React, { createRoot }, { PriceBookEditor }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/price-book/PriceBookEditor.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(PriceBookEditor, { itemId: "tune" }));
    await until(
      () => labelled(host, "Description")?.value === "Seasonal tune-up",
      "editor did not open",
    );

    saved("tune").unit_cents = 12000;
    saved("tune").updated_at = "2026-12-31T18:00:00.000Z";
    setInput(labelled(host, "Description")!, "Updated scope");
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Save item")!
      .click();
    await until(() => saved("tune").description === "Updated scope", "description not saved");
    assert.equal(saved("tune").unit_cents, 12000, "the older page put the old price back");
    assert.equal(saved("tune").description, "Updated scope");
    root.unmount();

    saved("tune").unit_cents = 13000;
    saved("tune").archived = false;
    const archived = await archivePriceBookItem("tune");
    assert.equal(archived.ok, true);
    assert.equal(saved("tune").archived, true);
    assert.equal(saved("tune").unit_cents, 13000, "archive put the old price back");

    saved("pbi-inv-cap").unit_cents = 4100;
    const renamed = await saveItem({ id: "cap", name: "Run capacitor" });
    assert.equal(renamed.ok, true);
    assert.equal(saved("pbi-inv-cap").name, "Run capacitor");
    assert.equal(saved("pbi-inv-cap").unit_cents, 4100, "rename put the old price back");
  });

  it("keeps a changed price when an older page saves only a part name", async () => {
    saved("pbi-inv-cap").unit_cents = 4500;
    const result = await savePart({ id: "cap", name: "Dual capacitor" });
    assert.equal(result.ok, true, result.ok ? "" : result.reason);
    assert.equal(shop.tables.inventory_items.find((row) => row.id === "cap")?.name, "Dual capacitor");
    assert.equal(saved("pbi-inv-cap").unit_cents, 4500, "saving the part name put the old price back");
  });

  it("picks the new price on an open quote page and keeps a line already on the quote", async () => {
    await loadScreenData("/quotes/quo-1");
    const [React, { createRoot }, { QuoteDetail }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/quotes/QuoteDetail.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(QuoteDetail, { quoteId: "quo-1" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await until(
      () =>
        [...host.querySelectorAll("button")].some((row) =>
          row.textContent?.includes("From price book"),
        ),
      "quote page missing",
    );

    saved("tune").unit_cents = 12500;
    saved("tune").updated_at = "2026-12-31T18:10:00.000Z";
    const add = [...host.querySelectorAll("button")].find((row) =>
      row.textContent?.includes("From price book"),
    );
    assert.ok(add, "add from price book missing");
    add!.click();
    await until(
      () => Boolean(host.querySelector(".price-book-picker-row")),
      "picker did not open",
    );
    await until(() => {
      const row = [...host.querySelectorAll(".price-book-picker-row")].find((item) =>
        item.textContent?.includes("Tune-up"),
      ) as HTMLButtonElement | undefined;
      return Boolean(row && !row.disabled);
    }, "tune-up missing from picker");
    const pick = [...host.querySelectorAll(".price-book-picker-row")].find((row) =>
      row.textContent?.includes("Tune-up"),
    );
    (pick as HTMLButtonElement).click();
    await until(() => {
      const quote = getQuotesSnapshot().quotes.find((row) => row.id === "quo-1");
      return (quote?.services.length ?? 0) >= 2;
    }, "new line was not added");
    const quote = getQuotesSnapshot().quotes.find((row) => row.id === "quo-1")!;
    assert.equal(quote.services[0]?.unitCents, 9900, "a line already on the quote changed price");
    assert.equal(quote.services[1]?.unitCents, 12500, "the new line did not use the current price");
    root.unmount();
  });

  it("uses the new price when suggested quote lines are approved", async () => {
    await loadScreenData("/quotes/quo-1");
    const { ensureBackofficeHydrated, ensurePendingProposal } = await import(
      "./backoffice/store.ts"
    );
    const { confirmQuoteLinesProposal } = await import("./backoffice/quote-lines.ts");
    await ensureBackofficeHydrated();
    const quote = getQuotesSnapshot().quotes.find((row) => row.id === "quo-1")!;
    const created = await ensurePendingProposal({
      skill: "quote",
      type: "quote.lines_propose",
      fingerprint: `quote-lines-${ORG}`,
      payload: {
        title: "Quote lines",
        quoteId: quote.id,
        quoteNumber: quote.number,
        partsRequestId: "req-1",
        jobId: "job-1",
        customerId: "cus-1",
        customerName: "Chen HVAC",
        quoteUpdatedAtAtPropose: quote.updatedAt,
        contentRevision: "1",
        adds: [
          {
            name: "Tune-up",
            description: "Seasonal tune-up",
            quantity: 1,
            unitCentsSnapshot: 9900,
            priceBookItemId: "tune",
            itemType: "labor",
            needsPricing: false,
            source: "labor_suggest",
          },
        ],
        updates: [],
      },
      reason: "Add tune-up",
      entityType: "quote",
      entityId: quote.id,
    });
    assert.ok(created, `proposal was not created; quote=${quote.id} updatedAt=${quote.updatedAt}`);
    saved("tune").unit_cents = 14000;
    const result = await confirmQuoteLinesProposal(created!.proposal.id);
    assert.equal(result.ok, true, result.ok ? "" : result.reason);
    const next = getQuotesSnapshot().quotes.find((row) => row.id === "quo-1")!;
    const added = next.services.find((row) => row.id !== "svc-old");
    assert.equal(added?.unitCents, 14000, "approval used the old price");
  });

  it("opens the picker with the saved copy when a price book reload never answers", async () => {
    const [React, { createRoot }, { PriceBookPicker }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/price-book/PriceBookPicker.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    shop.holdBookReads();
    const started = Date.now();
    root.render(
      React.createElement(PriceBookPicker, {
        open: true,
        onClose: () => undefined,
        onPick: () => undefined,
      }),
    );
    await until(
      () => Boolean(host.querySelector(".price-book-picker-row")),
      "saved copy missing from picker",
    );
    await until(
      () => (host.textContent ?? "").includes("Prices may be out of date"),
      "picker did not say prices may be out of date",
      250,
    );
    assert.ok(Date.now() - started < 4500, "picker waited too long");
    assert.match(host.textContent ?? "", /Tune-up/);
    root.unmount();
  });

  it("keeps typed editor text when a reload arrives", async () => {
    const [React, { createRoot }, { PriceBookEditor }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/price-book/PriceBookEditor.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(PriceBookEditor, { itemId: "tune" }));
    await until(
      () => labelled(host, "Description")?.value === "Seasonal tune-up",
      "editor did not open",
    );
    setInput(labelled(host, "Description")!, "Still typing this");
    await until(
      () => labelled(host, "Description")?.value === "Still typing this",
      "typed text missing",
    );

    const key = `${PRICE_BOOK_STORAGE_KEY}:${ORG}`;
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
      items: Array<Record<string, unknown>>;
    };
    const item = stored.items.find((row) => row.id === "tune")!;
    item.unitCents = 11100;
    item.updatedAt = "2026-12-31T19:00:00.000Z";
    window.localStorage.setItem(key, JSON.stringify(stored));
    window.dispatchEvent(new Event(PRICE_BOOK_CHANGE_EVENT));
    await until(
      () => labelled(host, "Description")?.value === "Still typing this",
      "reload wiped the typed description",
    );
    assert.equal(labelled(host, "Description")?.value, "Still typing this");
    root.unmount();
  });

  it("finishes a half-saved new part by trying again", async () => {
    const [React, { createRoot }, { InventoryItemCreateSheet }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/inventory/InventoryItemCreateSheet.tsx"),
    ]);
    await (await import("./inventory.ts")).ensureInventoryHydrated();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let createdId = "";
    root.render(
      React.createElement(InventoryItemCreateSheet, {
        suppliers: [],
        onClose: () => undefined,
        onCreated: (itemId: string) => {
          createdId = itemId;
        },
      }),
    );
    await until(() => Boolean(labelled(host, "SKU")), "create sheet missing");
    setInput(labelled(host, "SKU")!, "FLT-9");
    setInput(labelled(host, "Name")!, "Filter 9");
    setInput(labelled(host, "Sell (USD)")!, "18.00");
    shop.failing.add("price_book_items");
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Create item"))!
      .click();
    await until(
      () => (host.textContent ?? "").includes("price wasn't"),
      "half-save message missing",
    );
    assert.equal(
      shop.tables.inventory_items.filter((row) => row.sku === "FLT-9").length,
      1,
    );
    shop.failing.delete("price_book_items");
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Create item"))!
      .click();
    await until(() => Boolean(createdId), "retry did not finish the part");
    assert.equal(
      shop.tables.inventory_items.filter((row) => row.sku === "FLT-9").length,
      1,
      "retry created a second part",
    );
    assert.equal(
      shop.tables.price_book_items.filter((row) => row.inventory_item_id === createdId).length,
      1,
    );
    assert.equal(
      shop.tables.price_book_items.find((row) => row.inventory_item_id === createdId)?.unit_cents,
      1800,
    );
    root.unmount();
  });

  it("clears an item cost when the cost box is emptied", async () => {
    const [React, { createRoot }, { PriceBookEditor }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/price-book/PriceBookEditor.tsx"),
    ]);
    saved("tune").cost_cents = 4000;
    assert.equal(await reloadPriceBook(), true);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(PriceBookEditor, { itemId: "tune" }));
    await until(
      () => labelled(host, "Cost ($, optional)")?.value === "40.00",
      "editor did not show the saved cost",
    );
    const cost = labelled(host, "Cost ($, optional)")!;
    setInput(cost, "");
    cost.dispatchEvent(new Event("blur", { bubbles: true }));
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent === "Save item")!
      .click();
    await until(
      () => (host.textContent ?? "").includes("Saved."),
      "cost clear did not save",
    );
    assert.equal(saved("tune").cost_cents ?? null, null, "database still has the old cost");
    assert.equal(
      labelled(host, "Cost ($, optional)")?.value,
      "",
      "cost box filled back in",
    );
    root.unmount();
  });

  it("leaves a margin drift proposal pending when the price check fails", async () => {
    const { ensureBackofficeHydrated, ensurePendingProposal, getBackofficeProposalById } =
      await import("./backoffice/store.ts");
    const { confirmPriceMarginDriftProposal } = await import("./backoffice/margin-drift.ts");
    await ensureBackofficeHydrated();
    const created = await ensurePendingProposal({
      skill: "price",
      type: "price.margin_drift",
      fingerprint: `margin-drift-fail-${ORG}`,
      payload: {
        title: "Margin drift",
        priceBookItemId: "tune",
        priceBookItemName: "Tune-up",
        inventoryItemId: null,
        inventorySku: "",
        currentUnitCents: 9900,
        costCents: 6000,
        currentMarginBps: 3900,
        targetMarginBps: 4000,
        proposedUnitCents: 12000,
        costDeltaPct: null,
        costSource: "inventory_last_cost",
        expenseId: null,
        expenseLineDescription: null,
        matchMethod: "inventory_link",
      },
      reason: "Raise tune-up",
      entityType: "price_book_item",
      entityId: "tune",
    });
    assert.ok(created, "proposal was not created");
    saved("tune").unit_cents = 15000;
    shop.failBookReads();
    const result = await confirmPriceMarginDriftProposal(created!.proposal.id);
    assert.equal(result.ok, false);
    assert.equal(result.ok ? "" : result.reason, "Couldn't check current prices. Try again.");
    assert.equal(saved("tune").unit_cents, 15000, "failed check changed the price");
    assert.equal(
      getBackofficeProposalById(created!.proposal.id)?.status,
      "pending",
      "proposal left pending",
    );
  });

  it("leaves a margin drift proposal pending when the price check never answers", async () => {
    const { ensureBackofficeHydrated, ensurePendingProposal, getBackofficeProposalById } =
      await import("./backoffice/store.ts");
    const { confirmPriceMarginDriftProposal } = await import("./backoffice/margin-drift.ts");
    await ensureBackofficeHydrated();
    const created = await ensurePendingProposal({
      skill: "price",
      type: "price.margin_drift",
      fingerprint: `margin-drift-hang-${ORG}`,
      payload: {
        title: "Margin drift",
        priceBookItemId: "tune",
        priceBookItemName: "Tune-up",
        inventoryItemId: null,
        inventorySku: "",
        currentUnitCents: 9900,
        costCents: 6000,
        currentMarginBps: 3900,
        targetMarginBps: 4000,
        proposedUnitCents: 12000,
        costDeltaPct: null,
        costSource: "inventory_last_cost",
        expenseId: null,
        expenseLineDescription: null,
        matchMethod: "inventory_link",
      },
      reason: "Raise tune-up",
      entityType: "price_book_item",
      entityId: "tune",
    });
    assert.ok(created, "proposal was not created");
    saved("tune").unit_cents = 15000;
    shop.holdBookReads();
    const started = Date.now();
    const result = await Promise.race([
      confirmPriceMarginDriftProposal(created!.proposal.id),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("price check never answered")), 4500);
      }),
    ]);
    assert.ok(Date.now() - started < 4500, "price check waited too long");
    assert.equal(result.ok, false);
    assert.equal(result.ok ? "" : result.reason, "Couldn't check current prices. Try again.");
    assert.equal(saved("tune").unit_cents, 15000, "hung check changed the price");
    assert.equal(
      getBackofficeProposalById(created!.proposal.id)?.status,
      "pending",
      "proposal left pending",
    );
  });

  it("warns the office when the picker opens with no signal", async () => {
    const [React, { createRoot }, { PriceBookPicker }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/price-book/PriceBookPicker.tsx"),
    ]);
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let picked = "";
    root.render(
      React.createElement(PriceBookPicker, {
        open: true,
        onClose: () => undefined,
        onPick: (row: { id: string }) => {
          picked = row.id;
        },
      }),
    );
    await until(
      () => (host.textContent ?? "").includes("Prices may be out of date"),
      "office did not see that prices may be out of date",
      20,
    );
    const row = [...host.querySelectorAll(".price-book-picker-row")].find((node) =>
      node.textContent?.includes("Tune-up"),
    ) as HTMLButtonElement | undefined;
    assert.ok(row, "saved item missing from picker");
    assert.equal(row.disabled, false, "office could not pick straight away");
    row.click();
    await until(() => picked === "tune", "office pick did not go through");
    root.unmount();

    shop.login.role = "tech";
    await ensureWorkspace({ force: true });
    invalidatePriceBookHydration();
    await ensurePriceBookHydrated();
    const techHost = document.createElement("div");
    document.body.appendChild(techHost);
    const techRoot = createRoot(techHost);
    techRoot.render(
      React.createElement(PriceBookPicker, {
        open: true,
        onClose: () => undefined,
        onPick: () => undefined,
      }),
    );
    await until(
      () => Boolean(techHost.querySelector(".price-book-picker-row")),
      "tech picker did not open",
    );
    assert.equal(
      (techHost.textContent ?? "").includes("Prices may be out of date"),
      false,
      "someone who cannot see prices saw the out of date message",
    );
    techRoot.unmount();
  });
});

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});
