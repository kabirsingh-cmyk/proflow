import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  adjustStock,
  consumePartsOnJob,
  createPurchaseOrder,
  ensureInventoryHydrated,
  getInventorySnapshot,
  getInventorySyncError,
  postCount,
  qtyAt,
  receivePurchaseOrder,
  receiveStock,
  sendQueuedInventoryWrites,
  startCount,
  updateCountLine,
} from "./inventory.ts";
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
  browserWindow = new Window({ url: "http://localhost/inventory" }) as Window & {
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
        assignee_id: "mem-tech",
        price_book_lines: [],
        charges: [],
      },
    ],
    team_members_visible: [
      {
        id: "mem-tech",
        organization_id: ORG,
        full_name: "Terry Tech",
        auth_user_id: "user-review",
      },
    ],
    inventory_locations: [
      {
        id: "wh",
        organization_id: ORG,
        location_type: "warehouse",
        name: "Shop",
        active: true,
      },
      {
        id: "truck",
        organization_id: ORG,
        location_type: "truck",
        name: "Truck 1",
        tech_member_id: "mem-tech",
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
        supplier_sku: "JOH-CAP45",
        supplier_id: "sup-1",
        active: true,
      },
      {
        id: "flt",
        organization_id: ORG,
        sku: "FLT-16",
        name: "Filter",
        cost_cents: 450,
        last_cost_cents: 450,
        supplier_sku: "SUP-F1625",
        active: true,
      },
    ],
    inventory_balances: [
      { organization_id: ORG, location_id: "truck", item_id: "cap", qty: 5 },
      { organization_id: ORG, location_id: "truck", item_id: "flt", qty: 0 },
      { organization_id: ORG, location_id: "wh", item_id: "cap", qty: 10 },
      { organization_id: ORG, location_id: "wh", item_id: "flt", qty: 8 },
    ],
    inventory_movements: [],
    inventory_transfers: [],
    inventory_counts: [],
    inventory_suppliers: [
      { id: "sup-1", organization_id: ORG, name: "Johnstone", active: true },
    ],
    inventory_purchase_orders: [
      {
        id: "po-1",
        organization_id: ORG,
        po_number: "PO-1041",
        supplier_id: "sup-1",
        status: "ordered",
        location_id: "wh",
        lines: [
          {
            itemId: "cap",
            qtyOrdered: 5,
            qtyReceived: 0,
            unitCostCents: 1400,
            supplierSku: "JOH-CAP45",
          },
        ],
        note: "",
        created_by_name: "Ops",
        received_by_name: "",
      },
    ],
  };
  const failing = new Set<string>();
  const refusing = new Set<string>();
  const login = { role: "owner" };
  const writes: Array<{ table: string; rows: Row[] }> = [];
  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);

  function put(table: string, payload: Row | Row[]) {
    const incoming = Array.isArray(payload) ? payload : [payload];
    writes.push({ table, rows: incoming });
    if (table === "inventory_purchase_orders") {
      for (const row of incoming) {
        const clash = rowsOf(table).find(
          (old) =>
            old.id !== row.id &&
            String(old.po_number) === String(row.po_number) &&
            String(old.organization_id) === String(row.organization_id),
        );
        if (clash) {
          const error = {
            code: "23505",
            message: "duplicate key value violates unique constraint",
          };
          throw error;
        }
      }
    }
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

  function changeQty(locationId: string, itemId: string, delta: number) {
    const found = rowsOf("inventory_balances").find(
      (row) => row.location_id === locationId && row.item_id === itemId,
    );
    if (found) found.qty = Number(found.qty) + delta;
    else {
      rowsOf("inventory_balances").push({
        organization_id: ORG,
        location_id: locationId,
        item_id: itemId,
        qty: delta,
      });
    }
  }

  function applyMovement(row: Row) {
    const qty = Number(row.qty) || 0;
    const itemId = String(row.item_id);
    if (row.from_location_id) changeQty(String(row.from_location_id), itemId, -qty);
    if (row.to_location_id) changeQty(String(row.to_location_id), itemId, qty);
  }

  function saveStockChange(args: Row) {
    if (refusing.has("save_inventory_stock") || refusing.has("inventory_balances")) {
      return {
        data: null,
        error: { code: "42501", message: "row-level security" },
      };
    }
    if (failing.has("save_inventory_stock")) {
      return { data: null, error: { message: "save_inventory_stock failed" } };
    }
    const movements = Array.isArray(args.p_movements)
      ? (args.p_movements as Row[])
      : [];
    const changed = new Set<string>();
    const count = args.p_count as Row | null | undefined;
    if (count?.id) {
      const saved = rowsOf("inventory_counts").find((row) => row.id === count.id);
      if (!saved || saved.status !== "draft") {
        return { data: null, error: { message: "Count already posted" } };
      }
    }
    const po = args.p_purchase_order as Row | null | undefined;
    if (po?.id) {
      const order = rowsOf("inventory_purchase_orders").find((row) => row.id === po.id);
      if (!order) {
        return { data: null, error: { message: "Order not found" } };
      }
      if (order.status !== "ordered" && order.status !== "partial") {
        return { data: null, error: { message: "Order is not open for receive" } };
      }
      const current = Array.isArray(order.lines) ? (order.lines as Row[]) : [];
      const allIds = movements.map((row) => String(row.id));
      const alreadySaved =
        allIds.length > 0 &&
        allIds.every((id) =>
          rowsOf("inventory_movements").some((row) => row.id === id),
        );
      if (!alreadySaved) {
        for (const movement of movements) {
          if (String(movement.purchase_order_id ?? "") !== String(po.id)) continue;
          const itemId = String(movement.item_id);
          const saved = current.find(
            (row) => String(row.itemId ?? row.item_id) === itemId,
          );
          const already = Number(saved?.qtyReceived ?? saved?.qty_received ?? 0);
          const ordered = Number(saved?.qtyOrdered ?? saved?.qty_ordered ?? 0);
          const add = Number(movement.qty) || 0;
          if (add > ordered - already) {
            return {
              data: null,
              error: {
                message: `Cannot receive ${add} — ${ordered - already} remaining`,
              },
            };
          }
          if (saved) saved.qtyReceived = already + add;
        }
        const lines = current;
        const allReceived = lines.every(
          (line) =>
            Number(line.qtyReceived ?? 0) >= Number(line.qtyOrdered ?? 0),
        );
        order.lines = lines;
        order.status = allReceived ? "received" : "partial";
      }
    }
    if (!(count?.id)) for (const movement of movements) {
      const id = String(movement.id);
      if (rowsOf("inventory_movements").some((row) => row.id === id)) continue;
      rowsOf("inventory_movements").push({ ...movement, organization_id: ORG });
      applyMovement(movement);
      if (movement.from_location_id) {
        changed.add(`${movement.from_location_id}:${movement.item_id}`);
      }
      if (movement.to_location_id) {
        changed.add(`${movement.to_location_id}:${movement.item_id}`);
      }
    }
    if (count?.id) {
      const saved = rowsOf("inventory_counts").find((row) => row.id === count.id);
      if (!saved || saved.status !== "draft") {
        return { data: null, error: { message: "Count is not a draft" } };
      }
      const lines = Array.isArray(count.lines) ? (count.lines as Row[]) : [];
      for (const line of lines) {
        const typed =
          line.typed === true ||
          Number(line.countedQty ?? line.counted_qty) !==
            Number(line.systemQty ?? line.system_qty);
        if (!typed) continue;
        const itemId = String(line.itemId ?? line.item_id);
        const counted = Number(line.countedQty ?? line.counted_qty);
        const locationId = String(count.location_id ?? count.locationId);
        const found = rowsOf("inventory_balances").find(
          (row) => row.location_id === locationId && row.item_id === itemId,
        );
        const current = Number(found?.qty ?? 0);
        const delta = counted - current;
        if (delta !== 0) {
          if (found) found.qty = counted;
          else {
            rowsOf("inventory_balances").push({
              organization_id: ORG,
              location_id: locationId,
              item_id: itemId,
              qty: counted,
            });
          }
          rowsOf("inventory_movements").push({
            id: `cnt-${count.id}-${itemId}`,
            organization_id: ORG,
            movement_type: "count_variance",
            item_id: itemId,
            from_location_id: delta < 0 ? locationId : null,
            to_location_id: delta > 0 ? locationId : null,
            qty: Math.abs(delta),
            count_id: count.id,
          });
        }
        changed.add(`${locationId}:${itemId}`);
      }
      Object.assign(saved, count, { status: "posted" });
    }
    const costs = Array.isArray(args.p_item_costs)
      ? (args.p_item_costs as Row[])
      : [];
    for (const cost of costs) {
      const item = rowsOf("inventory_items").find((row) => row.id === cost.item_id);
      if (!item) continue;
      if (cost.cost_cents != null) item.cost_cents = cost.cost_cents;
      if (cost.last_cost_cents != null) item.last_cost_cents = cost.last_cost_cents;
      if (cost.last_received_at != null) item.last_received_at = cost.last_received_at;
      if (cost.supplier_id != null) item.supplier_id = cost.supplier_id;
      if (cost.supplier_sku != null) item.supplier_sku = cost.supplier_sku;
    }
    const balances = rowsOf("inventory_balances")
      .filter((row) => changed.has(`${row.location_id}:${row.item_id}`))
      .map((row) => ({
        location_id: row.location_id,
        item_id: row.item_id,
        qty: row.qty,
        updated_at: row.updated_at ?? new Date().toISOString(),
      }));
    return { data: balances, error: null };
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
    const execute = () => {
      if (failing.has(table)) return { data: null, error: { message: `${table} failed` } };
      if (write && refusing.has(table)) {
        return { data: null, error: { code: "42501", message: "row-level security" } };
      }
      if (write) {
        try {
          put(table, write);
        } catch (error) {
          return { data: null, error };
        }
        return { data: null, error: null };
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
      const found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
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
        data: {
          session: {
            user: { id: "user-review", email: "office@review.test", user_metadata: {} },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string, args: Row = {}) => {
      if (name === "save_inventory_stock") return saveStockChange(args);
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

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 120; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function qty(shop: Shop, locationId: string, itemId: string) {
  return Number(
    shop.tables.inventory_balances.find(
      (row) => row.location_id === locationId && row.item_id === itemId,
    )?.qty ?? 0,
  );
}

function storageKey() {
  return `proflow.inventory.v2:${ORG}`;
}

function snapshotLocal() {
  return window.localStorage.getItem(storageKey());
}

function restoreLocal(raw: string | null) {
  if (raw) window.localStorage.setItem(storageKey(), raw);
}

async function settled() {
  await workspaceWritesSettled();
  await sendQueuedInventoryWrites().catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 40));
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("stock save", () => {
  const env = { ...process.env };
  let shop: Shop;

  beforeEach(async () => {
    installBrowser();
    ORG = `org-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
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

  async function signInAsTech() {
    resetWorkspace();
    ORG = `org-${(shopCount += 1)}`;
    shop = createShop();
    shop.login.role = "tech";
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
  }

  it("keeps both a part use and an older page add", async () => {
    await signInAsTech();
    assert.equal(
      consumePartsOnJob({
        jobId: "job-1",
        locationId: "truck",
        lines: [{ itemId: "cap", qty: 1 }],
      }).ok,
      true,
    );
    await until(() => qty(shop, "truck", "cap") === 4, "use not saved");
    const older = snapshotLocal();
    shop.login.role = "owner";
    restoreLocal(
      JSON.stringify({
        ...JSON.parse(older || "{}"),
        balances: [
          { locationId: "truck", itemId: "cap", qty: 5, updatedAt: today },
          { locationId: "truck", itemId: "flt", qty: 0, updatedAt: today },
          { locationId: "wh", itemId: "cap", qty: 10, updatedAt: today },
          { locationId: "wh", itemId: "flt", qty: 8, updatedAt: today },
        ],
      }),
    );
    shop.login.role = "owner";
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    restoreLocal(
      JSON.stringify({
        ...getInventorySnapshot(),
        balances: getInventorySnapshot().balances.map((row) =>
          row.locationId === "truck" && row.itemId === "cap"
            ? { ...row, qty: 5 }
            : row,
        ),
      }),
    );
    assert.equal(
      adjustStock({
        itemId: "cap",
        locationId: "truck",
        delta: 5,
        note: "Restock",
      }).ok,
      true,
    );
    await settled();
    assert.equal(qty(shop, "truck", "cap"), 9);
  });

  it("keeps a later load when another page uses a different part", async () => {
    const older = snapshotLocal();
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "truck" && row.item_id === "flt",
    )!.qty = 6;
    restoreLocal(older);
    await signInAsTechKeepShop();
    restoreLocal(older);
    assert.equal(
      consumePartsOnJob({
        jobId: "job-1",
        locationId: "truck",
        lines: [{ itemId: "cap", qty: 1 }],
      }).ok,
      true,
    );
    await settled();
    assert.equal(qty(shop, "truck", "flt"), 6);
    assert.equal(qty(shop, "truck", "cap"), 4);
  });

  it("adds two older page receives onto the same starting stock", async () => {
    const older = snapshotLocal();
    assert.equal(
      receiveStock({ itemId: "cap", toLocationId: "wh", qty: 5 }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "cap") === 15, "first receive not saved");
    restoreLocal(older);
    assert.equal(
      receiveStock({ itemId: "cap", toLocationId: "wh", qty: 3 }).ok,
      true,
    );
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 18);
  });

  it("applies an offline use on top of stock added while away", async () => {
    await signInAsTech();
    online = false;
    assert.equal(
      consumePartsOnJob({
        jobId: "job-1",
        locationId: "truck",
        lines: [{ itemId: "cap", qty: 1 }],
      }).ok,
      true,
    );
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "truck" && row.item_id === "cap",
    )!.qty = 10;
    online = true;
    window.dispatchEvent(new Event("online"));
    await until(() => qty(shop, "truck", "cap") === 9, "offline use not applied on reconnect");
  });

  it("changes stock once when the same movement is sent twice", async () => {
    assert.equal(
      receiveStock({ itemId: "cap", toLocationId: "wh", qty: 5 }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "cap") === 15, "receive not saved");
    const movement = shop.tables.inventory_movements[0];
    assert.ok(movement);
    // A later save already moved the stored total. Sending this movement
    // again must not write the page total back over that later number.
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!.qty = 20;
    window.localStorage.setItem(
      `jobsflow.inventory-pending-patches.v2.${ORG}.user-review`,
      JSON.stringify([{ movements: [movementFromShop(movement)] }]),
    );
    await sendQueuedInventoryWrites();
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 20);
    assert.equal(
      shop.tables.inventory_movements.filter((row) => row.id === movement.id).length,
      1,
    );
  });

  it("receives an order once when two devices send it", async () => {
    const older = snapshotLocal();
    assert.equal(
      receivePurchaseOrder({
        poId: "po-1",
        lines: [{ itemId: "cap", qty: 5, unitCostCents: 1500 }],
      }).ok,
      true,
    );
    await until(
      () =>
        Number(
          (shop.tables.inventory_purchase_orders[0].lines as Row[])[0].qtyReceived,
        ) === 5,
      "first receive not saved",
    );
    const afterFirst = qty(shop, "wh", "cap");
    const history = shop.tables.inventory_movements.length;
    restoreLocal(older);
    const second = receivePurchaseOrder({
      poId: "po-1",
      lines: [{ itemId: "cap", qty: 5, unitCostCents: 1500 }],
    });
    await settled();
    assert.equal(qty(shop, "wh", "cap"), afterFirst);
    assert.equal(shop.tables.inventory_movements.length, history);
    const message =
      second.ok === false
        ? second.reason
        : getInventorySyncError() || "";
    assert.match(message, /remain|already|received|open/i);
  });

  it("keeps a newer cost and supplier SKU after a stock move from an older page", async () => {
    const older = snapshotLocal();
    const item = shop.tables.inventory_items.find((row) => row.id === "cap")!;
    item.cost_cents = 2200;
    item.last_cost_cents = 2200;
    item.supplier_sku = "NEW-SKU";
    restoreLocal(older);
    assert.equal(
      adjustStock({
        itemId: "cap",
        locationId: "wh",
        delta: 1,
        note: "Found one",
      }).ok,
      true,
    );
    await settled();
    assert.equal(item.cost_cents, 2200);
    assert.equal(item.supplier_sku, "NEW-SKU");
  });

  it("posts typed count lines and leaves the others alone", async () => {
    const started = startCount({ locationId: "wh", itemIds: ["cap", "flt"] });
    assert.equal(started.ok, true);
    const countId = started.ok ? started.state.counts[0].id : "";
    await settled();
    assert.equal(updateCountLine(countId, "cap", 7).ok, true);
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "flt",
    )!.qty = 12;
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!.qty = 9;
    assert.equal(postCount(countId).ok, true);
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 7);
    assert.equal(qty(shop, "wh", "flt"), 12);
  });

  it("saves two orders created at once with different numbers", async () => {
    const older = snapshotLocal();
    const first = await Promise.resolve(
      createPurchaseOrder({
        supplierId: "sup-1",
        locationId: "wh",
        lines: [
          {
            itemId: "flt",
            qtyOrdered: 2,
            unitCostCents: 450,
            supplierSku: "SUP-F1625",
          },
        ],
      }),
    );
    assert.equal(first.ok, true);
    await until(
      () => shop.tables.inventory_purchase_orders.length === 2,
      "first order not saved",
    );
    restoreLocal(older);
    const second = await Promise.resolve(
      createPurchaseOrder({
        supplierId: "sup-1",
        locationId: "wh",
        lines: [
          {
            itemId: "cap",
            qtyOrdered: 1,
            unitCostCents: 1400,
            supplierSku: "JOH-CAP45",
          },
        ],
      }),
    );
    assert.equal(second.ok, true);
    await until(
      () => shop.tables.inventory_purchase_orders.length === 3,
      "second order not saved",
    );
    const numbers = shop.tables.inventory_purchase_orders.map((row) => row.po_number);
    assert.equal(new Set(numbers).size, numbers.length);
  });

  it("sends the next change after one is refused and reloads stock", async () => {
    shop.refusing.add("inventory_balances");
    shop.refusing.add("save_inventory_stock");
    assert.equal(
      adjustStock({
        itemId: "cap",
        locationId: "wh",
        delta: 1,
        note: "First",
      }).ok,
      true,
    );
    await until(
      () => Boolean(getInventorySyncError()),
      "refusal not reported",
    );
    shop.refusing.clear();
    assert.equal(
      adjustStock({
        itemId: "flt",
        locationId: "wh",
        delta: 2,
        note: "Second",
      }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "flt") === 10, "next change not saved");
    await until(
      () => qtyAt(getInventorySnapshot(), "wh", "cap") === 10,
      "stock not reloaded after refusal",
    );
  });

  async function signInAsTechKeepShop() {
    shop.login.role = "tech";
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
  }
});

function movementFromShop(row: Row) {
  return {
    id: String(row.id),
    movementType: row.movement_type ?? "receive",
    itemId: String(row.item_id),
    fromLocationId: row.from_location_id ? String(row.from_location_id) : null,
    toLocationId: row.to_location_id ? String(row.to_location_id) : null,
    qty: Number(row.qty),
    jobId: row.job_id ? String(row.job_id) : null,
    transferId: row.transfer_id ? String(row.transfer_id) : null,
    countId: row.count_id ? String(row.count_id) : null,
    purchaseOrderId: row.purchase_order_id ? String(row.purchase_order_id) : null,
    actorName: String(row.actor_name ?? ""),
    note: String(row.note ?? ""),
    shortageReason: String(row.shortage_reason ?? ""),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}
