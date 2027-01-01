import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer } from "./customers.ts";
import { consumePartsOnJob, ensureInventoryHydrated, getInventorySnapshot, getRefusedPartsMessage, qtyAt } from "./inventory.ts";
import {
  addPartLinesToDraft,
  buildInvoiceLinesFromJob,
  createOrOpenInvoiceForJob,
  dueDateFromTerms,
  getInvoicesSnapshot,
  lineNeedsPrice,
  sendInvoiceBatch,
  upsertInvoice,
} from "./invoices.ts";
import { createPartsRequest, markRequestFulfilledOnReturn } from "./parts-requests.ts";
import { getJob } from "./schedule.ts";
import { deliverInvoiceSend } from "./invoice-send.ts";
import { saveBookItem, savePart } from "./item-catalog.ts";
import { typedLineLooksLikePart } from "./job-part-lines.ts";
import { createPartsInvoice, loadPartsBilledTwice, loadUnbilledPartLines, missingPartsReason } from "./job-parts-billing.ts";
import {
  archivePriceBookItem,
  duplicatePriceBookItem,
  emptyPriceBookItem,
  ensurePriceBookHydrated,
  getPriceBookSnapshot,
  invalidatePriceBookHydration,
} from "./price-book.ts";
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
/** A new shop per test: the stock store loads each shop only once. */
let ORG = "";
let shopCount = 0;
const today = new Date().toISOString().slice(0, 10);

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/schedule" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document", "Event", "CustomEvent", "localStorage", "sessionStorage", "HTMLElement", "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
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
        id: "cus-1", organization_id: ORG, company_name: "Chen HVAC",
        customer_type: "commercial", first_name: "Li", last_name: "Chen",
        labor_rate_cents: 10000,
      },
    ],
    jobs: [
      {
        id: "job-1", organization_id: ORG, kind: "job", title: "No cooling",
        customer_id: "cus-1", date: today, status: "scheduled",
        price_book_lines: [], charges: [], price_cents: 9500, billing_type: "time_and_materials",
      },
    ],
    inventory_locations: [
      { id: "truck", organization_id: ORG, location_type: "truck", name: "Truck 1", active: true },
    ],
    inventory_items: [
      { id: "cap", organization_id: ORG, sku: "CAP-45", name: "Capacitor", cost_cents: 1400, last_cost_cents: 1400, price_cents: 1, active: true },
      { id: "con", organization_id: ORG, sku: "CNT-40", name: "Contactor", cost_cents: 1800, last_cost_cents: 1800, price_cents: 1, active: true },
    ],
    inventory_balances: [
      { organization_id: ORG, location_id: "truck", item_id: "cap", qty: 10 },
      { organization_id: ORG, location_id: "truck", item_id: "con", qty: 10 },
    ],
    price_book_items: [
      { id: "pbi-inv-cap", organization_id: ORG, name: "Capacitor", unit_cents: 3800, item_type: "material", inventory_item_id: "cap", archived: false },
      { id: "pbi-inv-con", organization_id: ORG, name: "Contactor", unit_cents: 4500, item_type: "material", inventory_item_id: "con", archived: false },
      { id: "tune", organization_id: ORG, name: "Tune-up", unit_cents: 9900, item_type: "labor", sku: "TU-1", archived: false },
    ],
  };
  const failing = new Set<string>();
  /** Tables whose writes the database's access rules reject. */
  const refusing = new Set<string>();
  const login = { role: "owner" };
  const writes: Array<{ table: string; rows: Row[] }> = [];
  const rowsOf = (table: string) => (tables[table.replace(/_no_prices$/, "")] ??= []);

  function put(table: string, payload: Row | Row[]) {
    const incoming = Array.isArray(payload) ? payload : [payload];
    writes.push({ table, rows: incoming });
    for (const row of incoming) {
      const found = rowsOf(table).find((old) =>
        row.id ? old.id === row.id : old.item_id === row.item_id && old.location_id === row.location_id,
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
    builder.like = (column: string, pattern: string) => {
      filters.push((row) => String(row[column] ?? "").startsWith(pattern.replace(/%$/, "")));
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = () => {
      if (failing.has(table)) return { data: null, error: { message: `${table} failed` } };
      if (write && refusing.has(table)) {
        return { data: null, error: { code: "42501", message: "row-level security" } };
      }
      if (write) {
        put(table, write);
        return { data: null, error: null };
      }
      if (table === "organization_members") {
        return { data: { organization_id: ORG, role: login.role }, error: null };
      }
      if (table === "organizations" || table === "organizations_no_prices") {
        return {
          data: {
            id: ORG, name: "Review Shop", slug: "review-shop",
            settings: { businessName: "Review Shop" }, seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
      if (patch && !found.length && table.endsWith("_staff")) found.push({});
      if (patch) for (const row of found) Object.assign(row, patch);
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
        data: { session: { user: { id: "user-review", email: "office@review.test", user_metadata: {} } } },
        error: null,
      }),
    },
    rpc: async (name: string, args: Row) => {
      if (name === "save_inventory_stock") {
        if (failing.has("inventory_movements") || failing.has("save_inventory_stock")) {
          return { data: null, error: { message: "inventory_movements failed" } };
        }
        if (refusing.has("inventory_balances") || refusing.has("save_inventory_stock")) {
          return { data: null, error: { code: "42501", message: "row-level security" } };
        }
        const movements = Array.isArray(args.p_movements) ? (args.p_movements as Row[]) : [];
        const changed: Row[] = [];
        for (const movement of movements) {
          if (rowsOf("inventory_movements").some((row) => row.id === movement.id)) continue;
          rowsOf("inventory_movements").push({ ...movement });
          const qty = Number(movement.qty) || 0;
          const touch = (locationId: unknown, delta: number) => {
            if (!locationId) return;
            const found = rowsOf("inventory_balances").find(
              (row) => row.location_id === locationId && row.item_id === movement.item_id,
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
        const invoice = { ...(args.p_invoice as Row), organization_id: ORG, number: 101, version: 1 };
        if (rowsOf("invoices").some((row) => row.id === invoice.id)) {
          return { data: null, error: { message: "duplicate key" } };
        }
        rowsOf("invoices").push(invoice);
        return { data: { invoice, created: true }, error: null };
      }
      if (name === "save_invoice_with_retention") {
        if (failing.has("save_invoice_with_retention")) {
          return { data: null, error: { message: "save_invoice_with_retention failed" } };
        }
        const row = rowsOf("invoices").find((item) => item.id === args.p_id)!;
        Object.assign(row, args.p_patch as Row, { version: Number(row.version) + 1 });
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
  return { tables, failing, refusing, login, writes, client };
}

type Shop = ReturnType<typeof createShop>;

/** A tech on another phone records a part: only the database knows. */
function techUses(shop: Shop, id: string, itemId: string, qty: number) {
  (shop.tables.inventory_movements ??= []).push({
    id, organization_id: ORG, movement_type: "consume", item_id: itemId,
    from_location_id: "truck", qty, job_id: "job-1", created_at: `2026-12-23T10:00:00.000Z`,
  });
}

const partLines = (row: { lineItems: Array<{ inventoryMovementId?: string | null; quantity: number; unitCents: number }> }) =>
  row.lineItems
    .filter((line) => line.inventoryMovementId)
    .map((line) => [line.inventoryMovementId, line.quantity, line.unitCents]);

/** Renders the real job page on job-1. */
async function openJobPage() {
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.requestAnimationFrame = (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), 0);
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
    // The dialog renders last, so prefer it over a match on the page behind it.
    [...host.querySelectorAll("button")].findLast((row) => row.textContent?.includes(text));
  const click = async (text: string) => {
    await until(() => Boolean(button(text)), `no "${text}" button`);
    button(text)!.click();
  };
  return { host, root, button, click };
}

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

after(() => {
  // Modules the invoice code imports in the background can keep this process alive.
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("one item, one price", () => {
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
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });

  const book = (id: string) => getPriceBookSnapshot().items.find((row) => row.id === id)!;
  const saved = (id: string) => shop.tables.price_book_items.find((row) => row.id === id)!;

  /** Signs in again as the tech who drives "truck". The shop also has a warehouse. */
  async function signInAsTech(truckOwner = "mem-tech") {
    resetWorkspace();
    invalidatePriceBookHydration();
    ORG = `org-${(shopCount += 1)}`;
    shop = createShop();
    shop.login.role = "tech";
    shop.tables.team_members_visible = [
      { id: "mem-tech", organization_id: ORG, full_name: "Terry Tech", auth_user_id: "user-review" },
    ];
    shop.tables.jobs[0].assignee_id = "mem-tech";
    shop.tables.inventory_locations[0].tech_member_id = truckOwner;
    shop.tables.inventory_locations.push(
      { id: "wh", organization_id: ORG, location_type: "warehouse", name: "Shop", active: true },
    );
    shop.tables.inventory_balances.push(
      { organization_id: ORG, location_id: "wh", item_id: "cap", qty: 5 },
    );
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await Promise.all([ensurePriceBookHydrated(), ensureInventoryHydrated()]);
  }
  const use = (locationId: string, itemId = "cap") =>
    consumePartsOnJob({ jobId: "job-1", locationId, lines: [{ itemId, qty: 1 }] });

  it("lets a tech use parts from their own truck only", async () => {
    await signInAsTech();
    const shopStock = use("wh");
    assert.match(shopStock.ok ? "" : shopStock.reason, /your own stock/);
    assert.equal(use("truck").ok, true);
    await until(() => shop.tables.inventory_movements?.length === 1, "part not saved");
    assert.equal(getRefusedPartsMessage("job-1"), null);

    await signInAsTech("mem-other");
    assert.equal(use("truck").ok, false);
  });

  it("offers a tech only their truck, and says what to do without one", async () => {
    await signInAsTech();
    shop.tables.jobs[0].status = "in_progress";
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    let page = await openJobPage();
    await page.click("Complete visit");
    await until(() => Boolean(page.host.querySelector(".job-parts-picker select")), "no picker");
    assert.deepEqual(
      [...page.host.querySelectorAll(".job-parts-picker option")].map((row) => row.textContent),
      ["Terry Tech (yours)"],
    );
    page.root.unmount();

    await signInAsTech("mem-other");
    shop.tables.jobs[0].status = "in_progress";
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    page = await openJobPage();
    await page.click("Complete visit");
    await until(() => /add what you used as a charge/.test(page.host.textContent ?? ""), "no advice");
    assert.equal(page.host.querySelector(".job-parts-picker select"), null);
    page.root.unmount();
  });

  it("tells a tech when a part is refused, and still saves the next one", async () => {
    await signInAsTech();
    shop.refusing.add("inventory_balances");
    assert.equal(use("truck").ok, true);
    await until(() => Boolean(getRefusedPartsMessage("job-1")), "refusal not reported");
    assert.match(getRefusedPartsMessage("job-1")!, /Not saved: Capacitor × 1\. Add it as a charge/);
    await until(() => qtyAt(getInventorySnapshot(), "truck", "cap") === 10, "stock not put back");

    shop.refusing.clear();
    assert.equal(use("truck", "con").ok, true);
    await until(() => shop.tables.inventory_movements?.length === 1, "next part not saved");
    assert.equal(shop.tables.inventory_movements[0].item_id, "con");
  });

  it("changes the price book when a part's price is edited, and writes no stock price", async () => {
    const result = await savePart({ id: "cap", costCents: 1500, lastCostCents: 1500 }, 4100);
    assert.equal(result.ok, true);
    assert.equal(book("pbi-inv-cap").unitCents, 4100);
    assert.equal(saved("pbi-inv-cap").unit_cents, 4100);
    const stock = shop.tables.inventory_items.find((row) => row.id === "cap");
    assert.equal(stock?.cost_cents, 1500);
    assert.equal(
      shop.writes
        .filter((write) => write.table === "inventory_items")
        .some((write) => write.rows.some((row) => "price_cents" in row)),
      false,
    );
  });

  it("creates the price book item with a new part, and says so when the price fails", async () => {
    const ok = await savePart({ sku: "FLT-1", name: "Filter" }, 1800);
    assert.ok(ok.ok);
    assert.equal(saved(`pbi-inv-${ok.item.id}`).unit_cents, 1800);

    shop.failing.add("price_book_items");
    const half = await savePart({ sku: "FLT-2", name: "Filter 2" }, 1900);
    assert.equal(half.ok, false);
    assert.match(half.ok ? "" : half.reason, /was saved, but its price wasn't/);
  });

  it("saves only the edited item, so another person's change survives", async () => {
    saved("tune").unit_cents = 12000; // someone else, after this page loaded
    const result = await saveBookItem({ ...book("pbi-inv-con"), unitCents: 4700 });
    assert.equal(result.ok, true);
    assert.equal(saved("pbi-inv-con").unit_cents, 4700);
    assert.equal(saved("tune").unit_cents, 12000);
  });

  it("keeps the old price on screen when a save fails", async () => {
    shop.failing.add("price_book_items");
    const result = await saveBookItem({ ...book("tune"), unitCents: 1 });
    assert.deepEqual(result, { ok: false, reason: "price_book_items failed" });
    assert.equal(book("tune").unitCents, 9900);
  });

  it("refuses a second item for a part and a SKU already in use", async () => {
    const twice = await saveBookItem({ ...emptyPriceBookItem(), name: "Cap again", inventoryItemId: "cap" });
    assert.match(twice.ok ? "" : twice.reason, /already linked to “Capacitor”/);
    const sku = await saveBookItem({ ...emptyPriceBookItem(), name: "Other", sku: "cap-45" });
    assert.match(sku.ok ? "" : sku.reason, /already used by “Capacitor”/);
    const part = await savePart({ sku: "tu-1", name: "Part" }, 100);
    assert.match(part.ok ? "" : part.reason, /already used by price book item “Tune-up”/);
  });

  it("shows the next invoice number past ones already issued", async () => {
    const { nextInvoiceNumberToShow } = await import("./invoices.ts");
    assert.equal(nextInvoiceNumberToShow(321, [{ number: 322 }, { number: 326 }]), 327);
    assert.equal(nextInvoiceNumberToShow(400, [{ number: 326 }]), 400);
  });

  it("refuses to archive the price book item that prices a stock part", async () => {
    const result = await archivePriceBookItem("pbi-inv-cap");
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /selling price for a stock part/);
    assert.equal(saved("pbi-inv-cap").archived, false);
  });

  it("does not copy the part link when duplicating", async () => {
    const copy = await duplicatePriceBookItem("pbi-inv-cap");
    assert.ok(copy.ok);
    assert.equal(copy.item.inventoryItemId, null);
  });

  it("bills parts a tech recorded elsewhere once, at today's price", async () => {
    techUses(shop, "mov-1", "cap", 2);
    techUses(shop, "mov-2", "con", 1);
    saved("pbi-inv-cap").unit_cents = 4000; // changed since this page loaded
    const first = await createOrOpenInvoiceForJob("job-1");
    assert.ok(first.ok, first.reason);
    assert.deepEqual(partLines(first.invoice), [["mov-1", 2, 4000], ["mov-2", 1, 4500]]);
    assert.ok(first.invoice.lineItems.some((line) => line.unitCents === 9500));

    const again = await createOrOpenInvoiceForJob("job-1");
    assert.equal(again.created, false);
    assert.equal(partLines(again.invoice).length, 2);
    assert.equal(shop.tables.invoices.length, 1);
    assert.deepEqual(await loadUnbilledPartLines("job-1"), []);
  });

  it("does not put back a part line the office deleted, but reports it", async () => {
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    upsertInvoice({
      ...invoice,
      lineItems: invoice.lineItems.filter((line) => !line.inventoryMovementId),
    });
    const again = await createOrOpenInvoiceForJob("job-1");
    assert.deepEqual(partLines(again.invoice), []);
    assert.equal((await loadUnbilledPartLines("job-1")).length, 1);
  });

  it("adds just-used parts to a draft and leaves a sent invoice alone", async () => {
    await createOrOpenInvoiceForJob("job-1");
    const use = () => {
      const result = consumePartsOnJob({
        jobId: "job-1", locationId: "truck", lines: [{ itemId: "cap", qty: 1 }],
      });
      assert.ok(result.ok);
      return result.movementIds;
    };
    const draft = await createOrOpenInvoiceForJob("job-1", { justUsedMovementIds: use() });
    assert.equal(partLines(draft.invoice).length, 1);
    await workspaceWritesSettled();

    const current = getInvoicesSnapshot().invoices.find((row) => row.id === draft.invoice.id)!;
    upsertInvoice({ ...current, status: "sent" });
    const sent = await createOrOpenInvoiceForJob("job-1", { justUsedMovementIds: use() });
    assert.equal(partLines(sent.invoice).length, 1);
    assert.equal((await loadUnbilledPartLines("job-1")).length, 1);
  });

  it("bills parts used after the job was invoiced on one separate invoice", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    upsertInvoice({ ...invoice, status: "paid" });
    await workspaceWritesSettled();
    techUses(shop, "mov-1", "cap", 2);
    const paid = getInvoicesSnapshot().invoices.find((row) => row.id === invoice.id)!;

    const both = await Promise.all([createPartsInvoice(paid), createPartsInvoice(paid)]);
    assert.deepEqual(both.map((row) => row.ok).sort(), [false, true]);
    const parts = both.find((row) => row.ok)!.invoice;
    assert.equal(parts.jobId, null);
    assert.equal(parts.customerId, "cus-1");
    assert.deepEqual(partLines(parts), [["mov-1", 2, 3800]]);
    assert.deepEqual(await loadUnbilledPartLines("job-1"), []);
    assert.equal((await createPartsInvoice(paid)).reason, "Already billed");

    // Voiding it frees the part to be billed again.
    shop.tables.invoices.find((row) => row.id === parts.id)!.status = "void";
    const again = await createPartsInvoice(paid);
    assert.ok(again.ok, again.reason);
    assert.notEqual(again.invoice.id, parts.id);
  });

  it("holds a parts invoice while another part used on the job is not billed", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    upsertInvoice({ ...invoice, status: "paid" });
    await workspaceWritesSettled();
    techUses(shop, "mov-1", "cap", 1);
    const paid = getInvoicesSnapshot().invoices.find((row) => row.id === invoice.id)!;
    const created = await createPartsInvoice(paid);
    assert.ok(created.ok, created.reason);
    techUses(shop, "mov-2", "con", 1);
    assert.match(
      (await missingPartsReason(created.invoice)) ?? "",
      /^1 part used on the job not billed/,
    );
  });

  it("says why a draft with an unbilled part shouldn't go out from a list", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    assert.equal(await missingPartsReason(invoice), null);
    techUses(shop, "mov-1", "cap", 1);
    assert.match((await missingPartsReason(invoice)) ?? "", /^1 part used on the job not billed/);
    shop.failing.add("inventory_movements");
    assert.match((await missingPartsReason(invoice)) ?? "", /Couldn't check/);
    assert.equal(await missingPartsReason({ ...invoice, jobId: null }), null);
  });

  it("holds a draft back from batch send while a part isn't billed", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    techUses(shop, "mov-1", "cap", 1);
    const result = await sendInvoiceBatch([invoice.id], [
      { ...emptyCustomer(), id: "cus-1", email: "li@chen.test", phone: "4155550100" },
    ]);
    assert.equal(result.sent.length, 0);
    assert.match(JSON.stringify(result.skipped), /1 part used on the job not billed/);
  });

  it("keeps edits made while the parts were loading, and adds each part once", async () => {
    const { invoice: opened } = await createOrOpenInvoiceForJob("job-1");
    techUses(shop, "mov-1", "cap", 1);
    const lines = await loadUnbilledPartLines("job-1");
    // Edited in this tab after the notice was clicked, before the parts came back.
    upsertInvoice({ ...opened, memo: "PO 4421" });
    const added = await addPartLinesToDraft(opened, lines);
    assert.equal(added.memo, "PO 4421");
    assert.deepEqual(partLines(await addPartLinesToDraft(opened, lines)), [["mov-1", 1, 3800]]);
    await workspaceWritesSettled();
    assert.equal(shop.tables.invoices[0].memo, "PO 4421");
  });

  it("leaves an invoice alone that was sent while the parts were loading", async () => {
    const { invoice: opened } = await createOrOpenInvoiceForJob("job-1");
    techUses(shop, "mov-1", "cap", 1);
    const lines = await loadUnbilledPartLines("job-1");
    upsertInvoice({ ...opened, status: "sent" });
    const after = await addPartLinesToDraft(opened, lines);
    assert.equal(after.status, "sent");
    assert.deepEqual(partLines(after), []);
    await workspaceWritesSettled();
    assert.equal(shop.tables.invoices[0].status, "sent");
  });

  it("sends an invoice only after its last change is saved", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    let memoWhenSent: unknown;
    globalThis.fetch = (async () => {
      memoWhenSent = shop.tables.invoices[0].memo;
      return new Response(JSON.stringify({ ok: true, message: "Sent", invoice: null }));
    }) as typeof fetch;
    upsertInvoice({ ...invoice, memo: "With parts" });
    await deliverInvoiceSend({ invoice, customer: null, channel: "email" });
    assert.equal(memoWhenSent, "With parts");
  });

  it("holds back a list send while a part has no price", async () => {
    saved("pbi-inv-cap").unit_cents = 0;
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    assert.match((await missingPartsReason(invoice)) ?? "", /1 line has no price/);
    // A separate parts invoice has no job link and needs the same check.
    assert.match((await missingPartsReason({ ...invoice, jobId: null })) ?? "", /no price/);
  });

  it("finishing a return visit leaves the office's work on the parts alone", async () => {
    const calls: Array<{ method?: string; url: string; body: string }> = [];
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ method: init?.method, url: String(url), body: String(init?.body ?? "") });
      return new Response("[]", { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const made = createPartsRequest({
      jobId: "job-1",
      problemNotes: "Bad capacitor",
      lines: [{ itemId: null, freeTextName: "Some capacitor", qty: 1 }],
    });
    assert.ok(made.ok);
    await settle();
    calls.length = 0;
    markRequestFulfilledOnReturn("job-1");
    await settle();
    const saves = calls.filter((call) => call.url.includes("/parts_request"));
    assert.deepEqual(
      saves.map((call) => [call.method, Object.keys(JSON.parse(call.body)).sort()]),
      [
        ["PATCH", ["fulfilled_at", "status", "updated_at"]],
        ["PATCH", ["status", "updated_at"]],
      ],
    );
    assert.match(saves[1].url, /status=neq\.cancelled/);
  });

  it("holds back a list send while a job charge has no price", async () => {
    const [unpriced, priced, discount] = buildInvoiceLinesFromJob(
      {
        ...getJob("job-1")!,
        billingType: "flat_rate",
        priceCents: null,
        priceBookLines: [],
        charges: [
          { id: "c1", label: "Ladder rental", kind: "charge", amountCents: 0 },
          { id: "c2", label: "Trip fee", kind: "charge", amountCents: 5000 },
          { id: "c3", label: "Goodwill", kind: "discount", amountCents: 0 },
        ],
      },
      10000,
    );
    assert.deepEqual([unpriced, priced, discount].map(lineNeedsPrice), [true, false, false]);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const held = { ...invoice, jobId: null, lineItems: [unpriced, priced] };
    assert.match((await missingPartsReason(held)) ?? "", /1 line has no price/);
    const fixed = { ...held, lineItems: [{ ...unpriced, unitCents: 4000 }, priced] };
    assert.equal(await missingPartsReason(fixed), null);
  });

  it("warns when a change order bills a part that was already billed as used", async () => {
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const coLine = {
      id: "line-co-1", description: "CO-1 Capacitor", quantity: 1, unitCents: 3800,
      priceBookItemId: "pbi-inv-cap", changeOrderId: "co-1",
    };
    assert.deepEqual(await loadPartsBilledTwice(invoice), []);
    // Approved while the job invoice is a draft: the line lands on it.
    const both = { ...invoice, lineItems: [...invoice.lineItems, coLine] };
    upsertInvoice(both);
    assert.deepEqual(await loadPartsBilledTwice(both), ["Capacitor"]);
    assert.match((await missingPartsReason(both)) ?? "", /Capacitor may be billed twice/);
    assert.deepEqual(await loadPartsBilledTwice({ ...both, status: "sent" }), []);

    // Approved after it was sent: the line gets its own invoice.
    upsertInvoice({ ...invoice, status: "sent" });
    await workspaceWritesSettled();
    const separate = { ...invoice, id: "inv-co-1", changeOrderId: "co-1", lineItems: [coLine] };
    shop.tables.invoices.push({
      ...shop.tables.invoices[0], id: "inv-co-1", change_order_id: "co-1",
      status: "draft", line_items: [coLine],
    });
    assert.deepEqual(await loadPartsBilledTwice(separate), ["Capacitor"]);
    assert.match((await missingPartsReason(separate)) ?? "", /may be billed twice/);

    // A second capacitor really was used, so nothing is billed twice.
    techUses(shop, "mov-2", "cap", 1);
    assert.deepEqual(await loadPartsBilledTwice(separate), []);
    assert.equal(await missingPartsReason(separate), null);
  });

  it("warns about a change order part typed by hand", async () => {
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const typed = (description: string) => ({
      ...invoice,
      lineItems: [...invoice.lineItems, {
        id: "line-co-1", description, quantity: 1, unitCents: 5000,
        priceBookItemId: null, changeOrderId: "co-1",
      }],
    });
    for (const text of ["CO-1: capacitors", "CO-1: Replace capacitor — found on site", "CO-1: Part cap-45"]) {
      upsertInvoice(typed(text));
      assert.deepEqual(await loadPartsBilledTwice(typed(text)), ["Capacitor"], text);
    }
    for (const text of ["CO-1: Contactor", "CO-1: Labor to replace capacitor", "CO-1: 45"]) {
      upsertInvoice(typed(text));
      assert.deepEqual(await loadPartsBilledTwice(typed(text)), [], text);
    }
  });

  it("matches the ways people type a part's name", () => {
    const cap = { id: "c", name: "45/5 µF dual run capacitor", sku: "HVAC-CAP-45" };
    const filter = { id: "f", name: "16×25×1 air filter", sku: "HVAC-FLT-16" };
    for (const text of ["Capacitor", "45/5 uF capacitor", "Replace dual run capacitor", "hvac-cap-45"]) {
      assert.ok(typedLineLooksLikePart(`CO-1: ${text}`, cap), text);
    }
    assert.ok(typedLineLooksLikePart("CO-1: 16x25x1 filters", filter));
    for (const text of ["HVAC", "HVAC repair", "40A contactor", "Install", "Labor, dual run capacitor"]) {
      assert.ok(!typedLineLooksLikePart(`CO-1: ${text}`, cap), text);
    }
  });

  it("warns on a parts invoice when the change order was already sent", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const sent = {
      ...invoice, status: "sent" as const,
      lineItems: [...invoice.lineItems, {
        id: "line-co-1", description: "CO-1: capacitor", quantity: 1, unitCents: 5000,
        priceBookItemId: null, changeOrderId: "co-1",
      }],
    };
    upsertInvoice(sent);
    techUses(shop, "mov-1", "cap", 1);
    const parts = await createPartsInvoice(sent);
    assert.ok(parts.ok, parts.reason);
    assert.deepEqual(await loadPartsBilledTwice(parts.invoice), ["Capacitor"]);
    assert.match((await missingPartsReason(parts.invoice)) ?? "", /may be billed twice/);
  });

  it("does not warn about a change order part nobody has used yet", async () => {
    techUses(shop, "mov-1", "con", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    const next = {
      ...invoice,
      lineItems: [...invoice.lineItems, {
        id: "line-co-1", description: "CO-1 Capacitor", quantity: 1, unitCents: 3800,
        priceBookItemId: "pbi-inv-cap", changeOrderId: "co-1",
      }],
    };
    upsertInvoice(next);
    assert.deepEqual(await loadPartsBilledTwice(next), []);
  });

  it("uses the parent account's payment terms when it pays the bill", async () => {
    Object.assign(shop.tables.customers[0], {
      profile: { parentCustomerId: "cus-hq", billToParent: true, paymentTerms: "upon_receipt" },
    });
    shop.tables.customers.push({
      ...shop.tables.customers[0], id: "cus-hq", company_name: "Chen HQ",
      profile: { paymentTerms: "net_30" },
    });
    // A refreshed job page loads only the job's own customer to begin with.
    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/jobs/job-1");
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    assert.equal(invoice.dueDate, dueDateFromTerms(invoice.issueDate, "net_30", 0));
    upsertInvoice({ ...invoice, status: "paid" });
    techUses(shop, "mov-1", "cap", 1);
    const parts = await createPartsInvoice({ ...invoice, status: "paid" });
    assert.ok(parts.ok, parts.reason);
    assert.equal(parts.invoice.dueDate, dueDateFromTerms(parts.invoice.issueDate, "net_30", 0));
  });

  it("uses parts once when Complete is clicked twice while the report is emailing", async () => {
    Object.assign(shop.tables.customers[0], { email: "li@chen.test" });
    Object.assign(shop.tables.jobs[0], {
      status: "in_progress", customer_report_notes: "Replaced capacitor",
    });
    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    let finishEmail = () => {};
    const emailing = new Promise<void>((resolve) => (finishEmail = resolve));
    const passFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes("/service-report/send")) {
        await emailing;
        return new Response(JSON.stringify({ ok: true, message: "Report sent" }));
      }
      return passFetch(url, init);
    }) as typeof fetch;
    const page = await openJobPage();
    try {
      await page.click("Complete visit");
      await page.click("CAP-45");
      await until(() => Boolean(page.host.querySelector(".visit-complete-modal .job-parts-line")), "part not picked");
      await page.click("Complete & open invoice");
      await new Promise((resolve) => setTimeout(resolve, 60));
      page.button("Complete & open invoice")?.click();
      await new Promise((resolve) => setTimeout(resolve, 60));
      finishEmail();
      await until(() => Boolean(shop.tables.invoices?.length), "no invoice");
      await workspaceWritesSettled();
      assert.equal(getInventorySnapshot().movements.filter((row) => row.jobId === "job-1").length, 1);
      assert.equal(partLines(getInvoicesSnapshot().invoices[0]).length, 1);
    } finally {
      finishEmail();
      page.root.unmount();
    }
  });

  it("does not report parts added when the invoice save fails", async () => {
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    techUses(shop, "mov-1", "cap", 1);
    const lines = await loadUnbilledPartLines("job-1");
    shop.failing.add("save_invoice_with_retention");
    const after = await addPartLinesToDraft(invoice, lines);
    shop.failing.delete("save_invoice_with_retention");
    assert.deepEqual(partLines(after), []);
    assert.equal(
      (shop.tables.invoices[0].line_items as Array<{ inventoryMovementId?: string }>).some(
        (line) => line.inventoryMovementId,
      ),
      false,
    );
  });

  it("shows the notice on the job page as soon as a part is used", async () => {
    Object.assign(shop.tables.jobs[0], { status: "in_progress", visit_billing_mode: "manual" });
    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    upsertInvoice({ ...invoice, status: "sent" });
    await workspaceWritesSettled();
    const page = await openJobPage();
    try {
      await page.click("Complete visit");
      await page.click("CAP-45");
      await until(() => Boolean(page.host.querySelector(".visit-complete-modal .job-parts-line")), "part not picked");
      await page.click("Complete visit");
      await until(() => /1 part used on this job/.test(page.host.textContent ?? ""), "no notice");
    } finally {
      page.root.unmount();
    }
  });

  it("shows unbilled parts on a job that has no invoice yet", async () => {
    Object.assign(shop.tables.jobs[0], { status: "done", visit_billing_mode: "manual" });
    techUses(shop, "mov-1", "cap", 1);
    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/jobs/job-1");
    const page = await openJobPage();
    try {
      await until(
        () => /1 part used on this job/.test(page.host.textContent ?? ""),
        "no notice before an invoice exists",
      );
    } finally {
      page.root.unmount();
    }
  });

  it("creates no invoice when parts or prices can't be loaded", async () => {
    techUses(shop, "mov-1", "cap", 1);
    for (const table of ["inventory_movements", "price_book_items"]) {
      shop.failing.add(table);
      const result = await createOrOpenInvoiceForJob("job-1");
      assert.equal(result.ok, false);
      assert.match(result.reason ?? "", /Couldn't load the parts/);
      shop.failing.delete(table);
    }
    assert.equal(shop.tables.invoices?.length ?? 0, 0);
  });

  it("puts an unpriced part on the invoice at $0 for the office to price", async () => {
    saved("pbi-inv-cap").unit_cents = 0;
    techUses(shop, "mov-1", "cap", 1);
    const { invoice } = await createOrOpenInvoiceForJob("job-1");
    assert.deepEqual(partLines(invoice), [["mov-1", 1, 0]]);
  });
});

describe("one item, one price migration", () => {
  const sql = readFileSync(
    new URL("../../supabase/migrations/20270123020000_one_item_one_price.sql", import.meta.url),
    "utf8",
  );
  it("is safe to run twice and gives each part one row", () => {
    assert.match(sql, /add column if not exists sku/);
    assert.match(sql, /'pbi-inv-' \|\| i\.id/);
    assert.match(sql, /where not exists[\s\S]*p\.inventory_item_id = i\.id/);
    assert.match(sql, /on conflict \(id\) do nothing/);
    assert.match(sql, /create unique index if not exists price_book_items_one_per_part_idx/);
    assert.doesNotMatch(sql, /drop (table|column)/i);
  });
});
