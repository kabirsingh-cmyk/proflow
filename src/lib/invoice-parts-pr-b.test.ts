import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer } from "./customers.ts";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
} from "./inventory.ts";
import {
  clearNoChargeIfPriced,
  createOrOpenInvoiceForJob,
  getInvoicesSnapshot,
  lineIsNoCharge,
  lineNeedsPrice,
  markLineNoCharge,
  nextInvoiceNumberToShow,
  sendInvoiceBatch,
  upsertInvoice,
} from "./invoices.ts";
import { missingPartsReason } from "./job-parts-billing.ts";
import { completeVisit, getJob, scheduleReturnVisitOnJob, upsertJob } from "./schedule.ts";
import {
  ensurePriceBookHydrated,
  invalidatePriceBookHydration,
} from "./price-book.ts";
import { getSettingsSnapshot } from "./settings.ts";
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
let online = true;

function installBrowser() {
  const existing = (globalThis as typeof globalThis & { window?: Window })
    .window;
  browserWindow = (existing ??
    new Window({ url: "http://localhost/schedule" })) as Window & {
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
    "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
  online = true;
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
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

function createShop() {
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: ORG,
        company_name: "Chen HVAC",
        customer_type: "commercial",
        first_name: "Li",
        last_name: "Chen",
        email: "li@chen.test",
        phone: "4155550100",
        labor_rate_cents: 10000,
      },
    ],
    jobs: [
      {
        id: "job-1",
        organization_id: ORG,
        kind: "job",
        title: "No cooling",
        customer_id: "cus-1",
        date: today,
        status: "in_progress",
        price_book_lines: [],
        charges: [],
        price_cents: 9500,
        billing_type: "time_and_materials",
      },
    ],
    invoices: [
      {
        id: "inv-326",
        organization_id: ORG,
        number: 326,
        customer_id: "cus-1",
        status: "sent",
        line_items: [],
        tax_rate_bps: 0,
        issue_date: today,
        due_date: today,
      },
    ],
    inventory_locations: [
      {
        id: "truck",
        organization_id: ORG,
        location_type: "truck",
        name: "Truck 1",
        active: true,
      },
    ],
    inventory_items: [
      {
        id: "cap",
        organization_id: ORG,
        sku: "CAP-45",
        name: "Capacitor",
        cost_cents: 1400,
        last_cost_cents: 1400,
        price_cents: 1,
        active: true,
      },
      {
        id: "con",
        organization_id: ORG,
        sku: "CNT-40",
        name: "Contactor",
        cost_cents: 1800,
        last_cost_cents: 1800,
        price_cents: 1,
        active: true,
      },
    ],
    inventory_balances: [
      { organization_id: ORG, location_id: "truck", item_id: "cap", qty: 10 },
      { organization_id: ORG, location_id: "truck", item_id: "con", qty: 10 },
    ],
    price_book_items: [
      {
        id: "pbi-inv-cap",
        organization_id: ORG,
        name: "Capacitor",
        unit_cents: 3800,
        item_type: "material",
        inventory_item_id: "cap",
        archived: false,
      },
      {
        id: "pbi-inv-con",
        organization_id: ORG,
        name: "Contactor",
        unit_cents: 4500,
        item_type: "material",
        inventory_item_id: "con",
        archived: false,
      },
    ],
  };
  const failing = new Set<string>();
  /** Stock uses of these items are refused, as the database does for a tech. */
  const refusedItems = new Set<string>();
  const login = { role: "owner" };
  const queries: Array<{ table: string; select: string | null }> = [];
  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);

  function put(table: string, payload: Row | Row[]) {
    const incoming = Array.isArray(payload) ? payload : [payload];
    for (const row of incoming) {
      const found = rowsOf(table).find((old) =>
        row.id
          ? old.id === row.id
          : old.item_id === row.item_id && old.location_id === row.location_id,
      );
      if (found) Object.assign(found, row);
      else rowsOf(table).push({ ...row });
    }
  }

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let patch: Row | null = null;
    let selected: string | null = null;
    let orderBy: { column: string; ascending: boolean } | null = null;
    let limitCount: number | null = null;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["gte", "lte", "or", "neq", "is", "not", "range"]) {
      builder[name] = chain;
    }
    builder.select = (columns?: string) => {
      selected = columns ?? "*";
      return builder;
    };
    builder.order = (column: string, opts?: { ascending?: boolean }) => {
      orderBy = { column, ascending: opts?.ascending !== false };
      return builder;
    };
    builder.limit = (count: number) => {
      limitCount = count;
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
      filters.push((row) =>
        values.map(String).includes(String(row[column] ?? "")),
      );
      return builder;
    };
    builder.like = (column: string, pattern: string) => {
      filters.push((row) =>
        String(row[column] ?? "").startsWith(pattern.replace(/%$/, "")),
      );
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = () => {
      if (!write && !patch) queries.push({ table, select: selected });
      if (failing.has(table))
        return { data: null, error: { message: `${table} failed` } };
      if (
        table === "inventory_movements" &&
        write &&
        [write].flat().some((row) => refusedItems.has(String(row.item_id)))
      ) {
        return {
          data: null,
          error: { message: "row-level security", code: "42501" },
        };
      }
      if (write) {
        put(table, write);
        return { data: null, error: null };
      }
      if (table === "organization_members") {
        return {
          data: { organization_id: ORG, role: login.role },
          error: null,
        };
      }
      if (table === "organizations" || table === "organizations_no_prices") {
        return {
          data: {
            id: ORG,
            name: "Review Shop",
            slug: "review-shop",
            settings: {
              businessName: "Review Shop",
              nextInvoiceNumber: 321,
              onboardingComplete: true,
            },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      let found = rowsOf(table).filter((row) =>
        filters.every((match) => match(row)),
      );
      if (orderBy) {
        const { column, ascending } = orderBy;
        found = [...found].sort((a, b) => {
          const left = Number(a[column] ?? 0);
          const right = Number(b[column] ?? 0);
          return ascending ? left - right : right - left;
        });
      }
      if (limitCount != null) found = found.slice(0, limitCount);
      if (patch && !found.length && table.endsWith("_staff")) found.push({});
      if (patch) {
        for (const row of found) {
          Object.assign(row, patch, {
            version: Number(row.version ?? 1) + 1,
          });
        }
      }
      if (single) return { data: found[0] ?? null, error: null };
      return { data: found.map((row) => ({ ...row })), error: null };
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
    rpc: async (name: string, args: Row) => {
      if (name === "save_inventory_stock") {
        if (failing.has("inventory_movements") || failing.has("save_inventory_stock")) {
          return { data: null, error: { message: "inventory_movements failed" } };
        }
        const movements = Array.isArray(args.p_movements)
          ? (args.p_movements as Row[])
          : [];
        if (movements.some((row) => refusedItems.has(String(row.item_id)))) {
          return {
            data: null,
            error: { message: "row-level security", code: "42501" },
          };
        }
        const changed: Row[] = [];
        for (const movement of movements) {
          if (rowsOf("inventory_movements").some((row) => row.id === movement.id)) {
            continue;
          }
          rowsOf("inventory_movements").push({ ...movement });
          const qty = Number(movement.qty) || 0;
          const touch = (locationId: unknown, delta: number) => {
            if (!locationId) return;
            const found = rowsOf("inventory_balances").find(
              (row) =>
                row.location_id === locationId && row.item_id === movement.item_id,
            );
            if (found) found.qty = Number(found.qty) + delta;
            else {
              rowsOf("inventory_balances").push({
                organization_id: ORG,
                location_id: locationId,
                item_id: movement.item_id,
                qty: delta,
              });
            }
            changed.push({
              location_id: locationId,
              item_id: movement.item_id,
              qty: found ? found.qty : delta,
            });
          };
          touch(movement.from_location_id, -qty);
          touch(movement.to_location_id, qty);
        }
        return { data: changed, error: null };
      }
      if (name === "create_invoice") {
        const invoice = {
          ...(args.p_invoice as Row),
          organization_id: ORG,
          number: 101,
          version: 1,
        };
        if (rowsOf("invoices").some((row) => row.id === invoice.id)) {
          return { data: null, error: { message: "duplicate key" } };
        }
        rowsOf("invoices").push(invoice);
        return { data: { invoice, created: true }, error: null };
      }
      if (name === "save_invoice_with_retention") {
        const row = rowsOf("invoices").find((item) => item.id === args.p_id)!;
        Object.assign(row, args.p_patch as Row, {
          version: Number(row.version ?? 1) + 1,
        });
        return { data: { ...row }, error: null };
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
  return { tables, failing, refusedItems, login, queries, client };
}

type Shop = ReturnType<typeof createShop>;

function techUses(shop: Shop, id: string, itemId: string, qty: number) {
  (shop.tables.inventory_movements ??= []).push({
    id,
    organization_id: ORG,
    movement_type: "consume",
    item_id: itemId,
    from_location_id: "truck",
    qty,
    job_id: "job-1",
    created_at: `2026-12-23T10:00:00.000Z`,
  });
}

const partLines = (row: {
  lineItems: Array<{
    inventoryMovementId?: string | null;
    quantity: number;
    unitCents: number;
    noCharge?: boolean;
  }>;
}) =>
  row.lineItems
    .filter((line) => line.inventoryMovementId)
    .map((line) => [line.inventoryMovementId, line.quantity, line.unitCents]);

async function openJobPage() {
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  const [React, { createRoot }, { JobDetail }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("../components/schedule/JobDetail.tsx"),
  ]);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  root.render(React.createElement(JobDetail, { jobId: "job-1" }));
  const button = (text: string) =>
    [...host.querySelectorAll("button")].findLast((row) =>
      row.textContent?.includes(text),
    );
  const click = async (text: string) => {
    await until(() => Boolean(button(text)), `no "${text}" button`);
    button(text)!.click();
  };
  return { host, root, button, click };
}

async function until(
  done: () => boolean,
  message: string,
  tries = 100,
) {
  for (let i = 0; i < tries; i += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

after(() => {
  void browserWindow?.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("PR B billing and parts", () => {
  const env = { ...process.env };
  let shop: Shop;

  beforeEach(async () => {
    installBrowser();
    ORG = `org-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    invalidatePriceBookHydration();
    shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await Promise.all([ensurePriceBookHydrated(), ensureInventoryHydrated()]);
  });

  afterEach(async () => {
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    browserWindow?.localStorage.clear();
    browserWindow?.sessionStorage.clear();
    for (const key of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });

  async function signInAsTech() {
    resetWorkspace();
    invalidatePriceBookHydration();
    ORG = `org-${(shopCount += 1)}`;
    shop = createShop();
    shop.login.role = "tech";
    shop.tables.team_members_visible = [
      {
        id: "mem-tech",
        organization_id: ORG,
        full_name: "Terry Tech",
        auth_user_id: "user-review",
      },
    ];
    shop.tables.jobs[0].assignee_id = "mem-tech";
    shop.tables.inventory_locations[0].tech_member_id = "mem-tech";
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await Promise.all([ensurePriceBookHydrated(), ensureInventoryHydrated()]);
  }

  it("saves, reloads, and sends a No charge line", async () => {
    shop.tables.price_book_items[0].unit_cents = 0;
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const priced = {
      ...invoice,
      lineItems: invoice.lineItems.map((line) =>
        line.inventoryMovementId === "mov-1"
          ? { ...line, noCharge: true, unitCents: 0 }
          : line,
      ),
    };
    upsertInvoice(priced);
    await workspaceWritesSettled();
    const saved = shop.tables.invoices.find((row) => row.id === invoice.id)!;
    const savedLine = (
      saved.line_items as Array<{ inventoryMovementId?: string; noCharge?: boolean }>
    ).find((line) => line.inventoryMovementId === "mov-1");
    assert.equal(savedLine?.noCharge, true);

    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/invoices");
    const reloaded = getInvoicesSnapshot().invoices.find(
      (row) => row.id === invoice.id,
    )!;
    const reloadedLine = reloaded.lineItems.find(
      (line) => line.inventoryMovementId === "mov-1",
    )!;
    assert.equal(reloadedLine.noCharge, true);
    assert.equal(lineNeedsPrice(reloadedLine), false);
    assert.equal(await missingPartsReason(reloaded), null);

    const passFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes(`/api/invoices/${invoice.id}/send`)) {
        const sent = { ...reloaded, status: "sent" as const };
        return new Response(
          JSON.stringify({
            ok: true,
            deferred: false,
            message: "Sent",
            invoice: sent,
            sent: {
              provider: "mock",
              to: "li@chen.test",
              subject: "Invoice",
              body: "Invoice",
            },
          }),
        );
      }
      return passFetch(url, init);
    }) as typeof fetch;

    const result = await sendInvoiceBatch(
      [reloaded.id],
      [
        {
          ...emptyCustomer(),
          id: "cus-1",
          email: "li@chen.test",
          phone: "4155550100",
        },
      ],
    );
    assert.equal(result.sent.length, 1, JSON.stringify(result.skipped));
    assert.equal(result.skipped.length, 0);
  });

  it("still blocks an unpriced line on every send path", async () => {
    shop.tables.price_book_items[0].unit_cents = 0;
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const line = invoice.lineItems.find(
      (row) => row.inventoryMovementId === "mov-1",
    )!;
    assert.equal(lineNeedsPrice(line), true);
    assert.match((await missingPartsReason(invoice)) ?? "", /no price/);
    const result = await sendInvoiceBatch(
      [invoice.id],
      [
        {
          ...emptyCustomer(),
          id: "cus-1",
          email: "li@chen.test",
          phone: "4155550100",
        },
      ],
    );
    assert.equal(result.sent.length, 0);
    assert.match(JSON.stringify(result.skipped), /no price/);
  });

  it("asks for a price again when one typed after No charge is cleared", () => {
    const charge = {
      id: "line-1",
      description: "Ladder rental",
      quantity: 1,
      unitCents: 0,
      needsPrice: true,
    };
    const free = markLineNoCharge(charge);
    assert.equal(lineNeedsPrice(free), false);
    assert.equal(lineIsNoCharge(free), true);
    const priced = clearNoChargeIfPriced(free, 5000);
    assert.equal(lineNeedsPrice(priced), false);
    const cleared = clearNoChargeIfPriced(priced, 0);
    assert.equal(lineIsNoCharge(cleared), false);
    assert.equal(lineNeedsPrice(cleared), true);
  });

  for (const firstSaved of [true, false]) {
    it(`uses the first part once when an added part is refused${firstSaved ? "" : " while the first is still saving"}`, async () => {
      await signInAsTech();
      shop.failing.add("inventory_movements");
      const page = await openJobPage();
      const lines = () => [
        ...page.host.querySelectorAll(".visit-complete-modal .job-parts-line"),
      ];
      const saved = () =>
        (shop.tables.inventory_movements ?? []).map((row) => row.item_id);
      try {
        await page.click("Complete visit");
        await page.click("CAP-45");
        await until(() => lines().length === 1, "part not picked");
        await page.click("Complete visit");
        await until(
          () => /didn't save|Try completing again|failed/i.test(page.host.textContent ?? ""),
          "save failure not shown",
          800,
        );
        shop.failing.delete("inventory_movements");
        shop.refusedItems.add("con");
        if (firstSaved) {
          window.dispatchEvent(new Event("online"));
          await until(() => saved().length === 1, "first part did not save");
        }

        const search = page.host.querySelector(
          ".visit-complete-modal .job-parts-picker input",
        ) as HTMLInputElement;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(search, "CNT-40");
        search.dispatchEvent(new Event("input", { bubbles: true }));
        search.dispatchEvent(new Event("change", { bubbles: true }));
        await page.click("CNT-40");
        await until(() => lines().length === 2, "second part not picked");
        const refused = () =>
          /Not saved: Contactor/.test(page.host.textContent ?? "") &&
          !page.button("Complete visit")?.disabled;
        await page.click("Complete visit");
        await until(refused, "refusal not shown", 600);
        await page.click("Complete visit");
        await until(refused, "second refusal not shown", 600);
        assert.deepEqual(saved(), ["cap"]);
        assert.equal(getJob("job-1")?.status, "in_progress");

        // The refused part was never used, so the tech can take it off.
        const contactor = lines().find((row) => /CNT-40|Contactor/.test(row.textContent ?? ""));
        [...contactor!.querySelectorAll("button")]
          .find((row) => /Remove/.test(row.textContent ?? ""))!
          .click();
        await until(() => lines().length === 1, "part not removed");
        await page.click("Complete visit");
        await until(() => getJob("job-1")?.status === "done", "did not complete", 600);
        assert.deepEqual(saved(), ["cap"]);
        assert.deepEqual(
          getInventorySnapshot()
            .movements.filter((row) => row.jobId === "job-1")
            .map((row) => row.itemId),
          ["cap"],
        );
      } finally {
        page.root.unmount();
      }
    });
  }

  it("lets a tech complete offline with parts, then uses them once after reconnect", async () => {
    await signInAsTech();
    shop.tables.jobs[0].status = "in_progress";
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    online = false;
    const page = await openJobPage();
    try {
      await page.click("Complete visit");
      await page.click("CAP-45");
      await until(
        () => Boolean(page.host.querySelector(".visit-complete-modal .job-parts-line")),
        "part not picked",
      );
      await page.click("Complete visit");
      await until(
        () =>
          getJob("job-1")?.status === "done" ||
          /back online|when you.?re online|save when/i.test(
            page.host.textContent ?? "",
          ),
        "offline complete did not finish",
      );
      assert.equal(getJob("job-1")?.status, "done");
      assert.match(
        page.host.textContent ?? "",
        /back online|when you.?re online|save when/i,
      );
      assert.equal(
        getInventorySnapshot().movements.filter((row) => row.jobId === "job-1")
          .length,
        1,
      );
      assert.equal(shop.tables.inventory_movements?.length ?? 0, 0);

      online = true;
      window.dispatchEvent(new Event("online"));
      await until(
        () => (shop.tables.inventory_movements?.length ?? 0) === 1,
        "queued parts did not save after reconnect",
        200,
      );
      assert.equal(shop.tables.inventory_movements?.length, 1);
      assert.equal(
        getInventorySnapshot().movements.filter((row) => row.jobId === "job-1")
          .length,
        1,
      );
    } finally {
      page.root.unmount();
    }
  });

  it("on retry after a parts save timeout, keeps used parts and adds only the new quantity", async () => {
    shop.failing.add("inventory_movements");
    const page = await openJobPage();
    try {
      await page.click("Complete visit");
      await page.click("CAP-45");
      await until(
        () => Boolean(page.host.querySelector(".visit-complete-modal .job-parts-line")),
        "part not picked",
      );
      await page.click("Complete & open invoice");
      await until(
        () =>
          /didn't save|Try completing again|failed/i.test(
            page.host.textContent ?? "",
          ) || getJob("job-1")?.status === "done",
        "save timeout not shown",
        800,
      );
      assert.equal(getJob("job-1")?.status, "in_progress");
      assert.match(
        page.host.textContent ?? "",
        /didn't save|Try completing again|failed/i,
      );
      assert.equal(
        getInventorySnapshot().movements.filter((row) => row.jobId === "job-1")
          .length,
        1,
      );

      shop.failing.delete("inventory_movements");
      const search = page.host.querySelector(
        ".visit-complete-modal .job-parts-picker input",
      ) as HTMLInputElement | null;
      assert.ok(search, "no parts search");
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(search, "CNT-40");
      search.dispatchEvent(new Event("input", { bubbles: true }));
      search.dispatchEvent(new Event("change", { bubbles: true }));
      await until(
        () => Boolean(page.button("CNT-40")),
        "contactor search miss",
      );
      await page.click("CNT-40");
      await until(
        () =>
          [...page.host.querySelectorAll(".visit-complete-modal .job-parts-line")]
            .length === 2,
        "second part not picked",
      );
      await page.click("Complete & open invoice");
      await until(() => shop.tables.jobs[0].status === "done", "retry did not complete", 200);
      await workspaceWritesSettled();
      const uses = getInventorySnapshot().movements.filter(
        (row) => row.jobId === "job-1",
      );
      assert.equal(uses.filter((row) => row.itemId === "cap").length, 1);
      assert.equal(
        uses.filter((row) => row.itemId === "cap").reduce((sum, row) => sum + row.qty, 0),
        1,
      );
      assert.equal(
        uses.filter((row) => row.itemId === "con").reduce((sum, row) => sum + row.qty, 0),
        1,
      );
      await until(() => Boolean(shop.tables.invoices?.some((row) => row.job_id === "job-1")), "no invoice");
      const billed = getInvoicesSnapshot().invoices.find((row) => row.jobId === "job-1")!;
      assert.equal(partLines(billed).length, 2);
    } finally {
      page.root.unmount();
    }
  });

  it("shows the next invoice number on a direct settings load without loading every invoice", async () => {
    resetWorkspace();
    await ensureWorkspace({ force: true });
    shop.queries.length = 0;
    await loadScreenData("/settings");
    assert.equal(getInvoicesSnapshot().invoices.length, 0);
    assert.equal(getSettingsSnapshot().nextInvoiceNumber, 321);

    const { loadHighestInvoiceNumber } = await import("./invoices.ts");
    const highest = await loadHighestInvoiceNumber();
    assert.equal(highest, 326);
    assert.equal(
      nextInvoiceNumberToShow(getSettingsSnapshot().nextInvoiceNumber, [
        { number: highest },
      ]),
      327,
    );
    assert.equal(getSettingsSnapshot().nextInvoiceNumber, 321);
    const invoiceSelects = shop.queries.filter((row) => row.table === "invoices");
    assert.ok(
      invoiceSelects.some((row) => row.select === "number"),
      JSON.stringify(invoiceSelects),
    );
    assert.equal(
      invoiceSelects.some((row) => row.select === "*"),
      false,
    );
  });
  for (const status of ["draft", "sent"] as const) {
    it(`bills a later visit from the board when the first invoice is ${status}`, async () => {
      completeVisit("job-1");
      const first = await createOrOpenInvoiceForJob("job-1");
      await workspaceWritesSettled();
      const stored = shop.tables.invoices.find((row) => row.id === first.invoice.id)!;
      stored.status = status;
      assert.equal(
        scheduleReturnVisitOnJob({ jobId: "job-1", date: today, startTime: "13:00" }).ok,
        true,
      );
      upsertJob({
        ...getJob("job-1")!,
        charges: [{ id: "c-2", label: "Repair fee", amountCents: 4000, kind: "charge", priceBookItemId: null }],
      });
      completeVisit("job-1");
      await workspaceWritesSettled();
      await loadScreenData(`/jobs?view=day&date=${today}`);

      const result = await createOrOpenInvoiceForJob("job-1");
      await workspaceWritesSettled();
      assert.equal(result.ok, true, result.reason);
      const rows = shop.tables.invoices.filter((row) => row.job_id === "job-1");
      const billed = rows.find((row) => row.id === result.invoice.id)!;
      const labels = (billed.line_items as Array<{ description: string }>).map((l) => l.description);
      assert.ok(labels.includes("Repair fee"));
      if (status === "draft") {
        assert.equal(rows.length, 1);
        assert.equal(result.invoice.id, first.invoice.id);
      } else {
        assert.equal(rows.length, 2);
        assert.equal(billed.visit_index, 2);
        assert.deepEqual(labels, ["Repair fee"]);
      }
      assert.equal(shop.tables.jobs[0].invoice_id, result.invoice.id);
      const again = await createOrOpenInvoiceForJob("job-1");
      assert.equal(again.invoice.id, result.invoice.id);
      assert.equal(again.invoice.lineItems.length, labels.length);
    });
  }

  it("saves what a first invoice billed while the return visit waits", async () => {
    const fee = (id: string, label: string) =>
      ({ id, label, amountCents: 2000, kind: "charge" as const, priceBookItemId: null });
    upsertJob({ ...getJob("job-1")!, charges: [fee("c-1", "Trip fee")] });
    completeVisit("job-1");
    assert.equal(scheduleReturnVisitOnJob({ jobId: "job-1", date: today, startTime: "13:00" }).ok, true);
    await workspaceWritesSettled();

    const first = await createOrOpenInvoiceForJob("job-1");
    await workspaceWritesSettled();
    const row = shop.tables.jobs[0];
    assert.equal(row.invoice_id ?? null, null);
    const visits = row.visits as Array<{ invoiceId: string | null }>;
    assert.equal(visits[0].invoiceId, first.invoice.id);
    assert.equal(visits[1].invoiceId, null);
    const stored = shop.tables.invoices.find((item) => item.id === first.invoice.id)!;
    assert.ok((stored.billed_job_items as string[]).includes("charge:c-1"));
    stored.status = "sent";

    upsertJob({ ...getJob("job-1")!, charges: [...getJob("job-1")!.charges, fee("c-2", "Repair fee")] });
    completeVisit("job-1");
    await workspaceWritesSettled();
    await loadScreenData(`/jobs?view=day&date=${today}`);
    const result = await createOrOpenInvoiceForJob("job-1");
    await workspaceWritesSettled();
    assert.equal(result.created, true, result.reason);
    assert.deepEqual(result.invoice.lineItems.map((l) => l.description), ["Repair fee"]);
  });
});
